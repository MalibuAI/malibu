import { authMode, loadKey } from '../api.js';
import {
  buildFlopShareToXUrl,
  displayFlopMinerName,
  fetchMyFlopMiners,
  formatGflops,
  formatPct,
  formatPoints,
  normalizeFlopMiner,
  shortenSs58,
  updateFlopProfile,
} from '../../src/network-flop.mjs';

export const title = 'FLOP Miners';

const API_BASE = '/api/mp';

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
  }[c]));
}

export function mount(root, { openAccount, openSignIn, toast, navigate }) {
  if (authMode() !== 'key') {
    root.innerHTML = `
      <div class="panel" style="margin-top:0;">
        <h2>Claim &amp; manage your FLOP Pioneer miners</h2>
        <p class="hint">Sign in with GitHub OAuth or your API key to view your claimed FLOP testnet miners, track Passive vs. Active (<code>5×</code> / <code>10×</code>) points, and activate <code>2.0×</code> Malibu priority routing.</p>
        <div class="row">
          <button class="btn" type="button" data-signin>Sign in with GitHub</button>
          <a class="btn ghost" href="/network/flop/">Browse FLOP Pioneer Pool →</a>
        </div>
      </div>
      <div class="panel">
        <h2>Upgrade to <code>malibu-node</code> (10× + 2× Genesis Slot)</h2>
        <p class="hint">Run native Malibu inference on Apple Silicon (8 GB+ unified memory) or NVIDIA GPU (16 GB+ VRAM) for <strong>10× active FLOP points</strong> and a permanent <strong>2× Season 1 Genesis Slot</strong> ($250 Base USDC Sprint).</p>
        <div class="row">
          <a class="btn ghost" href="/host/">Check Mac compatibility &amp; install →</a>
          <a class="btn ghost" href="/network/#join-genesis">View node setup →</a>
        </div>
      </div>`;
    const onClick = (e) => {
      if (e.target.closest('[data-signin]')) {
        (openSignIn || openAccount)?.();
      }
    };
    root.addEventListener('click', onClick);
    return () => root.removeEventListener('click', onClick);
  }

  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Claimed FLOP testnet miners earn <strong>2.0× Malibu routing priority</strong> and <strong>5× active points</strong> on routed traffic.</p>
      <div class="home-top-actions">
        <a class="btn" href="/network/flop/">Claim another miner →</a>
        <button class="btn ghost" type="button" data-flop-refresh>Refresh</button>
      </div>
    </div>

    <div class="grid" data-flop-summary>
      <div class="card"><div class="lbl">Claimed Miners</div><div class="val" data-sum-count>—</div><div class="hint">sr25519 verified</div></div>
      <div class="card"><div class="lbl">Passive Points</div><div class="val" data-sum-passive>—</div><div class="hint">Public testnet index</div></div>
      <div class="card"><div class="lbl">Active Points</div><div class="val" data-sum-active>—</div><div class="hint">5× / 10× routed multiplier</div></div>
      <div class="card"><div class="lbl">Routing Priority</div><div class="val" data-sum-routing>2.0×</div><div class="hint">Claimed pioneer boost</div></div>
    </div>

    <div class="panel" data-flop-upgrade-card>
      <div class="billing-col-head">
        <h2>Upgrade to <code>malibu-node</code> (10× + 2× Genesis Slot)</h2>
        <span class="badge">10× Active Points</span>
      </div>
      <p class="hint" style="margin:0 0 12px;">
        Move beyond testnet indexing: run <code>malibu-node</code> on Apple Silicon or NVIDIA GPU for <strong>10× active points</strong> plus a permanent <strong>2× Season 1 Genesis Slot</strong> ($250 Base USDC Sprint).
      </p>
      <div class="row">
        <a class="btn" href="/host/">Upgrade on /host/ →</a>
        <a class="btn ghost" href="/network/#join-genesis">Apple Silicon &amp; NVIDIA setup →</a>
      </div>
    </div>

    <div data-flop-list>
      <div class="empty">Loading your claimed FLOP miners…</div>
    </div>

    <div class="nav-links">
      <a href="/network/flop/">FLOP Pioneer Leaderboard →</a>
      <button type="button" class="linkish" data-workspace-link="dashboard">Dashboard</button>
      <button type="button" class="linkish" data-workspace-link="keys">API keys</button>
    </div>`;

  let closed = false;
  const listEl = root.querySelector('[data-flop-list]');
  const countEl = root.querySelector('[data-sum-count]');
  const passiveEl = root.querySelector('[data-sum-passive]');
  const activeEl = root.querySelector('[data-sum-active]');
  const routingEl = root.querySelector('[data-sum-routing]');

  function renderMiners(rawMiners) {
    const miners = rawMiners
      .map((m, idx) => normalizeFlopMiner(m, idx))
      .filter(Boolean);

    const totalPassive = miners.reduce((acc, m) => acc + m.passivePoints, 0);
    const totalActive = miners.reduce((acc, m) => acc + m.activePoints, 0);

    if (countEl) countEl.textContent = String(miners.length);
    if (passiveEl) passiveEl.textContent = formatPoints(totalPassive);
    if (activeEl) activeEl.textContent = formatPoints(totalActive);
    if (routingEl) routingEl.textContent = miners.length > 0 ? '2.0×' : '—';

    if (!miners.length) {
      listEl.innerHTML = `
        <div class="panel">
          <div class="empty" style="padding:18px 8px;">
            <p style="margin:0 0 8px;">No FLOP miners claimed on this account yet.</p>
            <p class="hint" style="margin:0 0 14px;">Search the FLOP Pioneer Pool for your <code>ss58_address</code> and verify ownership via sr25519 signature.</p>
            <a class="btn" href="/network/flop/">Claim a FLOP miner on /network/flop/ →</a>
          </div>
        </div>`;
      return;
    }

    listEl.innerHTML = miners.map((m, idx) => {
      const name = displayFlopMinerName(m);
      const tier = m.activeTier ? m.activeTier.toUpperCase() : '5×';
      const shareUrl = buildFlopShareToXUrl(m, m.rank || idx + 1);
      const ss58Short = m.ss58Short || shortenSs58(m.ss58Address);
      return `
        <div class="panel" data-miner-card="${escHtml(m.ss58Address)}">
          <div class="billing-col-head">
            <div>
              <h2 style="margin:0 0 4px;">${escHtml(name)}</h2>
              <div class="hint" style="margin:0;">
                <code>${escHtml(m.ss58Address || ss58Short)}</code>
                ${m.model ? ` · ${escHtml(m.model)}` : ''}
                ${m.capGflops > 0 ? ` · ${escHtml(formatGflops(m.capGflops))}` : ''}
              </div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <span class="badge pro">2.0× Priority Routing</span>
              <span class="badge">${escHtml(tier)} Active</span>
            </div>
          </div>

          <div class="balance-kv">
            <div>
              <div class="balance-kv-lbl">Passive Points</div>
              <div class="balance-kv-val">${escHtml(formatPoints(m.passivePoints))}</div>
            </div>
            <div>
              <div class="balance-kv-lbl">Active Points (${escHtml(tier)})</div>
              <div class="balance-kv-val">${escHtml(formatPoints(m.activePoints))}</div>
            </div>
            <div>
              <div class="balance-kv-lbl">Total Points</div>
              <div class="balance-kv-val" style="color:#FFC629;">${escHtml(formatPoints(m.totalPoints))}</div>
            </div>
            <div>
              <div class="balance-kv-lbl">Uptime (24h / 7d)</div>
              <div class="balance-kv-val">${escHtml(formatPct(m.ready24h))} · ${escHtml(formatPct(m.live7d))}</div>
            </div>
          </div>

          <form data-profile-form data-ss58="${escHtml(m.ss58Address)}">
            <div class="row" style="align-items:flex-end;">
              <div class="field" style="margin:0;flex:1 1 200px;">
                <label>Public Display Handle</label>
                <input type="text" name="displayHandle" maxlength="40" value="${escHtml(m.displayHandle)}" placeholder="coastal-rig-01" />
              </div>
              <div class="field" style="margin:0;flex:1 1 200px;">
                <label>X Handle</label>
                <input type="text" name="xHandle" maxlength="32" value="${escHtml(m.xHandle ? `@${m.xHandle}` : '')}" placeholder="@yourhandle" />
              </div>
              <button class="btn" type="submit">Save profile</button>
              <a class="btn ghost" href="${escHtml(shareUrl)}" target="_blank" rel="noopener noreferrer">Share on X</a>
            </div>
            <p class="hint" data-profile-status role="status" style="margin:8px 0 0;min-height:1.2em;"></p>
          </form>
        </div>`;
    }).join('');
  }

  async function refresh() {
    const apiKey = loadKey();
    if (!apiKey) return;
    try {
      const data = await fetchMyFlopMiners(API_BASE, { apiKey });
      if (closed) return;
      const rawMiners = Array.isArray(data)
        ? data
        : (Array.isArray(data?.miners) ? data.miners : (Array.isArray(data?.items) ? data.items : []));
      renderMiners(rawMiners);
    } catch (err) {
      if (closed) return;
      listEl.innerHTML = `<div class="panel"><p class="err" style="margin:0;">${escHtml(err?.message || 'Could not load claimed FLOP miners.')}</p></div>`;
    }
  }

  const onClick = (e) => {
    if (e.target.closest('[data-flop-refresh]')) {
      refresh();
      return;
    }
    const wsLink = e.target.closest('[data-workspace-link]');
    if (wsLink) {
      e.preventDefault();
      navigate?.(wsLink.dataset.workspaceLink);
    }
  };

  const onSubmit = async (e) => {
    const form = e.target.closest('[data-profile-form]');
    if (!form) return;
    e.preventDefault();
    const ss58Address = form.dataset.ss58 || '';
    const displayHandle = form.elements.displayHandle?.value?.trim() || '';
    const xHandle = form.elements.xHandle?.value?.trim() || '';
    const statusEl = form.querySelector('[data-profile-status]');
    const btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    if (statusEl) {
      statusEl.textContent = 'Saving profile…';
      statusEl.classList.remove('err');
    }
    try {
      await updateFlopProfile(API_BASE, {
        ss58Address,
        displayHandle,
        xHandle,
        apiKey: loadKey(),
      });
      if (closed) return;
      if (statusEl) statusEl.textContent = 'Profile updated.';
      toast?.('FLOP miner profile saved.');
      await refresh();
    } catch (err) {
      if (closed) return;
      if (statusEl) {
        statusEl.textContent = err?.message || 'Could not update profile.';
        statusEl.classList.add('err');
      }
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  refresh();

  return () => {
    closed = true;
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
  };
}
