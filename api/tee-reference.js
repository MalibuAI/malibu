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
      parseComposeProdMetadata,
    } = await import('../src/tee-reference.mjs');

    // Best-effort lookup of the exact main commit that last modified
    // deploy/tee/docker-compose.prod.yaml. If the unauthenticated GitHub REST
    // API is rate-limited or unavailable, fall back to raw.githubusercontent.com
    // at `main` so compose pin metadata still loads cleanly.
    let composeCommitSha = null;
    let composeCommitDate = null;
    try {
      const ghHeaders = {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'malibu-verify',
      };
      const ghToken = String(process.env.GITHUB_TOKEN || '').trim();
      if (ghToken) {
        ghHeaders.Authorization = `Bearer ${ghToken}`;
      }
      const commitsUrl = `https://api.github.com/repos/${MALIBU_CORE_REPO}/commits?path=${encodeURIComponent(MALIBU_COMPOSE_PATH)}&sha=${encodeURIComponent(MALIBU_CORE_BRANCH)}&per_page=1`;
      const commitsResp = await fetch(commitsUrl, {
        signal: controller.signal,
        redirect: 'error',
        headers: ghHeaders,
      });
      if (commitsResp.status === 200) {
        const commitBytes = await readBoundedBytes(commitsResp, MAX_COMMITS_BYTES);
        const commits = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(commitBytes));
        if (Array.isArray(commits) && commits.length > 0) {
          const sha = typeof commits[0]?.sha === 'string' ? commits[0].sha.trim() : '';
          if (HEX40_RE.test(sha)) {
            composeCommitSha = sha.toLowerCase();
            const rawDate = commits[0]?.commit?.committer?.date || commits[0]?.commit?.author?.date || null;
            if (typeof rawDate === 'string' && !Number.isNaN(Date.parse(rawDate))) {
              composeCommitDate = rawDate;
            }
          }
        }
      } else {
        commitsResp.body?.cancel().catch(() => {});
      }
    } catch {
      // Non-fatal: continue with `main` on raw.githubusercontent.com.
    }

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
