const crypto = require('node:crypto');

const MAX_COMMITS_BYTES = 64 * 1024;
const MAX_COMPOSE_BYTES = 256 * 1024;
const HEX40_RE = /^[0-9a-f]{40}$/i;

async function readBoundedBytes(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`upstream body exceeds ${maxBytes} bytes`);
    }
    return buf;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch {}
      throw new Error(`upstream body exceeds ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

module.exports = async function handler(req, res) {
  const sendJSON = (status, body, cacheControl = 'no-store') => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(JSON.stringify(body));
  };

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJSON(405, { error: 'method_not_allowed' });
  }

  const checkedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const {
      MALIBU_CORE_REPO,
      MALIBU_CORE_BRANCH,
      MALIBU_COMPOSE_PATH,
      MALIBU_STANDBY_COMPOSE_PATH,
      parseComposeProdMetadata,
      parseComposeStandbyMetadata,
    } = await import('../src/tee-reference.mjs');

    const ghHeaders = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'malibu-verify',
    };
    const ghToken = String(process.env.GITHUB_TOKEN || '').trim();
    if (ghToken) {
      ghHeaders.Authorization = `Bearer ${ghToken}`;
    }

    async function fetchLatestCommit(composePath, signal) {
      let sha = null;
      let date = null;
      try {
        const commitsUrl = `https://api.github.com/repos/${MALIBU_CORE_REPO}/commits?path=${encodeURIComponent(composePath)}&sha=${encodeURIComponent(MALIBU_CORE_BRANCH)}&per_page=1`;
        const commitsResp = await fetch(commitsUrl, {
          signal,
          redirect: 'error',
          headers: ghHeaders,
        });
        if (commitsResp.status === 200) {
          const commitBytes = await readBoundedBytes(commitsResp, MAX_COMMITS_BYTES);
          const commits = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(commitBytes));
          if (Array.isArray(commits) && commits.length > 0) {
            const candidate = typeof commits[0]?.sha === 'string' ? commits[0].sha.trim() : '';
            if (HEX40_RE.test(candidate)) {
              sha = candidate.toLowerCase();
              const rawDate = commits[0]?.commit?.committer?.date || commits[0]?.commit?.author?.date || null;
              if (typeof rawDate === 'string' && !Number.isNaN(Date.parse(rawDate))) {
                date = rawDate;
              }
            }
          }
        } else {
          commitsResp.body?.cancel().catch(() => {});
        }
      } catch {
        // Non-fatal: continue with `main` on raw.githubusercontent.com.
      }
      return { sha, date };
    }

    // Best-effort lookup of the exact main commit that last modified
    // deploy/tee/docker-compose.prod.yaml. If the unauthenticated GitHub REST
    // API is rate-limited or unavailable, fall back to raw.githubusercontent.com
    // at `main` so compose pin metadata still loads cleanly.
    const { sha: composeCommitSha, date: composeCommitDate } = await fetchLatestCommit(MALIBU_COMPOSE_PATH, controller.signal);

    const ref = composeCommitSha || MALIBU_CORE_BRANCH;
    const rawUrl = `https://raw.githubusercontent.com/${MALIBU_CORE_REPO}/${ref}/${MALIBU_COMPOSE_PATH}`;
    const rawResp = await fetch(rawUrl, {
      signal: controller.signal,
      redirect: 'error',
      headers: {
        Accept: 'text/plain',
        'User-Agent': 'malibu-verify',
      },
    });
    if (rawResp.status !== 200) {
      rawResp.body?.cancel().catch(() => {});
      return sendJSON(200, {
        status: 'UNAVAILABLE',
        checked_at: checkedAt,
        repo: MALIBU_CORE_REPO,
        branch: MALIBU_CORE_BRANCH,
        compose_path: MALIBU_COMPOSE_PATH,
        detail: `Could not fetch ${MALIBU_COMPOSE_PATH} from GitHub (HTTP ${rawResp.status})`,
      }, 'no-store');
    }

    const composeBytes = await readBoundedBytes(rawResp, MAX_COMPOSE_BYTES);
    const composeText = new TextDecoder('utf-8', { fatal: true }).decode(composeBytes);
    const parsed = parseComposeProdMetadata(composeText);
    if (!parsed) {
      return sendJSON(200, {
        status: 'UNAVAILABLE',
        checked_at: checkedAt,
        repo: MALIBU_CORE_REPO,
        branch: MALIBU_CORE_BRANCH,
        compose_path: MALIBU_COMPOSE_PATH,
        detail: `Could not parse pinned gateway and tee-router digests from ${MALIBU_COMPOSE_PATH}`,
      }, 'no-store');
    }

    const composeFileSha256 = crypto.createHash('sha256').update(composeBytes).digest('hex');
    const composeCommitUrl = composeCommitSha
      ? `https://github.com/${MALIBU_CORE_REPO}/commit/${composeCommitSha}`
      : null;
    const composeFileUrl = `https://github.com/${MALIBU_CORE_REPO}/blob/${ref}/${MALIBU_COMPOSE_PATH}`;

    // Prod fetch completed; release its timer before the optional standby lookup
    // so a slow standby fetch can never abort or fail the prod response.
    clearTimeout(timer);

    // Best-effort lookup of the standby compose used in rolling dual-compose
    // deployments. Missing or unreadable standby data never breaks prod output.
    let standby = null;
    const standbyController = new AbortController();
    const standbyTimer = setTimeout(() => standbyController.abort(), 4000);
    try {
      const { sha: standbyCommitSha, date: standbyCommitDate } = await fetchLatestCommit(MALIBU_STANDBY_COMPOSE_PATH, standbyController.signal);
      const standbyRef = standbyCommitSha || MALIBU_CORE_BRANCH;
      const standbyRawUrl = `https://raw.githubusercontent.com/${MALIBU_CORE_REPO}/${standbyRef}/${MALIBU_STANDBY_COMPOSE_PATH}`;
      const standbyResp = await fetch(standbyRawUrl, {
        signal: standbyController.signal,
        redirect: 'error',
        headers: {
          Accept: 'text/plain',
          'User-Agent': 'malibu-verify',
        },
      });
      if (standbyResp.status === 200) {
        const standbyBytes = await readBoundedBytes(standbyResp, MAX_COMPOSE_BYTES);
        const standbyText = new TextDecoder('utf-8', { fatal: true }).decode(standbyBytes);
        const parsedStandby = parseComposeStandbyMetadata(standbyText);
        if (parsedStandby) {
          standby = {
            compose_path: MALIBU_STANDBY_COMPOSE_PATH,
            compose_commit_sha: standbyCommitSha,
            compose_commit_date: standbyCommitDate,
            compose_commit_url: standbyCommitSha
              ? `https://github.com/${MALIBU_CORE_REPO}/commit/${standbyCommitSha}`
              : null,
            compose_file_url: `https://github.com/${MALIBU_CORE_REPO}/blob/${standbyRef}/${MALIBU_STANDBY_COMPOSE_PATH}`,
            compose_file_sha256: crypto.createHash('sha256').update(standbyBytes).digest('hex'),
            ...parsedStandby,
          };
        }
      } else {
        standbyResp.body?.cancel().catch(() => {});
      }
    } catch {
      standby = null;
    } finally {
      clearTimeout(standbyTimer);
      standbyController.abort();
    }

    const authorizedComposeFiles = [
      {
        target: 'prod',
        compose_path: MALIBU_COMPOSE_PATH,
        compose_commit_sha: composeCommitSha,
        compose_file_url: composeFileUrl,
        compose_file_sha256: composeFileSha256,
        pin_state: parsed.pin_state,
      },
    ];
    if (standby) {
      authorizedComposeFiles.push({
        target: 'standby',
        compose_path: standby.compose_path,
        compose_commit_sha: standby.compose_commit_sha,
        compose_file_url: standby.compose_file_url,
        compose_file_sha256: standby.compose_file_sha256,
        pin_state: standby.pin_state,
      });
    }

    return sendJSON(200, {
      status: 'OK',
      checked_at: checkedAt,
      repo: MALIBU_CORE_REPO,
      branch: MALIBU_CORE_BRANCH,
      compose_path: MALIBU_COMPOSE_PATH,
      compose_commit_sha: composeCommitSha,
      compose_commit_date: composeCommitDate,
      compose_commit_url: composeCommitUrl,
      compose_file_url: composeFileUrl,
      compose_file_sha256: composeFileSha256,
      ...parsed,
      standby,
      authorized_compose_files: authorizedComposeFiles,
    }, 'public, s-maxage=300, stale-while-revalidate=3600');
  } catch (err) {
    return sendJSON(200, {
      status: 'UNAVAILABLE',
      checked_at: checkedAt,
      detail: err?.name === 'AbortError'
        ? 'GitHub compose reference request timed out'
        : 'Release compose reference is temporarily unavailable',
    }, 'no-store');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
};
