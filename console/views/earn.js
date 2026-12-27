import { authMode, ensureDemoToken, getRateCard, listModels, loadKey } from '../api.js';
import { trackAuthComplete } from '../../src/datalayer.mjs';
import { OAUTH_ORIGIN, authCallbackUrl, startGitHubSignIn, startGoogleSignIn } from '../auth.js';
import { discoverWalletProviders, readWalletAuthSession, utf8ToHex } from '../../src/wallet-auth.mjs';
import {
  clearSellerSession,
  holdLabel,
  loadSellerSession,
  revokeSellerKey,
  saveSellerSession,
  sellerAccountStatus,
} from '../seller-session.mjs';
import {
  SELLER_BIND_CHANNEL,
  SELLER_BIND_HEADER,
  SELLER_BIND_SIGNIN_TIMEOUT_MS,
  SELLER_BIND_STATE_KEY,
  bindFailureAction,
  challengeMatches,
  clearBindTicket,
  isBindState,
  loadBindTicket,
  saveBindTicket,
  sellerBindStartUrl,
  takeBindError,
  ticketMinutesLeft,
} from '../seller-bind.mjs';
import {
  MAX_ACTIVE_OFFERS,
  MIN_CONVERT_CREDITS_USD,
  OFFER_STATUS,
  WALLET_REQUEST_TIMEOUT_MS,
  buildOfferRequests,
  canConvertCredits,
  createOffersInSequence,
  clampDiscount,
  discountBounds,
  evmSignInShortcut,
  filterEvmWallets,
  formatWalletChipLabel,
  formatWalletSignFailure,
  offerDiscountPercent,
  sellerRatesAtDiscount,
  canWithdraw,
  dailyCapText,
  errorMessage,
  filterProviders,
  formatDemandRow,
  formatRate,
  formatUSD,
  isAuthErrorCode,
  isNotOpenYet,
  isPreviewHostname,
  isValidEvmAddress,
  isWalletUserRejection,
  marketBestDiscount,
  minWithdrawUSDC,
  offerActions,
  offerStatusLabel,
  buildModelAliasMap,
  parseRateCard,
  resolveModelRate,
  performOfferAction,
  readApiError,
  recentRequestsLabel,
  requestEvmPersonalSign,
  routableProviders,
  summarizeOffers,
  walletTimeoutMessage,
  withWalletTimeout,
} from './earn-helpers.mjs';

export const title = 'Earn';

// Earn takes no new keys. Existing sellers keep the dashboard, to pause or
// remove offers and withdraw. Set to false to bring the onboarding steps back.
export const LISTINGS_CLOSED = true;

const API_BASE = '/api/mp/v1/seller';
const TIMER_KEY = 'malibu.earn.started_at';
const SOUND_KEY = 'malibu.earn.sound';
const STEPS = ['Sign in', 'Add your key', 'Set your price', 'Payout address', 'Live check', 'Ready to earn', 'Live'];

// Preview-only providers with real rate-card model ids. Anthropic is not
// routable and is filtered out, like the live list.
const pm = (ids) => ids.map((model_id) => ({ model_id }));
const PREVIEW_PROVIDERS = [
  { id: 'openai', name: 'OpenAI', category: 'direct_lab', live_routing_supported: true, verified: true, supported_models: pm(['gpt-6.2-astra', 'openai/gpt-oss-120b']) },
  { id: 'anthropic', name: 'Anthropic', category: 'direct_lab', live_routing_supported: false, verified: false, supported_models: pm(['anthropic/claude-opus-5.5']) },
  { id: 'zai_coding', name: 'Z.ai Coding', category: 'direct_lab', live_routing_supported: true, verified: true, supported_models: pm(['z-ai/glm-5.3']) },
  { id: 'mistral', name: 'Mistral AI', category: 'direct_lab', live_routing_supported: true, verified: true, supported_models: pm(['mistralai/mistral-large']) },
  { id: 'aws_bedrock_mantle', name: 'AWS Bedrock Mantle', category: 'cloud_aggregator', live_routing_supported: true, verified: true, requires_region: true, allowed_regions: ['us-east-1', 'us-west-2', 'eu-central-1'], supported_models: pm(['anthropic/claude-opus-5.5', 'anthropic/claude-sonnet-5.5', 'deepseek/deepseek-v4-pro-0813']) },
  { id: 'groq', name: 'Groq', category: 'cloud_aggregator', live_routing_supported: true, verified: true, supported_models: pm(['openai/gpt-oss-120b', 'qwen/qwen3-32b']) },
  { id: 'openrouter', name: 'OpenRouter', category: 'cloud_aggregator', live_routing_supported: true, verified: true, supported_models: pm(['anthropic/claude-opus-5.5', 'openai/gpt-6.2-astra']) },
  { id: 'akashml', name: 'AkashML', category: 'cloud_aggregator', live_routing_supported: true, verified: false, supported_models: pm(['deepseek/deepseek-v4-pro-0813', 'qwen/qwen3-32b']) },
  { id: 'baseten', name: 'Baseten', category: 'cloud_aggregator', live_routing_supported: true, verified: false, supported_models: pm(['deepseek/deepseek-v4-pro-0813']) },
  { id: 'ollama_cloud', name: 'Ollama Cloud', category: 'cloud_aggregator', live_routing_supported: true, verified: false, supported_models: pm(['qwen/qwen3-32b']) },
];
const PREVIEW_MARKET_SUMMARY = {
  'anthropic/claude-opus-5.5': { model_id: 'anthropic/claude-opus-5.5', best_discount_percent: 45, competition_band: 'active' },
  'anthropic/claude-sonnet-5.5': { model_id: 'anthropic/claude-sonnet-5.5', best_discount_percent: 40, competition_band: 'low' },
  'deepseek/deepseek-v4-pro-0813': { model_id: 'deepseek/deepseek-v4-pro-0813', best_discount_percent: 50, competition_band: 'active' },
  'gpt-6.2-astra': { model_id: 'gpt-6.2-astra', best_discount_percent: 35, competition_band: 'low' },
};
const PREVIEW_DEMAND_BY_MODEL = [
  { model: 'anthropic/claude-opus-5.5', requests_won: 18, skipped_price: 6, skipped_backoff: 0, skipped_cap: 0, skipped_concurrency: 0, win_rate_pct: 75 },
  { model: 'anthropic/claude-sonnet-5.5', requests_won: 4, skipped_price: 9, skipped_backoff: 2, skipped_cap: 0, skipped_concurrency: 0, win_rate_pct: 26.7 },
  { model: 'deepseek/deepseek-v4-pro-0813', requests_won: 0, skipped_price: 0, skipped_backoff: 0, skipped_cap: 5, skipped_concurrency: 0, win_rate_pct: 0 },
];
const PREVIEW_ADDR = '0x7a3e00000000000000000000000000000000c91f';
const SUPPORT_EMAIL = 'team@malibu.tech';
const SELLER_TERMS_URL = '/terms/#selling-api-keys';
const LOCK_ICON = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><rect x="2" y="5.2" width="8" height="5.6" rx="1.3" stroke="currentColor" stroke-width="1.3"/><path d="M4 5.2V3.8a2 2 0 0 1 4 0v1.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function isPreviewHost() {
  return isPreviewHostname(location.hostname);
}

// Same breakpoint as the @media rule that swaps the rail for the mobile header.
const MOBILE_LAYOUT_QUERY = '(max-width:1023px)';

function isMobileLayout() {
  try { return window.matchMedia(MOBILE_LAYOUT_QUERY).matches; } catch { return false; }
}

function reducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

function formatTimer(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function formatDate(iso) {
  const d = new Date(iso);
  return iso && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : '';
}

// "Dec 17, 13:51 UTC": when the next held earning unlocks.
function unlockTime(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${day}, ${d.toISOString().slice(11, 16)} UTC`;
}

// "14:05 UTC" for a feed row; no buyer or token details are shown.
function feedTime(iso) {
  const d = new Date(iso);
  return iso && !Number.isNaN(d.getTime()) ? `${d.toISOString().slice(11, 16)} UTC` : '';
}

function shortAddr(addr) {
  const s = String(addr || '').trim();
  return s.length < 12 ? s : `${s.slice(0, 6)}…${s.slice(-4)}`;
}

function trackEvent(name, props = {}) {
  // Never include key material or wallet addresses in analytics payloads.
  try { window.dispatchEvent(new CustomEvent('malibu:analytics', { detail: { event: name, ...props } })); } catch { /* noop */ }
}

// --- Celebration: confetti (canvas, no dependencies) + a short chime ---

function launchConfetti() {
  if (reducedMotion()) return;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) { canvas.remove(); return; }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.scale(dpr, dpr);
  // Brand palette: Malibu gold, sunset coral, seafoam, ocean breeze, ice white.
  const palette = ['#F76B57', '#FFC629', '#34D399', '#4BBBD0', '#8298AC'];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const parts = [];
  const add = (x, y, vx, vy, gravity, drag) => parts.push({
    x, y, vx, vy, gravity, drag, w: rnd(6, 12), h: rnd(10, 18),
    color: palette[Math.floor(Math.random() * palette.length)],
    rot: rnd(0, 6.28), vRot: rnd(-0.12, 0.12), tilt: rnd(0, 6.28), vTilt: rnd(0.08, 0.22),
  });
  // Two lower-corner bursts plus a light shower from the top.
  for (let i = 0; i < 40; i++) {
    for (const [x, a0, a1] of [[0.06, -0.44, -0.16], [0.94, -0.84, -0.56]]) {
      const ang = Math.PI * rnd(a0, a1);
      const sp = rnd(11, 20);
      add(w * x + rnd(-14, 14), h * 0.96, Math.cos(ang) * sp, Math.sin(ang) * sp, rnd(0.22, 0.32), 0.986);
    }
  }
  for (let i = 0; i < 30; i++) add(rnd(0, w), rnd(-96, -16), rnd(-1.6, 1.6), rnd(2.2, 6), rnd(0.09, 0.15), 0.994);
  const start = performance.now();
  const tick = (now) => {
    const t = now - start;
    if (t >= 3200) { canvas.remove(); return; }
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = t > 2300 ? Math.max(0, 1 - (t - 2300) / 900) : 1;
    for (const p of parts) {
      p.vx *= p.drag;
      p.vy = p.vy * p.drag + p.gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vRot;
      p.tilt += p.vTilt;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.scale(1, Math.max(0.18, Math.abs(Math.cos(p.tilt))));
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// On unless the seller turned it off.
function soundEnabled() {
  try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; }
}

let audioCtx = null;
// Browsers only start audio after a user gesture, so this runs on clicks.
function unlockAudio() {
  if (!soundEnabled()) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { audioCtx = null; }
}

// A rising C major arpeggio, about 0.9s, quiet enough not to startle.
function playChime() {
  if (!soundEnabled() || !audioCtx) return;
  try {
    const t0 = audioCtx.currentTime + 0.02;
    const master = audioCtx.createGain();
    master.gain.value = 0.16;
    master.connect(audioCtx.destination);
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const t = t0 + i * 0.09;
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(1, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  } catch { /* audio is optional */ }
}

function celebrate() {
  launchConfetti(); // skipped under prefers-reduced-motion
  playChime(); // skipped when muted
}

function ensureStyles() {
  if (document.getElementById('malibu-earn-styles')) return;
  const style = document.createElement('style');
  style.id = 'malibu-earn-styles';
  // Tokens come from src/brand.css (loaded by console.css).
  style.textContent = `
.earn-shell{--e-card:var(--color-surface);--e-bg:var(--color-inset);--e-coral:var(--color-accent);--e-gold:var(--color-warning);--e-sea:var(--color-positive);--e-ink:var(--color-on-accent);--e-w:var(--color-ink);--e-w82:var(--color-ink-2);--e-w72:var(--color-ink-3);--e-w18:var(--color-line-strong);--e-w12:var(--color-line);font-family:var(--font-sans);color:var(--e-w);max-width:1080px;margin:0 auto}
.earn-mono{font-family:var(--font-mono);font-variant-numeric:tabular-nums}
.earn-layout{display:grid;grid-template-columns:280px minmax(0,760px);gap:28px;align-items:start}
.earn-layout.is-closed{grid-template-columns:minmax(0,760px);justify-content:center}
.earn-rail,.earn-card{background:var(--e-card);border:1px solid var(--e-w12);border-radius:var(--radius-panel)}
.earn-rail{padding:24px 20px;position:sticky;top:16px}
.earn-rail-brand{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:20px}
.earn-rail-brand>span{display:flex;align-items:center;gap:10px}
.earn-timer-val{font-size:44px;line-height:1.05;font-weight:600;color:var(--e-gold);margin:0 0 8px}
.earn-timer-caption{font-size:13px;color:var(--e-w72);margin:0 0 10px}
.earn-timer-bar{height:3px;background:var(--e-w12);border-radius:999px;overflow:hidden;margin-bottom:22px}
.earn-timer-bar>span{display:block;height:100%;background:var(--e-gold);transition:width .4s linear}
.earn-steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.earn-step-btn{width:100%;min-height:44px;display:flex;align-items:center;gap:12px;padding:8px 12px;border-radius:12px;border:1px solid transparent;background:none;color:var(--e-w72);font-family:inherit;font-size:14px;font-weight:500;text-align:left;cursor:default}
.earn-step-btn.is-done{color:var(--e-w);cursor:pointer}
.earn-step-btn.is-done:hover{background:var(--color-chip-soft)}
.earn-step-btn.is-current{color:var(--e-w);background:var(--color-accent-tint);border-color:var(--color-accent-line)}
.earn-step-dot{width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;flex-shrink:0;background:var(--color-hover);color:var(--e-w82)}
.is-current .earn-step-dot{background:var(--e-coral);color:var(--e-ink)}
.is-done .earn-step-dot{background:var(--e-sea);color:var(--e-ink)}
.earn-step-ts{margin-left:auto;font-size:12px;color:var(--e-w72)}
.earn-step-btn.is-locked{color:var(--color-ink-3);cursor:not-allowed}.is-locked .earn-step-dot{background:transparent;border:1px dashed var(--color-line-strong);color:var(--color-ink-3)}
.earn-step-lock{margin-left:auto;display:inline-flex;color:var(--color-ink-3)}
.earn-steps-hint{display:flex;align-items:center;gap:8px;margin:14px 0 0;padding:10px 12px;border-radius:12px;background:var(--color-chip-soft);font-size:13px;line-height:1.4;color:var(--e-w82)}.earn-steps-hint svg{flex-shrink:0}
.earn-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.earn-facts{margin:0 0 8px;padding:18px 20px;border-radius:16px;border:1px solid var(--e-w12);background:var(--e-bg);display:flex;flex-direction:column;gap:14px}
.earn-facts dt{font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--e-w72);margin:0 0 4px}
.earn-facts dd{margin:0;font-size:14px;line-height:1.55;color:var(--e-w)}
.earn-points{list-style:none;margin:0 0 18px;padding:20px 22px;border-radius:16px;border:1px solid var(--e-w12);background:var(--e-bg);display:flex;flex-direction:column;gap:14px}
.earn-points li{position:relative;padding-left:18px;font-size:14px;line-height:1.55;color:var(--e-w82);text-wrap:pretty}
.earn-points li::before{content:"";position:absolute;left:0;top:.55em;width:6px;height:6px;border-radius:50%;background:var(--e-coral)}
.earn-points strong{color:var(--e-w);font-weight:600}
.earn-resale-foot{font-size:13px;line-height:1.5;color:var(--e-w72);margin:0 0 20px}
.earn-resale-foot a{color:var(--e-w);text-decoration:underline;text-underline-offset:2px}
.earn-discount-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px 16px}
.earn-discount-hint{font-size:13px;line-height:1.45;color:var(--e-w82);margin:0;flex:1 1 260px;min-width:0;text-wrap:pretty}
.earn-wallet-picker{margin-top:12px;padding:14px;border-radius:14px;border:1px solid var(--e-w18);background:var(--e-bg)}
.earn-wallet-picker-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;font-size:13px;color:var(--e-w82)}
.earn-wallet-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.earn-wallet-opt{width:100%;min-height:46px;padding:10px 14px;border-radius:12px;border:1px solid var(--e-w18);background:var(--color-chip-soft);color:var(--e-w);font-family:inherit;font-size:14px;font-weight:500;display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;text-align:left;transition:background-color 150ms,border-color 150ms}
.earn-wallet-opt:hover:not(:disabled){background:var(--color-hover);border-color:var(--e-coral)}
.earn-wallet-badge{font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;padding:3px 8px;border-radius:999px;background:var(--color-positive-tint);color:var(--e-sea);flex-shrink:0}
.earn-shortcut-card{margin-top:10px;padding:14px 16px;border-radius:14px;border:1px solid var(--color-positive-line);background:var(--color-positive-tint)}
.earn-shortcut-title{font-size:14px;font-weight:600;color:var(--e-w);margin:0 0 10px;overflow-wrap:anywhere}
.earn-session{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;margin:-8px 0 20px;padding:8px 8px 8px 14px;border-radius:12px;border:1px solid var(--e-w12);font-size:13px;color:var(--e-w82)}
.earn-session-out{min-height:36px;padding:0 14px;font-size:13px}
.earn-signin{max-width:480px;max-height:calc(100vh - 40px);overflow-y:auto}
.earn-signin-title{margin:0 0 8px;font-size:22px;font-weight:600;letter-spacing:-.01em}
.earn-signin-option .earn-btn,.earn-signin-option .earn-btn-ghost{width:100%;min-height:48px}
.earn-signin-option .earn-btn-ghost+.earn-help,.earn-signin-option .earn-btn+.earn-help{margin-top:8px}
.earn-signin-option [data-action="signin-cancel"]{margin-top:8px}
.earn-signin-or{display:flex;align-items:center;gap:12px;margin:16px 0;font-size:12px;color:var(--e-w72)}.earn-signin-or::before,.earn-signin-or::after{content:"";flex:1;height:1px;background:var(--e-w12)}
.earn-cli{margin-top:18px;border-top:1px solid var(--e-w12);padding-top:14px}
.earn-cli summary{cursor:pointer;font-size:13px;font-weight:500;color:var(--e-w82);min-height:32px;display:flex;align-items:center;gap:8px;list-style:none}.earn-cli summary::-webkit-details-marker{display:none}
.earn-cli summary::before{content:"";width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);transition:transform 150ms}.earn-cli[open] summary::before{transform:rotate(45deg)}
.earn-rail-foot{margin-top:16px;padding-top:14px;border-top:1px solid var(--e-w12)}
.earn-cli pre{margin:10px 0;padding:12px;border-radius:10px;background:var(--e-bg);border:1px solid var(--e-w12);font-size:11.5px;line-height:1.5;white-space:pre-wrap;word-break:break-all;color:var(--e-w82)}
.earn-frozen{margin-top:14px}
.earn-mobile-head{display:none}
.earn-card{padding:40px;max-width:760px}.earn-card.is-entering{animation:earnIn 300ms var(--ease-out,cubic-bezier(.23,1,.32,1))}
@keyframes earnIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.earn-h1,.earn-h2{font-weight:600;letter-spacing:-.02em;margin:0 0 12px;text-wrap:balance}
.earn-h1{font-size:32px;line-height:1.15}.earn-h2{font-size:26px;line-height:1.2}
.earn-body{font-size:15px;line-height:1.55;color:var(--e-w82);margin:0 0 24px;text-wrap:pretty}
.earn-field{margin-bottom:20px}
.earn-label{display:block;font-size:14px;font-weight:500;margin-bottom:8px}
.earn-help{font-size:13px;line-height:1.5;color:var(--e-w72);margin:6px 0 0}
.earn-input,.earn-select{width:100%;min-height:46px;padding:10px 14px;border-radius:12px;border:1px solid var(--e-w18);background:var(--e-bg);color:var(--e-w);font-size:14px;box-sizing:border-box}
.earn-select{color-scheme:inherit}.earn-select option,.earn-select optgroup{background-color:var(--color-inset);color:var(--color-ink)}.earn-select option:disabled{color:var(--color-ink-3)}
.earn-combo{position:relative;width:100%}
.earn-combo-btn{width:100%;min-height:46px;padding:10px 14px;border-radius:12px;border:1px solid var(--e-w18);background:var(--e-bg);color:var(--e-w);font-family:inherit;font-size:14px;display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;text-align:left;box-sizing:border-box}
.earn-combo-btn:hover:not(:disabled){border-color:var(--color-line-strong)}
.earn-combo-btn:disabled{opacity:.5;cursor:not-allowed}
.earn-combo-val{display:flex;align-items:center;gap:8px;min-width:0;flex:1;overflow:hidden}
.earn-combo-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.earn-combo-chev{width:8px;height:8px;border-right:1.5px solid var(--e-w72);border-bottom:1.5px solid var(--e-w72);transform:rotate(45deg);flex-shrink:0;margin-right:2px;transition:transform 150ms}
.earn-combo-btn[aria-expanded="true"] .earn-combo-chev{transform:rotate(-135deg);margin-top:4px}
.earn-badge-verified{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:600;line-height:1.35;color:var(--e-sea);background:var(--color-positive-tint);border:1px solid var(--color-positive-line);flex-shrink:0;white-space:nowrap}
.earn-combo-panel{position:absolute;left:0;right:0;top:calc(100% + 6px);z-index:40;border-radius:14px;border:1px solid var(--e-w18);background:var(--color-surface);box-shadow:var(--shadow-pop);overflow:hidden}
.earn-combo-panel[hidden]{display:none}
.earn-combo-search-wrap{padding:10px;border-bottom:1px solid var(--e-w12);background:var(--color-surface-subtle)}
.earn-combo-search{width:100%;min-height:40px;padding:8px 12px;border-radius:10px;border:1px solid var(--e-w18);background:var(--e-bg);color:var(--e-w);font-family:inherit;font-size:14px;box-sizing:border-box}
.earn-combo-search::placeholder{color:var(--e-w72)}
.earn-combo-list{list-style:none;margin:0;padding:6px;max-height:280px;overflow-y:auto;overscroll-behavior:contain}
.earn-combo-group{padding:8px 10px 4px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--e-w72)}
.earn-combo-opt{width:100%;min-height:44px;padding:8px 10px;border:0;border-radius:10px;background:transparent;color:var(--e-w);font-family:inherit;font-size:14px;display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;text-align:left;box-sizing:border-box}
.earn-combo-opt:hover,.earn-combo-opt.is-active{background:var(--color-hover)}
.earn-combo-opt[aria-selected="true"]{background:var(--color-positive-tint)}
.earn-combo-opt-label{display:flex;align-items:center;gap:8px;min-width:0;flex:1;overflow-wrap:anywhere}
.earn-combo-check{width:14px;color:var(--e-sea);font-weight:700;flex-shrink:0}
.earn-combo-empty{padding:14px 12px;font-size:13px;color:var(--e-w72);text-align:center}
.earn-shell :focus-visible{outline:2px solid var(--e-coral);outline-offset:1px}
.earn-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.earn-row>.earn-input{flex:1;min-width:0}
.earn-checkbox{display:flex;align-items:flex-start;gap:12px;font-size:14px;line-height:1.45;color:var(--e-w82);margin:20px 0 24px;cursor:pointer}
.earn-acks{border:0;margin:20px 0 24px;padding:0;min-width:0}.earn-acks legend{padding:0;margin:0 0 10px;font-size:14px;font-weight:600;color:var(--e-w)}.earn-acks .earn-checkbox{margin:0 0 12px}.earn-acks .earn-help{margin:0}
.earn-resale-note{border-left:2px solid var(--e-coral);padding:2px 0 2px 12px;margin:0 0 20px}
.earn-acks a,.earn-resale-note a{text-decoration:underline;text-underline-offset:2px}
.earn-pct{display:inline-flex;align-items:center;gap:6px}.earn-pct input{width:84px;text-align:right}.earn-pct-sm input{width:64px;min-height:36px;padding:0 8px;font-size:14px}
.earn-price-table td:first-child{white-space:normal;overflow-wrap:anywhere;min-width:150px}.earn-price-table th{white-space:nowrap}
.earn-offer-price{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin:10px 0}
.earn-match-toggle{margin:14px 0 0;padding:12px 14px;border-radius:12px;border:1px solid var(--e-w12);background:var(--color-chip-soft)}
.earn-market-hint{font-size:12px;color:var(--e-w72);margin:4px 0 0 28px}
.earn-market-hint strong{color:var(--e-sea);font-weight:600}
.earn-demand-list{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}
.earn-demand-row{padding:11px 13px;border-radius:11px;border:1px solid var(--e-w12);background:var(--color-inset);display:flex;flex-direction:column;gap:5px}
.earn-demand-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.earn-demand-model{font-size:13px;overflow-wrap:anywhere}
.earn-demand-detail{font-size:12px;color:var(--e-w72)}
.earn-demand-pill{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:600;white-space:nowrap;flex-shrink:0}
.earn-demand-pill.is-good{color:var(--e-sea);background:var(--color-positive-tint);border:1px solid var(--color-positive-line)}
.earn-demand-pill.is-warn{color:var(--e-gold);background:var(--color-warning-tint);border:1px solid var(--color-warning-line)}
.earn-demand-pill.is-bad{color:var(--color-accent);background:var(--color-accent-tint);border:1px solid var(--color-accent-line)}
.earn-demand-pill.is-neutral{color:var(--e-w72);background:var(--color-chip);border:1px solid var(--e-w18)}
@media (max-width:640px){.earn-table.earn-price-table thead{display:none}.earn-table.earn-price-table,.earn-table.earn-price-table tbody{display:block}.earn-table.earn-price-table tr{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;padding:14px 0;border-bottom:1px solid var(--color-line)}.earn-table.earn-price-table td{border:0;padding:0;min-width:0}.earn-table.earn-price-table td.num{text-align:right}.earn-table.earn-price-table td[data-label]{grid-column:1 / -1;display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:13px}.earn-table.earn-price-table td[data-label]::before{content:attr(data-label);color:var(--e-w72);font-family:var(--font-sans);font-size:12px;white-space:normal;text-align:left}.earn-table.earn-price-table td.earn-pct-cell{grid-column:2;grid-row:1}}
.earn-checkbox input{width:20px;height:20px;margin-top:2px;accent-color:var(--e-coral);flex-shrink:0}
.earn-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:24px}
.earn-btn,.earn-btn-ghost{display:inline-flex;align-items:center;justify-content:center;border-radius:var(--radius-control);font-family:inherit;cursor:pointer;text-decoration:none;transition:background-color 150ms,transform 150ms var(--ease-out,ease-out)}
.earn-btn{min-height:48px;padding:0 26px;border:none;background:var(--e-coral);color:var(--e-ink);font-size:15px;font-weight:600}
.earn-btn:hover:not([aria-disabled="true"]){background:var(--color-accent-hover)}
.earn-btn:active:not([aria-disabled="true"]),.earn-btn-ghost:active:not(:disabled){transform:scale(.97)}
.earn-btn[aria-disabled="true"],.earn-btn:disabled{opacity:.4;cursor:not-allowed}
.earn-btn-ghost{min-height:44px;padding:0 18px;border:1px solid var(--e-w18);background:none;color:var(--e-w);font-size:14px;font-weight:500}
.earn-btn-ghost:hover:not(:disabled){background:var(--color-hover)}
.earn-sound{min-height:36px;padding:0 12px;font-size:12px;white-space:nowrap;flex-shrink:0}
.earn-sound-slot,.earn-rail-brand>.earn-sound-slot{display:contents}
.earn-reason{font-size:13px;color:var(--e-w72)}
.earn-bind{list-style:none;margin:20px 0 16px;padding:0;display:flex;flex-direction:column;gap:12px}.earn-bind-step{display:flex;gap:14px;align-items:flex-start;padding:16px;border-radius:14px;border:1px solid var(--e-w12);background:var(--color-inset)}.earn-bind-step strong{font-size:15px}.earn-bind-step.is-done .earn-step-dot{background:var(--e-sea);color:var(--e-ink)}.earn-bind-step.is-waiting{opacity:.72}
.earn-chip{display:inline-flex;flex-wrap:wrap;align-items:center;gap:10px;padding:10px 16px;border-radius:14px;border:1px solid var(--e-sea);background:var(--color-positive-tint);font-size:14px;max-width:100%;overflow-wrap:anywhere}
.earn-error-box,.earn-notice{padding:16px 18px;border-radius:14px;margin:18px 0;font-size:14px;line-height:1.5}
.earn-error-box{border:1px solid var(--color-accent-line);background:var(--color-accent-tint)}
.earn-error-box strong{color:var(--color-accent);display:block;margin-bottom:4px}
.earn-notice{border:1px solid var(--color-info-line);background:var(--color-info-tint)}
.earn-notice strong{display:block;margin-bottom:4px;font-size:15px}
.earn-notice.is-preview{border-color:var(--color-warning-line);background:var(--color-warning-tint);margin-top:0}
.earn-notice.is-preview strong{display:inline;color:var(--e-gold)}
.earn-mode-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:20px}
.earn-mode-card{padding:16px;border-radius:16px;border:1px solid var(--e-w18);background:var(--e-bg);color:var(--e-w);font-family:inherit;text-align:left;cursor:pointer}
.earn-mode-card.is-selected{border-color:var(--e-coral);background:var(--color-accent-tint)}
.earn-mode-card strong{display:block;font-size:15px;margin-bottom:6px}
.earn-mode-card span{display:block;font-size:13px;line-height:1.45;color:var(--e-w82)}
.earn-table-wrap{overflow-x:auto;margin:16px 0 10px}
.earn-table{width:100%;border-collapse:collapse;font-size:14px}
.earn-table th{text-align:left;font-weight:500;font-size:13px;color:var(--e-w72);padding:10px 8px;border-bottom:1px solid var(--e-w12);vertical-align:bottom}
.earn-table td{padding:12px 8px;border-bottom:1px solid var(--color-line);white-space:nowrap}
.earn-table .num{text-align:right}
.earn-money,.earn-cash{color:var(--e-gold)}.earn-cash{font-weight:600}
.earn-sub{background:var(--e-bg);border:1px solid var(--e-w12);border-radius:16px;padding:20px;margin-top:20px}
.earn-sub>strong{display:block;font-size:14px;margin-bottom:10px}
.earn-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;font-size:13px}
.earn-list>li{display:flex;justify-content:space-between;gap:10px}
.earn-kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px;font-size:14px}
.earn-kv span{display:block;font-size:12px;color:var(--e-w72);margin-bottom:2px}
.earn-check-pop{width:56px;height:56px;border-radius:50%;background:var(--e-sea);color:var(--e-ink);display:inline-flex;align-items:center;justify-content:center;font-size:28px;font-weight:700;margin-bottom:16px;animation:earnPop 600ms ease-out}
@keyframes earnPop{0%{transform:scale(.6)}65%{transform:scale(1.06)}100%{transform:scale(1)}}
.earn-live-total{font-size:56px;line-height:1.05;font-weight:600;color:var(--e-gold);margin:12px 0 8px}
.earn-status{display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:500}
.earn-dot{width:10px;height:10px;border-radius:50%;display:inline-block;background:var(--color-ink-3)}
.earn-dot.seafoam{background:var(--e-sea)}.earn-dot.coral{background:var(--e-coral)}
.earn-feed{list-style:none;margin:12px 0 0;padding:0;display:flex;flex-direction:column;gap:8px}
.earn-feed>li{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:10px;background:var(--color-inset);border:1px solid var(--color-hover);font-size:13px}.earn-feed>li.is-new{animation:earnIn 250ms var(--ease-out,ease-out)}
.earn-offer-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.earn-offer-row{padding:12px 14px;border-radius:12px;border:1px solid var(--e-w12);background:var(--color-chip-soft)}
.earn-offer-row .earn-row{margin-top:10px}.earn-offer-row .earn-row:first-child{margin-top:0}
.earn-offer-row .earn-error-box{margin:10px 0 0}
.earn-range{width:100%;max-width:420px;accent-color:var(--e-coral)}
.earn-modal-back{position:fixed;inset:0;background:var(--color-backdrop);display:flex;align-items:center;justify-content:center;padding:20px;z-index:9999}
.earn-modal{background:var(--e-card);border:1px solid var(--e-w18);border-radius:20px;padding:28px;max-width:440px;width:100%}
.earn-preview-bar{margin-top:24px;padding:14px 18px;border-radius:16px;border:1px dashed var(--color-warning-line);font-size:13px}
.earn-preview-bar div{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.earn-preview-bar button{min-height:36px;padding:0 12px;border-radius:8px;border:1px solid var(--e-w18);background:var(--e-bg);color:var(--e-w);font-size:12px;cursor:pointer}
@media (max-width:1023px){.earn-layout{grid-template-columns:1fr;gap:16px}.earn-rail{display:none}.earn-mobile-head{display:flex;align-items:center;justify-content:space-between;gap:12px;background:var(--e-card);border:1px solid var(--e-w12);border-radius:16px;padding:14px 18px}.earn-card{padding:20px;max-width:100%}.earn-mode-grid{grid-template-columns:1fr}.earn-live-total{font-size:44px}}
@media (prefers-reduced-motion: reduce){.earn-shell *,.earn-shell *::before,.earn-shell *::after{animation:none!important;transition:none!important}}
`;
  document.head.appendChild(style);
}

export function mount(root, { toast }) {
  ensureStyles();
  trackEvent('earn_view');

  const params = new URLSearchParams(location.search);
  // Simulated data only on local and Vercel preview hosts; never on malibu.tech.
  const localPreviewAvailable = isPreviewHost();
  // A wallet seller session (sessionStorage, this tab only) or a GitHub
  // Console key; the seller session wins when both exist.
  // Re-read on use: a sign-out or key change elsewhere in this tab clears it.
  let sellerSession = loadSellerSession();
  const currentSellerSession = () => (sellerSession = loadSellerSession());
  const hasSellerAuth = () => Boolean(currentSellerSession()) || authMode() === 'key';
  const signedInInitial = hasSellerAuth() || (localPreviewAvailable && params.get('signed_in') !== '0');

  let startedAt = null;
  try { startedAt = Number(sessionStorage.getItem(TIMER_KEY)) || null; } catch { /* noop */ }
  if (signedInInitial && !startedAt) {
    startedAt = Date.now();
    try { sessionStorage.setItem(TIMER_KEY, String(startedAt)); } catch { /* noop */ }
  }

  // The key lives only in this closure; never stored, logged or re-rendered.
  let ephemeralKey = '';

  const previewProviders = routableProviders(PREVIEW_PROVIDERS);
  const state = {
    previewMode: localPreviewAvailable && !hasSellerAuth(),
    signedIn: signedInInitial,
    step: signedInInitial ? 2 : 1,
    completedSteps: signedInInitial ? { 1: '0:00' } : {},
    liveInText: '',
    providers: localPreviewAvailable ? previewProviders : [],
    providersLoaded: false,
    market: {}, // pricing bounds and seller_terms_version from /providers
    showSignIn: false, // the seller sign-in dialog
    signInStep: 'idle', // idle | connecting | signing | minting
    signInError: '',
    signInErrorMessage: '',
    showSignInWalletPicker: false,
    previewWallet: '', // preview hosts only: a simulated wallet session
    marketNotOpen: false,
    selfServe: true,
    selectedProviderId: localPreviewAvailable ? 'aws_bedrock_mantle' : '',
    providerMenuOpen: false,
    providerQuery: '',
    providerActiveIdx: -1,
    region: 'us-east-1',
    project: '',
    showKey: false,
    ackProviderTerms: false, // resale acknowledgements (SPEC-056 v0.4.8)
    ackPersistsState: false,
    discoverState: 'idle', // idle | checking | accepted | rejected
    discoverErrorCode: '',
    discoverErrorMessage: '',
    keyLast4: '',
    discoveredModels: [],
    selectedModels: new Set(),
    discountPct: null, // key default discount off list price; null = the advertised default
    modelDiscounts: new Map(), // model id -> discount, only where it differs from the key default
    matchBest: false,
    marketSummary: localPreviewAvailable ? { ...PREVIEW_MARKET_SUMMARY } : {},
    capDailyUSD: 25,
    rateCard: { version: '', updated: '', byModel: {} },
    rateCardState: 'loading', // loading | ready | failed
    modelAliases: new Map(), // lowercased model name -> its /v1/models alias group
    payoutAddress: '',
    payoutLocked: false, // true once the backend has bound a payout address
    walletError: '',
    // First bind: a fresh GitHub sign-in ticket plus a wallet signature.
    bindTicket: loadBindTicket(), // { ticket, expiresAt } in sessionStorage only
    bindStep: 'idle', // idle | signing_in | connecting | signing | binding
    bindProvider: 'github', // 'github' | 'google'
    walletAddress: '', // connected, not yet bound
    walletId: '', // selected EVM wallet id from discoverWalletProviders
    walletName: '', // selected EVM wallet display name (e.g. Phantom EVM, MetaMask)
    showWalletPicker: false,
    pickerLoading: false,
    evmShortcut: null, // default EVM sign-in wallet shortcut when Console signed in with EVM
    walletPickerDismissedShortcut: false,
    bindErrorCode: takeBindError(), // set once after a same-tab sign-in
    bindErrorDetail: '', // optional sanitized client wallet RPC error detail
    authErrorCode: '',
    authErrorMessage: '',
    liveCheckState: 'idle', // idle | running | passed | failed
    liveCheckResults: [],
    notListed: [], // models a partial go-live could not list
    notListedError: '',
    liveCheckError: '',
    liveCheckErrorCode: '',
    sellerCheck: 'pending', // pending | none | found | failed: does this account have offers or earnings?
    offers: [],
    offerBusyId: '',
    offerActionError: null, // { offerId, code, message }
    removeTargetId: '',
    earnings: { available_usdc: 0, paid_usdc: 0, total_earned_usdc: null, recent_requests: 0, today_earned_usd: 0, today_cap_usd: 25, today_cap_unlimited: false, feed: [], demand_by_model: localPreviewAvailable ? PREVIEW_DEMAND_BY_MODEL : [] },
    payouts: { available_usdc: 0, in_flight_usdc: 0, paid_usdc: 0, converted_usdc: 0, history: [] },
    payoutDestination: 'usdc', // 'usdc' | 'credits'
    converting: false,
    // An older Gateway sends no track or hold fields; the view hides them.
    earningsNotOpen: false,
    paidCount: null,
    healthLog: [],
    showHealthLog: false,
    withdrawStatus: '',
    withdrawing: false,
    withdrawErrorCode: '',
    payoutsNotOpen: false,
    showRemoveModal: false,
  };

  let sessionGen = 0; // bumped at each sign-in and sign-out
  let timerInterval = null;
  let pollInterval = null;
  let autoJumpTimeout = null;
  let destroyed = false;
  const seenFeed = new Set();

  function authHeaders() {
    const key = currentSellerSession()?.key || loadKey();
    const h = { 'Content-Type': 'application/json' };
    if (key) h.Authorization = `Bearer ${key}`;
    return h;
  }

  function elapsedSeconds() {
    return startedAt ? Math.max(0, (Date.now() - startedAt) / 1000) : 0;
  }

  function markStepDone(stepId) {
    if (!state.completedSteps[stepId]) state.completedSteps[stepId] = formatTimer(elapsedSeconds());
  }

  async function loadInitialData() {
    try {
      const headers = hasSellerAuth() ? authHeaders() : { Accept: 'application/json' };
      const res = await fetch(`${API_BASE}/providers`, { headers });
      if (res.ok) {
        const body = await res.json();
        const routable = routableProviders(body.providers);
        state.selfServe = body.self_serve !== false;
        state.market = {
          buyback_factor: body.buyback_factor, min_multiplier: body.min_multiplier, max_multiplier: body.max_multiplier,
          min_discount_percent: body.min_discount_percent, max_discount_percent: body.max_discount_percent,
          default_discount_percent: body.default_discount_percent, marketplace_fee_bps: body.marketplace_fee_bps,
          seller_terms_version: body.seller_terms_version,
        };
        if (body.market_summary && typeof body.market_summary === 'object') {
          state.marketSummary = body.market_summary;
        } else if (!state.previewMode) {
          state.marketSummary = {};
        }
        if (routable.length > 0) {
          state.providers = routable;
          Object.assign(state, { marketNotOpen: false, authErrorCode: '', authErrorMessage: '' });
          if (!routable.some((p) => p.id === state.selectedProviderId)) state.selectedProviderId = routable[0].id;
        } else if (!state.previewMode) state.marketNotOpen = true;
      } else if (!state.previewMode) {
        // 404/503 or a not-open code before the seller routes deploy: a calm
        // status banner. Anything else (auth, 500) is shown as an error.
        const err = await readApiError(res);
        if (isNotOpenYet(res.status, err.code)) state.marketNotOpen = true;
        else setAuthError(err.code, err.message);
      }
    } catch {
      if (!state.previewMode) setAuthError('network_error');
    }
    state.providersLoaded = true;
    if (sellerSession?.payoutBound) applyBoundPayoutAddress(sellerSession.wallet);
    if (!destroyed) render();

    if (LISTINGS_CLOSED) {
      // Nothing is priced here, so the account check does not wait for prices.
      await loadExistingOffers();
      if (!destroyed) render();
      await loadRateCard();
    } else {
      await loadRateCard();
      await loadExistingOffers();
    }
    if (!destroyed) render();
  }

  // While listings are closed, a seller whose offers are all removed still
  // needs the dashboard to withdraw what is left.
  async function checkRemainingBalance(gen) {
    const res = await fetch(`${API_BASE}/earnings`, { headers: authHeaders() });
    const err = res.ok ? null : await readApiError(res);
    const e = res.ok ? await res.json() : null;
    if (gen !== sessionGen || destroyed) return;
    if (!e) {
      state.sellerCheck = 'failed';
      if (isAuthErrorCode(err.code)) setAuthError(err.code, err.message);
      return;
    }
    const sold = ['total_earned_usdc', 'available_usdc', 'pending_usdc', 'in_flight_usdc', 'paid_usdc'].some((k) => Number(e[k]) > 0);
    if (!sold) { state.sellerCheck = 'none'; return; }
    state.sellerCheck = 'found';
    state.step = 7;
    await refreshLiveDashboard();
  }

  // A seller with offers goes straight to the Live screen. Replies for a
  // session that has since ended (sign-out, another sign-in) are dropped.
  async function loadExistingOffers() {
    if (!state.previewMode && !state.marketNotOpen && hasSellerAuth()) {
      const gen = sessionGen;
      state.sellerCheck = 'pending';
      try {
        const res = await fetch(`${API_BASE}/offers`, { headers: authHeaders() });
        if (!res.ok) {
          const err = await readApiError(res);
          if (gen !== sessionGen) return;
          state.sellerCheck = 'failed';
          if (isAuthErrorCode(err.code)) setAuthError(err.code, err.message);
        } else {
          const data = await res.json();
          if (gen !== sessionGen || !state.signedIn) return;
          setAuthError('', '');
          applyBoundPayoutAddress(data.payout_address);
          if (Array.isArray(data.offers) && data.offers.length > 0) {
            state.offers = data.offers;
            state.sellerCheck = 'found';
            state.step = 7;
            for (let i = 1; i <= 6; i++) markStepDone(i);
            await refreshLiveDashboard();
          } else if (LISTINGS_CLOSED) {
            await checkRemainingBalance(gen);
          }
        }
      } catch {
        // Stay on onboarding, or say the check failed while listings are closed.
        if (gen === sessionGen && state.sellerCheck === 'pending') state.sellerCheck = 'failed';
      }
    } else {
      state.sellerCheck = state.marketNotOpen ? 'failed' : 'none';
    }
  }

  // The console shell loads the same rate card and model list; api.js
  // shares one request for each. The model list only adds aliases, so a
  // failure there still leaves exact and vendor-prefix matches.
  async function loadRateCard() {
    const [rateCardRes, modelsRes] = await Promise.allSettled([
      getRateCard(),
      (async () => {
        if (authMode() !== 'key') await ensureDemoToken().catch(() => null);
        return listModels();
      })(),
    ]);
    if (modelsRes.status === 'fulfilled') state.modelAliases = buildModelAliasMap(modelsRes.value);
    if (rateCardRes.status === 'fulfilled') {
      state.rateCard = parseRateCard(rateCardRes.value);
      state.rateCardState = Object.keys(state.rateCard.byModel).length ? 'ready' : 'failed';
    } else {
      state.rateCardState = 'failed';
    }
    dropUnpricedSelections();
  }

  async function refreshLiveDashboard() {
    if (state.previewMode || !hasSellerAuth()) return;
    const gen = sessionGen;
    try {
      const [offRes, earnRes, payRes, logRes] = await Promise.all(
        ['offers', 'earnings', 'payouts', 'health-log'].map((p) => fetch(`${API_BASE}/${p}`, { headers: authHeaders() })),
      );
      // Read every body first, then apply them together, and only for the
      // session that asked: nothing lands between reads or after sign-out.
      const offers = offRes.ok ? await offRes.json() : null;
      const offErr = offRes.ok ? null : await readApiError(offRes);
      const earnings = earnRes.ok ? await earnRes.json() : null;
      const payouts = payRes.ok ? await payRes.json() : null;
      const log = logRes.ok ? await logRes.json() : null;
      if (gen !== sessionGen || destroyed) return;
      if (offers) {
        state.offers = offers.offers || [];
        setAuthError('', '');
        applyBoundPayoutAddress(offers.payout_address);
      } else if (isAuthErrorCode(offErr.code)) {
        setAuthError(offErr.code, offErr.message);
        if (gen !== sessionGen) { render(); return; }
      }
      state.earningsNotOpen = !earnRes.ok && isNotOpenYet(earnRes.status);
      if (earnings) state.earnings = earnings;
      if (payouts) {
        state.payouts = payouts;
        // Celebrate the first time a payout lands while the page is open.
        const paid = (state.payouts.history || []).filter((p) => p.status === 'paid').length;
        if (state.paidCount !== null && paid > state.paidCount && !destroyed) celebrate();
        state.paidCount = paid;
      }
      if (log) state.healthLog = log.events || [];
      render();
    } catch { /* keep the last good data */ }
  }

  function currentProvider() {
    const list = routableProviders(state.providers);
    return list.find((p) => p.id === state.selectedProviderId) || list[0] || { supported_models: [] };
  }

  function setAuthError(code, message) {
    if (code === 'invalid_seller_key' && sellerSession) endSellerSession();
    state.authErrorCode = code;
    state.authErrorMessage = code ? (message || errorMessage(code)) : '';
  }

  // The backend locks the first payout address bound to the seller account.
  function applyBoundPayoutAddress(addr) {
    if (!isValidEvmAddress(addr)) return;
    state.payoutAddress = String(addr).trim();
    state.payoutLocked = true;
  }

  async function reloadBoundPayoutAddress() {
    try {
      const res = await fetch(`${API_BASE}/offers`, { headers: authHeaders() });
      if (res.ok) applyBoundPayoutAddress((await res.json()).payout_address);
    } catch { /* keep current state */ }
  }

  function rateFor(modelId) {
    return resolveModelRate(modelId, state.rateCard.byModel, state.modelAliases);
  }

  // Preview hosts with no /providers answer price like a Gateway with the
  // 30-95% discount range, pre-filled at 50%.
  const PREVIEW_MARKET = { seller_terms_version: 'preview', min_discount_percent: 30, max_discount_percent: 95, default_discount_percent: 50 };

  function pricingBounds() {
    const live = state.market && (state.market.seller_terms_version || state.market.min_multiplier);
    return discountBounds(state.previewMode && !live ? PREVIEW_MARKET : state.market);
  }

  function keyDiscount() {
    const b = pricingBounds();
    return clampDiscount(state.discountPct ?? b.def, b);
  }

  function modelDiscount(modelId) {
    const def = keyDiscount();
    return state.modelDiscounts.has(modelId) ? clampDiscount(state.modelDiscounts.get(modelId), pricingBounds(), def) : def;
  }

  function modelRates(modelId) {
    return sellerRatesAtDiscount(rateFor(modelId), modelDiscount(modelId));
  }

  function acksGiven() {
    return state.ackProviderTerms && state.ackPersistsState;
  }

  function pricingSummary(models) {
    const ds = models.map((m) => modelDiscount(m));
    if (ds.length === 0) return `${keyDiscount()}% off list price`;
    const lo = Math.min(...ds);
    const hi = Math.max(...ds);
    return lo === hi ? `${lo}% off list price` : `${lo}% to ${hi}% off list price, set per model`;
  }

  // A model the loaded rate card has no price for would pay the seller
  // nothing, so it is never selected. Until a rate card has loaded (still
  // loading, or the request failed) nothing is known to be unpriced, so no
  // model is blocked; dropUnpricedSelections() runs after each load.
  function isPriced(modelId) {
    if (state.rateCardState !== 'ready') return true;
    return Boolean(modelRates(modelId));
  }

  function pricedSelection(models) {
    return new Set(models.map((m) => m.model_id).filter((id) => isPriced(id)));
  }

  function dropUnpricedSelections() {
    for (const id of [...state.selectedModels]) if (!isPriced(id)) state.selectedModels.delete(id);
  }

  function goLiveSucceeded(count) {
    ephemeralKey = '';
    state.liveCheckState = 'passed';
    markStepDone(5);
    state.liveInText = formatTimer(elapsedSeconds());
    trackEvent('offer_created', { count });
    render();
    refreshLiveDashboard(); // loads the hold window shown on the next screen
    const gen = sessionGen;
    autoJumpTimeout = setTimeout(() => {
      if (destroyed || gen !== sessionGen) return;
      state.step = 6;
      render();
      celebrate();
    }, 600);
  }

  async function runDiscover(rawKey) {
    const key = String(rawKey || '').trim();
    if (!key) return;
    ephemeralKey = key;
    Object.assign(state, { discoverState: 'checking', discoverErrorCode: '', discoverErrorMessage: '' });
    trackEvent('key_submitted', { provider_id: state.selectedProviderId });
    render();

    if (state.previewMode) {
      await new Promise((r) => setTimeout(r, 650));
      if (destroyed) return;
      state.keyLast4 = key.slice(-4);
      state.discoveredModels = (currentProvider().supported_models || []).map((m, i) => ({ model_id: m.model_id, check: { ok: true, latency_ms: 210 + i * 75 } }));
      state.selectedModels = pricedSelection(state.discoveredModels);
      state.discoverState = 'accepted';
      trackEvent('discover_passed', { provider_id: state.selectedProviderId });
      render();
      return;
    }

    const prov = currentProvider();
    const gen = sessionGen;
    try {
      const res = await fetch(`${API_BASE}/discover`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          provider_id: state.selectedProviderId,
          api_key: key,
          region: prov.requires_region ? state.region : undefined,
          project: prov.requires_project ? state.project : undefined,
        }),
      });
      if (!res.ok) {
        const err = await readApiError(res, 'provider_probe_failed');
        if (gen !== sessionGen || destroyed) return;
        ephemeralKey = '';
        if (isAuthErrorCode(err.code)) setAuthError(err.code, err.message);
        if (!state.signedIn) { render(); return; }
        Object.assign(state, { discoverState: 'rejected', discoverErrorCode: err.code, discoverErrorMessage: err.message });
        trackEvent('discover_failed', { reason: err.code });
        render();
        return;
      }
      const data = await res.json();
      if (gen !== sessionGen || destroyed) return;
      state.keyLast4 = data.key_last4 || '';
      state.discoveredModels = (data.models || []).filter((m) => m.check?.ok);
      state.selectedModels = pricedSelection(state.discoveredModels);
      state.discoverState = 'accepted';
      trackEvent('discover_passed', { provider_id: state.selectedProviderId });
    } catch {
      if (gen !== sessionGen || destroyed) return;
      ephemeralKey = '';
      Object.assign(state, { discoverState: 'rejected', discoverErrorCode: 'network_error', discoverErrorMessage: errorMessage('network_error') });
    }
    render();
  }

  async function runLiveCheckAndCreateOffers() {
    if (!state.previewMode && !ephemeralKey) {
      Object.assign(state, { step: 2, discoverState: 'rejected', discoverErrorCode: '', discoverErrorMessage: 'Enter your API key again to create this offer. Malibu does not keep it on this page.' });
      render();
      return;
    }
    const models = Array.from(state.selectedModels).filter((id) => isPriced(id));
    Object.assign(state, { step: 5, liveCheckState: 'running', liveCheckError: '', liveCheckErrorCode: '', notListed: [], notListedError: '' });
    state.liveCheckResults = models.map((m) => ({ model: m, status: 'checking', latency_ms: 0 }));
    render();

    if (state.previewMode) {
      for (let i = 0; i < models.length; i++) {
        await new Promise((r) => setTimeout(r, 380));
        if (destroyed) return;
        state.liveCheckResults[i] = { model: models[i], status: 'live', latency_ms: 240 + i * 60 };
        render();
      }
      state.offers = models.map((m, i) => ({
        id: `off_preview_${i + 1}`, provider_id: state.selectedProviderId, model: m, key_last4: state.keyLast4 || '3f9a',
        status: OFFER_STATUS.ACTIVE, healthy: true, discount_percent: modelDiscount(m),
      }));
      state.earnings.today_cap_usd = Number(state.capDailyUSD || 0);
      state.earnings.today_cap_unlimited = !(Number(state.capDailyUSD) > 0);
      state.payoutLocked = true;
      goLiveSucceeded(models.length);
      return;
    }

    const prov = currentProvider();
    const gen = sessionGen;
    // One request on a v0.4.8 Gateway; one per distinct discount on an older
    // one, which takes no per-model price and refuses the new fields.
    const requests = buildOfferRequests({
      bounds: pricingBounds(),
      defaultDiscount: keyDiscount(),
      modelDiscounts: new Map(models.map((m) => [m, modelDiscount(m)])),
      models,
      acks: { providerTerms: state.ackProviderTerms, persistsState: state.ackPersistsState },
      base: {
        provider_id: state.selectedProviderId,
        api_key: ephemeralKey,
        region: prov.requires_region ? state.region : undefined,
        project: prov.requires_project ? state.project : undefined,
        cap_daily_usd: Number(state.capDailyUSD || 0),
        payout_address: state.payoutAddress,
      },
    });
    if (requests.length === 0) {
      Object.assign(state, { liveCheckState: 'failed', liveCheckErrorCode: 'seller_terms_ack_required', liveCheckError: errorMessage('seller_terms_ack_required') });
      render();
      return;
    }
    try {
      const { stale, created, failure, notListed } = await createOffersInSequence({
        fetchFn: (...args) => fetch(...args), apiBase: API_BASE, headers: authHeaders(), requests,
        // A reply for a session that has since ended never lands on the next one.
        isCurrent: () => gen === sessionGen && !destroyed,
      });
      if (stale) return;
      // On failure the key stays in memory so Try again can resend it; it is
      // cleared on success, on Change key, and when the view unmounts.
      if (created.length === 0) {
        const code = failure?.code || 'provider_probe_failed';
        state.liveCheckState = 'failed';
        state.liveCheckErrorCode = code;
        state.liveCheckError = errorMessage(code, failure?.message, 'Offer verification failed.');
        if (isAuthErrorCode(code)) setAuthError(code, state.liveCheckError);
        if (gen !== sessionGen) { render(); return; }
        if (code === 'payout_address_mismatch' || code === 'payout_wallet_locked') await reloadBoundPayoutAddress();
        if (gen !== sessionGen || destroyed) return;
        if (code === 'seller_payout_wallet_required') state.payoutLocked = false;
        render();
        return;
      }
      state.offers = created;
      state.notListed = notListed;
      state.notListedError = state.notListed.length > 0 && failure ? errorMessage(failure.code, failure.message, '') : '';
      applyBoundPayoutAddress(created[0]?.payout_address || state.payoutAddress);
      state.liveCheckResults = created.map((o) => ({ model: o.model, status: 'live', latency_ms: 0 }));
      goLiveSucceeded(created.length);
    } catch {
      if (gen !== sessionGen || destroyed) return;
      Object.assign(state, { liveCheckState: 'failed', liveCheckErrorCode: 'network_error', liveCheckError: errorMessage('network_error') });
      render();
    }
  }

  // --- First payout-wallet bind: fresh GitHub sign-in + wallet signature ---

  let pendingBindState = '';
  try { pendingBindState = sessionStorage.getItem(SELLER_BIND_STATE_KEY) || ''; } catch { /* noop */ }
  let bindChannel = null;
  let bindAttempt = 0; // a cancelled wallet request never writes back
  let discoveryAttempt = 0; // separate counter for wallet picker discovery
  let signInTimer = null;

  function stopSignInTimer() {
    if (signInTimer) clearTimeout(signInTimer);
    signInTimer = null;
  }

  function setBindError(code, detail = '') {
    state.bindErrorCode = code;
    state.bindErrorDetail = detail;
    state.bindStep = 'idle';
    const action = bindFailureAction(code);
    if (action === 'signin') {
      clearBindTicket();
      state.bindTicket = null;
    }
  }

  function onBindMessage(ev) {
    const msg = ev?.data;
    // Only the sign-in this tab started; anything else is ignored.
    if (!msg || msg.type !== 'seller_bind' || !pendingBindState || msg.state !== pendingBindState) return;
    // A key change or sign-out since the sign-in started cancels it.
    let saved = '';
    try { saved = sessionStorage.getItem(SELLER_BIND_STATE_KEY) || ''; } catch { saved = ''; }
    if (saved !== pendingBindState) { pendingBindState = ''; stopSignInTimer(); state.bindStep = 'idle'; render(); return; }
    pendingBindState = '';
    stopSignInTimer();
    try { sessionStorage.removeItem(SELLER_BIND_STATE_KEY); } catch { /* noop */ }
    if (msg.result === 'ticket') {
      state.bindTicket = saveBindTicket(msg.ticket);
      Object.assign(state, { bindStep: 'idle', bindErrorCode: '', bindErrorDetail: '' });
      trackEvent('seller_bind_signin_confirmed');
    } else {
      setBindError(msg.code || 'seller_bind_ticket_failed');
    }
    render();
  }

  try {
    bindChannel = new BroadcastChannel(SELLER_BIND_CHANNEL);
    bindChannel.onmessage = onBindMessage;
  } catch { /* no BroadcastChannel: the sign-in times out, then same-tab works */ }

  function startFreshSignIn(provider = 'github') {
    const prov = provider === 'google' ? 'google' : 'github';
    state.bindProvider = prov;
    Object.assign(state, { bindErrorCode: '', bindErrorDetail: '' });
    if (state.previewMode) {
      state.bindStep = 'signing_in';
      render();
      const my = ++bindAttempt;
      setTimeout(() => {
        if (destroyed || my !== bindAttempt) return;
        // Preview never writes a ticket to storage.
        state.bindTicket = previewTicket();
        state.bindStep = 'idle';
        render();
      }, 900);
      return;
    }
    const st = newBindState();
    if (!st) return;
    const url = sellerBindStartUrl(OAUTH_ORIGIN, authCallbackUrl(), st, { provider: prov });
    // A pop-up keeps this tab, and the provider key held in memory, as is.
    const w = window.open(url, 'malibu-seller-bind', 'popup,width=560,height=720');
    if (!w) {
      setBindError('popup_blocked');
    } else {
      state.bindStep = 'signing_in';
      stopSignInTimer();
      signInTimer = setTimeout(() => {
        signInTimer = null;
        if (destroyed || state.bindStep !== 'signing_in') return;
        // Keep the state: a sign-in that finishes late is still accepted.
        setBindError('seller_bind_signin_timeout');
        render();
      }, SELLER_BIND_SIGNIN_TIMEOUT_MS);
      trackEvent('seller_bind_signin_started', { provider: prov });
    }
    render();
  }

  function newBindState() {
    const st = crypto.randomUUID();
    if (!isBindState(st)) return '';
    pendingBindState = st;
    try { sessionStorage.setItem(SELLER_BIND_STATE_KEY, st); } catch { /* noop */ }
    return st;
  }

  function previewTicket() {
    return { ticket: `msbt_${'a'.repeat(64)}`, expiresAt: Date.now() + 9.5 * 60 * 1000 };
  }

  // Fallback when no pop-up can open: the sign-in runs in this tab and comes
  // back to Earn. The provider key in memory is lost, so it is added again.
  function startSameTabSignIn(provider = state.bindProvider || 'github') {
    const prov = provider === 'google' ? 'google' : 'github';
    if (state.previewMode) { startFreshSignIn(prov); return; }
    const st = newBindState();
    if (!st) return;
    trackEvent('seller_bind_signin_started', { same_tab: true, provider: prov });
    location.assign(sellerBindStartUrl(OAUTH_ORIGIN, authCallbackUrl(), st, { sameTab: true, provider: prov }));
  }

  // Cancel a sign-in, wallet connection or signature that is still waiting.
  function cancelBindStep() {
    bindAttempt += 1;
    discoveryAttempt += 1;
    stopSignInTimer();
    if (state.bindStep === 'signing_in') {
      pendingBindState = '';
      try { sessionStorage.removeItem(SELLER_BIND_STATE_KEY); } catch { /* noop */ }
    }
    state.pickerLoading = false;
    state.bindStep = 'idle';
    render();
  }

  let selectedEvmProvider = null;
  let detectedEvmWallets = [];
  let signInEvmWallets = [];

  function setSelectedEvmProvider(provider) {
    if (selectedEvmProvider === provider) return;
    try { selectedEvmProvider?.removeListener?.('accountsChanged', onAccountsChanged); } catch { /* noop */ }
    selectedEvmProvider = provider || null;
    try { selectedEvmProvider?.on?.('accountsChanged', onAccountsChanged); } catch { /* noop */ }
  }

  const PREVIEW_EVM_WALLETS = [
    { id: 'phantom-evm', name: 'Phantom EVM', chain: 'evm', badge: 'EVM', installed: true },
    { id: 'metamask', name: 'MetaMask', chain: 'evm', badge: 'EVM', installed: true },
    { id: 'coinbase', name: 'Coinbase Wallet', chain: 'evm', badge: 'EVM', installed: true },
    { id: 'rabby', name: 'Rabby', chain: 'evm', badge: 'EVM', installed: true },
  ];

  async function discoverEvmWallets() {
    if (state.previewMode) {
      return PREVIEW_EVM_WALLETS.map((w) => ({
        ...w,
        provider: { request: async () => [PREVIEW_ADDR] },
      }));
    }
    const res = await discoverWalletProviders();
    return filterEvmWallets(res);
  }

  async function syncStep4Wallets() {
    const gen = sessionGen;
    const evmWallets = await discoverEvmWallets();
    if (destroyed || gen !== sessionGen) return;
    detectedEvmWallets = evmWallets;
    if (!state.payoutLocked && !state.walletAddress && !state.walletPickerDismissedShortcut) {
      const shortcut = evmSignInShortcut(readWalletAuthSession(), evmWallets);
      if (shortcut?.matchedWallet?.provider) {
        state.evmShortcut = { address: shortcut.address, walletId: shortcut.matchedWallet.id, walletName: shortcut.matchedWallet.name };
      } else {
        state.evmShortcut = null;
      }
    }
    if (state.step === 4) render();
  }

  // Before the lock: pick another EVM wallet from the shared picker.
  async function useDifferentWallet() {
    bindAttempt += 1;
    discoveryAttempt += 1;
    setSelectedEvmProvider(null);
    Object.assign(state, {
      bindStep: 'idle', walletAddress: '', walletId: '', walletName: '', walletError: '', bindErrorCode: '', bindErrorDetail: '',
      evmShortcut: null, walletPickerDismissedShortcut: true,
    });
    await connectBaseWallet();
  }

  function currentBindTicket() {
    return state.previewMode ? state.bindTicket : loadBindTicket();
  }

  // The selected EVM wallet switched accounts before the lock: follow it.
  function onAccountsChanged(accounts) {
    if (destroyed || state.payoutLocked || !state.walletAddress) return;
    const next = Array.isArray(accounts) ? accounts[0] : '';
    state.walletAddress = isValidEvmAddress(next) ? next : '';
    if (state.bindStep === 'idle') render();
  }

  async function connectBaseWallet() {
    state.walletError = '';
    state.bindErrorCode = '';
    state.bindErrorDetail = '';
    state.showWalletPicker = true;
    state.pickerLoading = true;
    render();
    const my = ++discoveryAttempt;
    const evmWallets = await discoverEvmWallets();
    if (destroyed || my !== discoveryAttempt) return;
    detectedEvmWallets = evmWallets;
    state.pickerLoading = false;
    if (evmWallets.length === 0) {
      state.showWalletPicker = false;
      state.walletError = 'No browser EVM wallet found. Open this page in a browser with a wallet such as Phantom, MetaMask, Coinbase Wallet, or Rabby to bind your payout address.';
    }
    render();
  }

  async function connectSelectedEvmWallet(walletId) {
    const chosen = detectedEvmWallets.find((w) => w.id === walletId);
    if (!chosen || !chosen.provider) return;
    discoveryAttempt += 1;
    setSelectedEvmProvider(chosen.provider);
    Object.assign(state, {
      showWalletPicker: false, pickerLoading: false, bindStep: 'connecting',
      walletId: chosen.id, walletName: chosen.name, walletError: '', bindErrorCode: '', bindErrorDetail: '', evmShortcut: null,
    });
    render();
    const my = ++bindAttempt;
    if (state.previewMode) {
      await new Promise((r) => setTimeout(r, 250));
      if (destroyed || my !== bindAttempt) return;
      state.walletAddress = PREVIEW_ADDR;
      state.bindStep = 'idle';
      render();
      return;
    }
    try {
      const accounts = await withWalletTimeout(
        chosen.provider.request({ method: 'eth_requestAccounts' }),
        { walletName: chosen.name, timeoutMs: WALLET_REQUEST_TIMEOUT_MS },
      );
      if (destroyed || my !== bindAttempt) return;
      const addr = accounts?.[0];
      if (!isValidEvmAddress(addr)) throw new Error('The wallet did not return a valid 0x address.');
      state.walletAddress = addr;
      trackEvent('payout_wallet_connected');
    } catch (err) {
      if (destroyed || my !== bindAttempt) return;
      if (err?.code === 'wallet_timeout') {
        bindAttempt += 1;
        state.walletError = walletTimeoutMessage(chosen.name);
      } else {
        state.walletError = err?.code === 4001 ? 'Wallet connection was cancelled.' : 'Your wallet did not connect. Unlock it and try again.';
      }
    }
    state.bindStep = 'idle';
    render();
  }

  // Challenge, wallet signature (EIP-191, no gas, no transaction), then the
  // bind with the fresh sign-in ticket. A failed signature keeps the ticket.
  async function signAndBindWallet({ useShortcut = false } = {}) {
    const rec = currentBindTicket();
    state.bindTicket = rec;
    if (!rec) { setBindError('seller_fresh_signin_required'); render(); return; }
    const shortcut = useShortcut ? state.evmShortcut : null;
    const addr = shortcut ? shortcut.address : state.walletAddress;
    const walletName = shortcut ? shortcut.walletName : state.walletName;
    if (!isValidEvmAddress(addr)) return;

    const my = ++bindAttempt;
    const stale = () => destroyed || my !== bindAttempt;
    Object.assign(state, { bindStep: 'signing', bindErrorCode: '', bindErrorDetail: '', walletError: '', walletName });
    render();

    let provider = shortcut ? null : selectedEvmProvider;
    if (!state.previewMode && shortcut) {
      const evmWallets = await discoverEvmWallets();
      if (stale()) return;
      detectedEvmWallets = evmWallets;
      const matched = evmSignInShortcut(readWalletAuthSession(), evmWallets)?.matchedWallet;
      if (matched?.provider) {
        setSelectedEvmProvider(matched.provider);
        state.walletId = matched.id;
        state.walletName = matched.name;
        provider = matched.provider;
      }
    }
    if (stale()) return;
    if (!state.previewMode && (!provider || typeof provider.request !== 'function')) {
      state.bindStep = 'idle';
      state.walletError = `Could not find ${walletName || 'your EVM wallet'}. Choose a wallet below to connect and sign.`;
      state.evmShortcut = null;
      await connectBaseWallet();
      return;
    }

    if (state.previewMode) {
      await new Promise((r) => setTimeout(r, 700));
      if (stale()) return;
      state.bindTicket = null;
      state.bindStep = 'idle';
      state.evmShortcut = null;
      applyBoundPayoutAddress(addr);
      render();
      return;
    }

    try {
      let activeAccount = '';
      try {
        const accounts = await withWalletTimeout(
          provider.request({ method: 'eth_requestAccounts' }),
          { walletName, timeoutMs: WALLET_REQUEST_TIMEOUT_MS },
        );
        if (stale()) return;
        activeAccount = Array.isArray(accounts) ? String(accounts[0] || '') : '';
      } catch (err) {
        if (stale()) return;
        if (err?.code === 'wallet_timeout') {
          bindAttempt += 1;
          state.bindStep = 'idle';
          state.walletError = walletTimeoutMessage(walletName);
          render();
          return;
        }
        state.bindStep = 'idle';
        state.walletError = isWalletUserRejection(err) ? 'Wallet connection was cancelled.' : 'Your wallet did not connect. Unlock it and try again.';
        render();
        return;
      }
      if (!isValidEvmAddress(activeAccount) || activeAccount.toLowerCase() !== addr.toLowerCase()) {
        state.bindStep = 'idle';
        state.walletError = `Switch to ${shortAddr(addr)} in ${walletName || 'your wallet'}, or use a different wallet.`;
        render();
        return;
      }
      const chRes = await fetch(`${API_BASE}/auth/challenge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: addr }),
      });
      if (stale()) return;
      if (!chRes.ok) {
        const fallback = chRes.status === 404 ? 'seller_marketplace_unavailable' : 'seller_auth_unavailable';
        setBindError((await readApiError(chRes, fallback)).code);
        render();
        return;
      }
      const ch = await chRes.json();
      if (stale()) return;
      // Sign only Malibu's sign-in message for this wallet, on Base.
      if (!challengeMatches(ch?.message, addr, ch?.nonce)) {
        setBindError('challenge_mismatch');
        render();
        return;
      }
      let signature = '';
      try {
        signature = await requestEvmPersonalSign({
          provider,
          message: ch.message,
          activeAddress: activeAccount || addr,
          challengeAddress: ch.address,
          chainId: ch.chain_id,
          walletName,
          encodeHex: utf8ToHex,
          timeoutMs: WALLET_REQUEST_TIMEOUT_MS,
        });
      } catch (err) {
        if (stale()) return;
        if (err?.code === 'wallet_timeout') {
          bindAttempt += 1;
          state.bindStep = 'idle';
          state.walletError = walletTimeoutMessage(walletName);
          render();
          return;
        }
        if (isWalletUserRejection(err)) {
          setBindError('wallet_signature_rejected');
        } else {
          const detail = formatWalletSignFailure(walletName, err);
          console.warn('[malibu-earn] personal_sign failed', detail);
          setBindError('wallet_sign_failed', detail);
        }
        render();
        return;
      }
      if (stale()) return;
      state.bindStep = 'binding';
      render();
      const res = await fetch(`${API_BASE}/payout-wallet`, {
        method: 'POST',
        headers: { ...authHeaders(), [SELLER_BIND_HEADER]: rec.ticket },
        body: JSON.stringify({ payout_address: addr, nonce: ch.nonce, signature }),
      });
      if (!res.ok) {
        const err = await readApiError(res, 'seller_auth_unavailable');
        // At bind time a mismatch means another seller already owns the wallet.
        setBindError(err.code === 'payout_address_mismatch' ? 'payout_wallet_in_use' : err.code);
        if (bindFailureAction(err.code) === 'locked') await reloadBoundPayoutAddress();
        if (isAuthErrorCode(err.code)) setAuthError(err.code, err.message);
        render();
        return;
      }
      const data = await res.json();
      clearBindTicket();
      state.bindTicket = null;
      state.bindStep = 'idle';
      state.evmShortcut = null;
      applyBoundPayoutAddress(data.payout_address || addr);
      trackEvent('payout_wallet_bound');
      toast?.('Payout wallet locked to your seller account.');
    } catch {
      setBindError('network_error');
    }
    render();
  }

  async function triggerConvertCredits() {
    const walletOnly = Boolean(sessionWallet());
    if (state.converting || state.withdrawing || sellerAccountStatus(state.earnings).frozen || walletOnly) return;
    Object.assign(state, { converting: true, withdrawStatus: 'Applying matured earnings as Malibu API credits…', withdrawErrorCode: '', payoutsNotOpen: false });
    render();
    try { await sendConvertCredits(); } finally { state.converting = false; if (!destroyed) render(); }
  }

  async function sendConvertCredits() {
    if (state.previewMode) {
      await new Promise((r) => setTimeout(r, 350));
      if (destroyed) return;
      const amt = Number(state.payouts.available_usdc || 0);
      if (amt < MIN_CONVERT_CREDITS_USD) {
        Object.assign(state, { withdrawErrorCode: 'seller_credit_convert_minimum_not_met', withdrawStatus: errorMessage('seller_credit_convert_minimum_not_met') });
        render();
        return;
      }
      state.payouts.converted_usdc = Number((Number(state.payouts.converted_usdc || 0) + amt).toFixed(4));
      state.payouts.available_usdc = 0;
      state.earnings.available_usdc = 0;
      state.earnings.converted_usdc = state.payouts.converted_usdc;
      state.withdrawStatus = `Applied ${formatUSD(amt, 4)} as non-withdrawable Malibu API credits.`;
      trackEvent('payout_converted_credits');
      render();
      celebrate();
      return;
    }
    const gen = sessionGen;
    const idem = `conv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    try {
      const res = await fetch(`${API_BASE}/payouts/convert-credits`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ idempotency_key: idem }),
      });
      if (!res.ok) {
        const err = await readApiError(res, 'convert_failed');
        if (gen !== sessionGen || destroyed) return;
        if (res.status === 404 || res.status === 503 || isNotOpenYet(0, err.code)) {
          Object.assign(state, { payoutsNotOpen: true, withdrawStatus: '' });
        } else {
          if (err.code === 'seller_frozen') state.earnings = { ...state.earnings, frozen: true, frozen_code: 'seller_frozen' };
          Object.assign(state, { withdrawErrorCode: err.code, withdrawStatus: err.message });
        }
        return;
      }
      const conv = await res.json();
      if (gen !== sessionGen || destroyed) return;
      state.withdrawStatus = `Applied ${formatUSD(conv.amount_usdc, 4)} as non-withdrawable Malibu API credits.`;
      trackEvent('payout_converted_credits');
      await refreshLiveDashboard();
      if (gen === sessionGen && !destroyed) celebrate();
    } catch {
      if (gen === sessionGen && !destroyed) Object.assign(state, { withdrawErrorCode: 'network_error', withdrawStatus: errorMessage('network_error') });
    }
  }

  async function triggerWithdraw() {
    if (state.withdrawing || sellerAccountStatus(state.earnings).frozen) return;
    Object.assign(state, { withdrawing: true, withdrawStatus: 'Sending your USDC withdrawal…', withdrawErrorCode: '', payoutsNotOpen: false });
    render();
    try { await sendWithdraw(); } finally { state.withdrawing = false; if (!destroyed) render(); }
  }

  async function sendWithdraw() {
    if (state.previewMode) {
      await new Promise((r) => setTimeout(r, 400));
      if (destroyed) return;
      const amt = state.payouts.available_usdc;
      const txHash = `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`;
      state.payouts.paid_usdc = Number((state.payouts.paid_usdc + amt).toFixed(4));
      state.payouts.available_usdc = 0;
      state.earnings.available_usdc = 0;
      state.earnings.paid_usdc = state.payouts.paid_usdc;
      state.payouts.history.unshift({ amount_usdc: amt, status: 'paid', tx_hash: txHash });
      state.withdrawStatus = `Sent ${formatUSD(amt, 4)} USDC on Base.`;
      trackEvent('payout_withdrawn');
      render();
      celebrate();
      return;
    }
    const gen = sessionGen;
    try {
      const res = await fetch(`${API_BASE}/payouts/withdraw`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ mode: 'sponsored', payout_address: state.payoutAddress }),
      });
      if (!res.ok) {
        const err = await readApiError(res, 'withdraw_failed');
        if (gen !== sessionGen || destroyed) return;
        if (res.status === 503 || isNotOpenYet(0, err.code)) {
          Object.assign(state, { payoutsNotOpen: true, withdrawStatus: '' });
        } else if (err.code === 'seller_frozen') {
          // 423: show the frozen banner; the reason is never sent to sellers.
          state.earnings = { ...state.earnings, frozen: true };
          state.withdrawStatus = '';
        } else {
          state.withdrawErrorCode = err.code;
          state.withdrawStatus = errorMessage(err.code, err.data?.error?.message, 'Withdrawal failed.');
          if (isAuthErrorCode(err.code)) setAuthError(err.code, state.withdrawStatus);
        }
        render();
        return;
      }
      let data = {};
      try { data = await res.json(); } catch { /* empty body */ }
      if (gen !== sessionGen || destroyed) return;
      state.withdrawStatus = data.tx_hash
        ? `Payout sent on Base (${shortAddr(data.tx_hash)}).`
        : 'Payout queued. It appears under Recent payouts with a Basescan link once it is sent.';
      trackEvent('payout_withdrawn');
      if (!destroyed) celebrate();
      await refreshLiveDashboard();
    } catch {
      Object.assign(state, { withdrawErrorCode: 'network_error', withdrawStatus: errorMessage('network_error') });
      render();
    }
  }

  // --- Seller sign-in: wallet signature (SIWE) or GitHub ---

  let signInAttempt = 0; // a cancelled wallet request never writes back
  let signInReturnFocus = '';

  function openSellerSignIn(from) {
    signInReturnFocus = from || 'signin';
    Object.assign(state, { showSignIn: true, signInStep: 'idle', signInError: '', signInErrorMessage: '', showSignInWalletPicker: false });
    trackEvent('earn_signin_open');
    render();
  }

  function closeSellerSignIn() {
    signInAttempt += 1;
    Object.assign(state, { showSignIn: false, signInStep: 'idle', signInError: '', signInErrorMessage: '', showSignInWalletPicker: false });
    render();
    root.querySelector(`[data-action="${signInReturnFocus}"]`)?.focus();
  }

  function failSignIn(code, customMessage = '') {
    Object.assign(state, { signInStep: 'idle', signInError: code, signInErrorMessage: customMessage });
    trackEvent('earn_signin_failed', { reason: code });
    render();
  }

  // Wallet, Malibu's challenge, a personal_sign (no gas, no transaction),
  // then POST /v1/seller/auth/keys mints an ml_seller_ key and locks this
  // wallet as the payout wallet, so step 4 is already done.
  async function walletSignIn(chosenWalletId = '') {
    if (state.signInStep !== 'idle') return;
    const my = ++signInAttempt;
    const stale = () => destroyed || my !== signInAttempt || !state.showSignIn;
    Object.assign(state, { signInStep: 'connecting', signInError: '', signInErrorMessage: '' });
    render();

    if (state.previewMode) {
      for (const next of ['signing', 'minting']) {
        await new Promise((r) => setTimeout(r, 550));
        if (stale()) return;
        state.signInStep = next;
        render();
      }
      await new Promise((r) => setTimeout(r, 450));
      if (stale()) return;
      state.previewWallet = PREVIEW_ADDR; // never written to storage
      finishSignIn(PREVIEW_ADDR, true);
      return;
    }

    const evmWallets = await discoverEvmWallets();
    if (stale()) return;
    signInEvmWallets = evmWallets;
    if (evmWallets.length === 0) { failSignIn('wallet_not_found'); return; }
    if (!chosenWalletId && evmWallets.length > 1) {
      Object.assign(state, { signInStep: 'idle', showSignInWalletPicker: true });
      render();
      return;
    }
    const chosen = chosenWalletId ? evmWallets.find((w) => w.id === chosenWalletId) : evmWallets[0];
    if (!chosen || !chosen.provider) {
      state.showSignInWalletPicker = false;
      failSignIn('wallet_not_found');
      return;
    }
    state.showSignInWalletPicker = false;
    let addr = '';
    try {
      const accounts = await withWalletTimeout(
        chosen.provider.request({ method: 'eth_requestAccounts' }),
        { walletName: chosen.name, timeoutMs: WALLET_REQUEST_TIMEOUT_MS },
      );
      addr = accounts?.[0];
    } catch (err) {
      if (!stale()) {
        if (err?.code === 'wallet_timeout') {
          signInAttempt += 1;
          failSignIn('wallet_timeout', walletTimeoutMessage(chosen.name));
        } else {
          failSignIn(err?.code === 4001 ? 'wallet_connect_rejected' : 'wallet_connect_failed');
        }
      }
      return;
    }
    if (stale()) return;
    if (!isValidEvmAddress(addr)) { failSignIn('invalid_wallet_address'); return; }
    state.signInStep = 'signing';
    render();
    try {
      const chRes = await fetch(`${API_BASE}/auth/challenge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: addr }),
      });
      if (stale()) return;
      if (!chRes.ok) {
        const fallback = chRes.status === 404 ? 'seller_marketplace_unavailable' : 'seller_auth_unavailable';
        const { code } = await readApiError(chRes, fallback);
        if (!stale()) failSignIn(code);
        return;
      }
      const ch = await chRes.json();
      if (stale()) return;
      // Sign only Malibu's sign-in message for this wallet, on Base.
      if (!challengeMatches(ch?.message, addr, ch?.nonce)) { failSignIn('challenge_mismatch'); return; }
      let signature = '';
      try {
        signature = await requestEvmPersonalSign({
          provider: chosen.provider,
          message: ch.message,
          activeAddress: addr,
          challengeAddress: ch.address,
          chainId: ch.chain_id,
          walletName: chosen.name,
          encodeHex: utf8ToHex,
          timeoutMs: WALLET_REQUEST_TIMEOUT_MS,
        });
      } catch (err) {
        if (!stale()) {
          if (err?.code === 'wallet_timeout') {
            signInAttempt += 1;
            failSignIn('wallet_timeout', walletTimeoutMessage(chosen.name));
          } else if (isWalletUserRejection(err)) {
            failSignIn('wallet_signature_rejected');
          } else {
            const detail = formatWalletSignFailure(chosen.name, err);
            console.warn('[malibu-earn] personal_sign failed', detail);
            failSignIn('wallet_sign_failed', detail);
          }
        }
        return;
      }
      if (stale()) return;
      state.signInStep = 'minting';
      render();
      const res = await fetch(`${API_BASE}/auth/keys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: addr, nonce: ch.nonce, signature, label: 'Malibu Console' }),
      });
      if (stale()) return;
      if (!res.ok) {
        const { code } = await readApiError(res, 'seller_auth_unavailable');
        if (!stale()) failSignIn(code);
        return;
      }
      const minted = await res.json();
      if (stale()) return;
      // The key must belong to the wallet that just signed.
      if (String(minted?.wallet_address || '').toLowerCase() !== addr.toLowerCase()) { failSignIn('seller_auth_unavailable'); return; }
      const rec = saveSellerSession(minted);
      if (!rec) { failSignIn('seller_session_storage_blocked'); return; }
      sellerSession = rec;
      finishSignIn(rec.wallet, rec.payoutBound, chosen.name, Boolean(minted?.is_new_account));
      await loadExistingOffers();
      if (!destroyed) render();
    } catch {
      if (!stale()) failSignIn('network_error');
    }
  }

  // The payout wallet, offers and balances of whoever was signed in before.
  function resetIdentity() {
    sessionGen += 1;
    clearTimeout(autoJumpTimeout);
    ephemeralKey = '';
    setSelectedEvmProvider(null);
    Object.assign(state, {
      payoutAddress: '', payoutLocked: false, walletAddress: '', walletId: '', walletName: '',
      showWalletPicker: false, pickerLoading: false, evmShortcut: null, walletPickerDismissedShortcut: false,
      sellerCheck: 'pending', offers: [], paidCount: null, healthLog: [],
      earnings: { available_usdc: 0, paid_usdc: 0, total_earned_usdc: null, recent_requests: 0, today_earned_usd: 0, today_cap_usd: 25, today_cap_unlimited: false, feed: [] },
      payouts: { available_usdc: 0, in_flight_usdc: 0, paid_usdc: 0, history: [] },
      discoverState: 'idle', discoveredModels: [], selectedModels: new Set(), liveCheckState: 'idle',
      withdrawStatus: '', withdrawErrorCode: '',
    });
  }

  function finishSignIn(wallet, payoutBound, walletName = '', isNewAccount = false) {
    resetIdentity();
    Object.assign(state, { showSignIn: false, signInStep: 'idle', signInError: '', signInErrorMessage: '', signedIn: true, walletName });
    setAuthError('', '');
    startTimer();
    markStepDone(1);
    state.step = 2;
    if (payoutBound) applyBoundPayoutAddress(wallet);
    trackEvent('earn_signin_wallet');
    trackAuthComplete({ method: 'wallet', isNewAccount: Boolean(isNewAccount) });
    toast?.(payoutBound ? 'Signed in. Payouts go to this wallet.' : 'Signed in with your wallet.');
    render();
    root.querySelector('.earn-card')?.focus();
  }

  function startTimer() {
    startedAt = Date.now();
    try { sessionStorage.setItem(TIMER_KEY, String(startedAt)); } catch { /* noop */ }
  }

  // Ends the wallet seller session in this tab and returns to step 1.
  function endSellerSession() {
    clearSellerSession();
    sellerSession = null;
    try { sessionStorage.removeItem(TIMER_KEY); } catch { /* noop */ }
    startedAt = null;
    resetIdentity();
    Object.assign(state, { signedIn: false, step: 1, completedSteps: {}, previewWallet: '' });
    if (authMode() === 'key') {
      // Still signed in to the console with GitHub: continue as that seller.
      Object.assign(state, { signedIn: true, step: 2, completedSteps: { 1: '0:00' } });
      startTimer();
      loadExistingOffers().then(() => { if (!destroyed) render(); });
    }
  }

  // The wallet that is signed in on this tab, if the session is a wallet one.
  function sessionWallet() {
    return sellerSession?.wallet || state.previewWallet || '';
  }

  // --- Rendering ---

  function soundButton() {
    const on = soundEnabled();
    return `<button type="button" class="earn-btn-ghost earn-sound" data-action="toggle-sound" aria-pressed="${on}" title="A short chime when you go live and when a payout lands">Celebration sound ${on ? 'on' : 'off'}</button>`;
  }

  // The rail (desktop) and the mobile header each have a place for the sound
  // toggle. Only the visible one holds a button, so the page never has two.
  function soundSlot(slot) {
    const show = (slot === 'mobile') === isMobileLayout();
    return `<span class="earn-sound-slot" data-sound-slot="${slot}">${show ? soundButton() : ''}</span>`;
  }

  function syncSoundSlots({ focus = false } = {}) {
    const mobile = isMobileLayout();
    root.querySelectorAll('[data-sound-slot]').forEach((el) => {
      const show = (el.dataset.soundSlot === 'mobile') === mobile;
      el.innerHTML = show ? soundButton() : '';
      if (show && focus) el.querySelector('button')?.focus();
    });
  }

  // Why a step cannot be opened yet.
  function lockReason() {
    return state.signedIn ? `Finish step ${state.step} to unlock the next one.` : 'Sign in to unlock the next steps.';
  }

  function renderStepItem(label, i) {
    const id = i + 1;
    const done = Boolean(state.completedSteps[id]) && id < state.step;
    const current = id === state.step;
    const dot = `<span class="earn-step-dot" aria-hidden="true">${done ? '✓' : id}</span><span>${esc(label)}</span>`;
    const ts = done ? `<span class="earn-step-ts earn-mono">${esc(state.completedSteps[id])}</span>` : '';
    if (done && state.step < 6) {
      return `<li><button type="button" class="earn-step-btn is-done" data-jump-step="${id}">${dot}${ts}</button></li>`;
    }
    if (done || current) {
      return `<li><span class="earn-step-btn ${current ? 'is-current' : 'is-done'}" ${current ? 'aria-current="step"' : ''}>${dot}${ts}</span></li>`;
    }
    return `<li><span class="earn-step-btn is-locked" aria-disabled="true" aria-describedby="earn-steps-hint" title="${esc(lockReason())}">
      <span class="earn-step-dot" aria-hidden="true">${id}</span><span>${esc(label)}</span>
      <span class="earn-step-lock">${LOCK_ICON}<span class="earn-sr">Locked</span></span></span></li>`;
  }

  // The timer starts at sign-in; before that the rail shows the steps only.
  function timerRunning() {
    return state.signedIn && Boolean(startedAt);
  }

  function renderRail() {
    const sec = elapsedSeconds();
    const pct = Math.min(100, (sec / 300) * 100);
    const finished = state.step === 7 && state.liveInText;
    const timerText = finished ? state.liveInText : formatTimer(sec);
    const anyLocked = state.step < 7;
    return `
      <aside class="earn-rail" aria-label="Onboarding progress">
        <div class="earn-rail-brand">
          <span><img class="brand-mark-dark" src="/logo-mark-white.png" width="29" height="14" alt="" aria-hidden="true" /><img class="brand-mark-light" src="/logo-mark.png" width="22" height="22" alt="" aria-hidden="true" /><span class="brand-wordmark">Malibu<span class="brand-period brand-period--square" aria-hidden="true"></span></span></span>
        </div>
        ${timerRunning() ? `
          <div class="earn-timer-val earn-mono" data-earn-timer aria-live="off">${esc(timerText)}</div>
          <p class="earn-timer-caption">${finished ? 'Your time to go live' : 'Time since you signed in'}</p>
          <div class="earn-timer-bar" aria-hidden="true"><span data-earn-timer-bar style="width:${pct.toFixed(1)}%"></span></div>` : ''}
        <ol class="earn-steps">${STEPS.map(renderStepItem).join('')}</ol>
        ${anyLocked ? `<p class="earn-steps-hint" id="earn-steps-hint">${LOCK_ICON}<span>${esc(lockReason())}</span></p>` : ''}
        <div class="earn-rail-foot">${soundSlot('rail')}</div>
      </aside>
      <div class="earn-mobile-head">
        ${timerRunning() ? `<span class="earn-mono earn-money" style="font-size:20px;font-weight:600;" data-earn-timer-mobile aria-live="off">${esc(timerText)}</span>` : ''}
        <span style="font-size:14px;color:var(--e-w82);">Step ${state.step} of 7${state.signedIn ? '' : ' · Sign in to start'}</span>
        ${soundSlot('mobile')}
      </div>`;
  }

  // Signed in with a wallet: which one, and a way to end the session.
  function renderSessionRow() {
    const wallet = sessionWallet();
    if (!wallet || state.step === 1) return '';
    return `
      <div class="earn-session">
        <span>Signed in with wallet <span class="earn-mono">${esc(shortAddr(wallet))}</span></span>
        <button type="button" class="earn-btn-ghost earn-session-out" data-action="seller-signout">Sign out</button>
      </div>`;
  }

  // Auth errors get a sign-in button.
  function renderErrorBox(code, message, { title = '' } = {}) {
    if (!code && !message) return '';
    return `
      <div class="earn-error-box" role="alert">
        ${title ? `<strong>${esc(title)}</strong>` : ''}
        <div>${esc(message || errorMessage(code))}</div>
        ${code ? `<div class="earn-mono" style="margin-top:6px;font-size:12px;opacity:.8;">${esc(code)}</div>` : ''}
        ${isAuthErrorCode(code) ? '<div style="margin-top:12px;"><button type="button" class="earn-btn" data-action="signin-again">Sign in</button></div>' : ''}
      </div>`;
  }

  function renderNotice(title, body) {
    return `<div class="earn-notice" role="status"><strong>${esc(title)}</strong>${esc(body)}</div>`;
  }

  function marketNotice() {
    return renderNotice('Key listings are not open yet', 'When they open, this page lets you add a key, set your price and go live. Nothing is wrong with your account, and nothing has been charged.');
  }

  function inviteOnlyNotice() {
    return renderNotice(
      'Listing is invite-only for now',
      'Invited partners can add keys below. If your account is not on the partner list yet, key checks will be refused; existing offers can still be paused and earnings withdrawn.',
    );
  }

  // Every step before the Live screen, while listings are closed.
  function renderClosed() {
    const home = '<a class="earn-btn-ghost" href="/console/" style="text-decoration:none;">Back to Console</a>';
    const intro = '<h1 class="earn-h1">Earn is closed</h1><p class="earn-body">We are not accepting new API keys.</p>';
    if (!state.signedIn) {
      return `${intro}
        <p class="earn-body">Already selling on Malibu? Sign in to pause or remove your offers and withdraw your earnings.</p>
        ${renderErrorBox(state.authErrorCode, state.authErrorMessage)}
        <div class="earn-actions"><button type="button" class="earn-btn" data-action="signin">Seller sign in</button>${home}</div>`;
    }
    if (state.sellerCheck === 'pending') {
      return `${intro}<p class="earn-help" role="status">Checking this account for offers and earnings…</p><div class="earn-actions">${home}</div>`;
    }
    if (state.sellerCheck === 'failed') {
      return `${intro}
        ${renderErrorBox(state.authErrorCode, state.authErrorMessage) || renderNotice('We could not check your seller account', 'Reload the page to try again. Your offers and earnings are not affected.')}
        <div class="earn-actions">${home}</div>`;
    }
    return `${intro}
      <p class="earn-body">This account has no offers or earnings. If you sold with another account or wallet, sign out and sign in with that one.</p>
      <div class="earn-actions">${home}</div>`;
  }

  // Before sign-in: marketing-style summary without provider names or percentages.
  function renderStep1() {
    return `
      <h1 class="earn-h1">Turn unused API credits and quotas into USDC.</h1>
      <p class="earn-body">Connect a key from a supported provider, set your price and daily cap, and get paid in USDC on Base for every buyer request your key serves.</p>
      ${state.marketNotOpen ? marketNotice() : (!state.selfServe ? inviteOnlyNotice() : '')}
      ${state.marketNotOpen ? '' : `
        <ul class="earn-points">
          <li><strong>Bring your key.</strong> Works with keys from leading AI labs and gateways. We check yours when you add it.</li>
          <li><strong>You set the price.</strong> Pick your discount. The bigger the discount, the sooner your key gets traffic.</li>
          <li><strong>Get paid in USDC.</strong> Withdraw from $1.</li>
        </ul>`}
      <p class="earn-resale-foot">Only list keys your provider's terms allow you to resell. <a href="${SELLER_TERMS_URL}">Seller terms</a></p>
      ${renderErrorBox(state.authErrorCode, state.authErrorMessage)}
      ${state.signedIn
        ? '<div class="earn-actions"><button type="button" class="earn-btn" data-action="to-step-2">Start earning</button></div>'
        : `<div class="earn-actions"><button type="button" class="earn-btn" data-action="signin">Start earning</button></div>
      <p class="earn-help">Use the Base wallet that receives your payouts, Google, or GitHub.</p>`}`;
  }

  const VERIFIED_BADGE = '<span class="earn-badge-verified" aria-label="Verified provider"><span aria-hidden="true">✓</span>Verified</span>';

  function renderProviderOptionsHTML() {
    const { direct, aggregators, flat } = filterProviders(state.providers, state.providerQuery);
    if (state.providerActiveIdx >= flat.length) state.providerActiveIdx = flat.length ? 0 : -1;
    if (flat.length === 0) {
      const q = state.providerQuery.trim();
      const msg = q ? `No providers match "${esc(q)}".` : 'No providers available.';
      return `<li class="earn-combo-empty" role="status">${msg}</li>`;
    }
    let idx = 0;
    const renderGroup = (label, items) => {
      if (!items.length) return '';
      const rows = items.map((p) => {
        const i = idx++;
        const selected = p.id === state.selectedProviderId;
        const active = i === state.providerActiveIdx;
        return `<li role="presentation"><button type="button" role="option" tabindex="-1" id="earn-prov-opt-${i}" class="earn-combo-opt${active ? ' is-active' : ''}" data-provider-option="${esc(p.id)}" data-opt-idx="${i}" aria-selected="${selected}"><span class="earn-combo-opt-label"><span class="earn-combo-check" aria-hidden="true">${selected ? '✓' : ''}</span><span>${esc(p.name)}</span></span>${p.verified ? VERIFIED_BADGE : ''}</button></li>`;
      }).join('');
      return `<li class="earn-combo-group" role="presentation">${label}</li>${rows}`;
    };
    return renderGroup('Direct labs', direct) + renderGroup('Surplus quota &amp; cloud credits', aggregators);
  }

  function renderStep2() {
    if (!state.previewMode && state.providersLoaded && (state.marketNotOpen || state.providers.length === 0)) {
      return `<h2 class="earn-h2">Add your key</h2>${state.marketNotOpen ? marketNotice() : ''}${renderErrorBox(state.authErrorCode, state.authErrorMessage)}`;
    }
    if (!state.providersLoaded && state.providers.length === 0) {
      return '<h2 class="earn-h2">Add your key</h2><p class="earn-body" aria-live="polite">Loading supported providers…</p>';
    }
    const prov = currentProvider();
    const locked = state.discoverState === 'checking';
    const atOfferLimit = state.offers.length >= MAX_ACTIVE_OFFERS;
    const dis = locked ? 'disabled' : '';

    if (state.discoverState === 'accepted') {
      return `
        <h2 class="earn-h2">Key verified</h2>
        <p class="earn-body">Your key passed a 1-request live check and has been cleared from this page.</p>
        <div class="earn-row" style="margin-bottom:22px;">
          <span class="earn-chip earn-mono">••••${esc(state.keyLast4)} · ${esc(prov.name)}</span>
          <button type="button" class="earn-btn-ghost" data-action="change-key">Change key</button>
        </div>
        <div class="earn-sub"><strong>Models this key can serve</strong>
          <ul class="earn-list earn-mono">
            ${state.discoveredModels.map((m) => `<li><span><span style="color:var(--e-sea);">✓</span> ${esc(m.model_id)}</span>
              <span style="color:var(--e-w72);">${m.check?.latency_ms ? `${esc(m.check.latency_ms)} ms` : 'ready'}</span></li>`).join('')}
          </ul>
        </div>
        <div class="earn-actions"><button type="button" class="earn-btn" data-action="to-step-3">Set your price</button></div>`;
    }

    const count = routableProviders(state.providers).length;
    const blocked = locked || atOfferLimit || !acksGiven();
    const menuOpen = state.providerMenuOpen && !locked && !atOfferLimit;
    return `
      <h2 class="earn-h2">Add your key</h2>
      <p class="earn-body">Pick a lab or a surplus-quota source. Malibu sends one small check request per model, then stores your key encrypted (AES-256-GCM).</p>
      ${!state.selfServe ? inviteOnlyNotice() : ''}
      ${renderErrorBox(state.authErrorCode, state.authErrorMessage)}
      ${atOfferLimit ? renderErrorBox('', `You have ${MAX_ACTIVE_OFFERS} offers, the most one account can list. Remove one before adding another.`) : ''}
      <form data-form="discover" novalidate>
        <div class="earn-field">
          <label class="earn-label" id="earn-provider-label" for="earn-provider">Provider</label>
          <div class="earn-combo" data-provider-combo>
            <button type="button" id="earn-provider" class="earn-combo-btn" aria-labelledby="earn-provider-label" aria-haspopup="listbox" aria-expanded="${menuOpen}" aria-controls="earn-provider-listbox" data-action="toggle-provider-menu" ${dis}>
              <span class="earn-combo-val">
                <span class="earn-combo-name">${esc(prov.name || 'Choose a provider')}</span>
                ${prov.verified ? VERIFIED_BADGE : ''}
              </span>
              <span class="earn-combo-chev" aria-hidden="true"></span>
            </button>
            <div class="earn-combo-panel" data-provider-panel ${menuOpen ? '' : 'hidden'}>
              <div class="earn-combo-search-wrap">
                <input type="search" class="earn-combo-search" role="combobox" aria-autocomplete="list" aria-expanded="${menuOpen}" aria-controls="earn-provider-listbox" data-input="provider-search" value="${esc(state.providerQuery)}" placeholder="${count > 1 ? `Search ${count} providers…` : 'Search providers…'}" aria-label="Search providers" autocomplete="off" spellcheck="false" />
              </div>
              <ul id="earn-provider-listbox" class="earn-combo-list" role="listbox" aria-labelledby="earn-provider-label" data-provider-list>
                ${renderProviderOptionsHTML()}
              </ul>
            </div>
          </div>
        </div>
        ${prov.requires_region ? `
          <div class="earn-field">
            <label class="earn-label" for="earn-region">Region</label>
            <select id="earn-region" class="earn-select earn-mono" data-input="region" ${dis}>
              ${(prov.allowed_regions || ['us-east-1']).map((r) => `<option value="${esc(r)}" ${r === state.region ? 'selected' : ''}>${esc(r)}</option>`).join('')}
            </select>
          </div>` : ''}
        ${prov.requires_project ? `
          <div class="earn-field">
            <label class="earn-label" for="earn-project">GCP project ID</label>
            <input id="earn-project" type="text" class="earn-input earn-mono" data-input="project" value="${esc(state.project)}" autocomplete="off" spellcheck="false" ${dis} />
          </div>` : ''}
        <div class="earn-field">
          <label class="earn-label" for="earn-api-key">API key</label>
          <div class="earn-row">
            <input id="earn-api-key" type="${state.showKey ? 'text' : 'password'}" class="earn-input earn-mono" autocomplete="off" spellcheck="false" ${dis} />
            <button type="button" class="earn-btn-ghost" data-action="toggle-key-vis" aria-controls="earn-api-key" ${dis}>${state.showKey ? 'Hide' : 'Show'}</button>
          </div>
          <p class="earn-help">Use a dedicated key with a spend cap set at your provider.</p>
        </div>
        <fieldset class="earn-acks">
          <legend>Before you list this key</legend>
          <label class="earn-checkbox">
            <input type="checkbox" data-input="ack-provider-terms" ${state.ackProviderTerms ? 'checked' : ''} ${dis} />
            <span>My agreement with this provider lets me resell or share access to this key, and I authorize Malibu to route buyer requests through it within my limits. I alone am responsible for following the provider's terms. Malibu does not check provider terms and is not responsible if the provider restricts, suspends or closes my account.</span>
          </label>
          <label class="earn-checkbox">
            <input type="checkbox" data-input="ack-persists-state" ${state.ackPersistsState ? 'checked' : ''} ${dis} />
            <span>I accept that the provider may keep records of buyers' requests made with this key, on my account.</span>
          </label>
          <p class="earn-help"><a href="${SELLER_TERMS_URL}" style="color:var(--e-w);">Seller terms</a></p>
        </fieldset>
        ${locked ? `
          <div class="earn-sub" aria-live="polite"><strong>Running a 1-request check per model…</strong>
            <div class="earn-mono" style="font-size:13px;color:var(--e-w72);">${(prov.supported_models || []).map((m) => `<div>Checking ${esc(m.model_id)}…</div>`).join('')}</div>
          </div>` : ''}
        ${state.discoverState === 'rejected' ? renderErrorBox(state.discoverErrorCode, state.discoverErrorMessage) : ''}
        <div class="earn-actions">
          <button type="submit" class="earn-btn" data-btn="discover" aria-disabled="${blocked}">Check key</button>
          ${!acksGiven() ? '<span class="earn-reason" data-reason="acks">Tick both boxes to continue.</span>' : ''}
        </div>
      </form>`;
  }

  function rateCells(modelId) {
    if (state.rateCardState === 'loading') return { buyer: '…', seller: '…' };
    if (state.rateCardState === 'failed') return { buyer: 'Not loaded', seller: 'Not loaded' };
    const rate = rateFor(modelId);
    const mine = modelRates(modelId);
    if (!rate || !mine) return { buyer: 'Not priced', seller: 'Not priced' };
    return {
      buyer: `${formatRate(rate.buyerInPerM)} / ${formatRate(rate.buyerOutPerM)}`,
      seller: `${formatRate(mine.inPerM)} / ${formatRate(mine.outPerM)}`,
    };
  }

  function renderStep3() {
    const models = state.discoveredModels.length > 0 ? state.discoveredModels : (currentProvider().supported_models || []);
    const outPrice = (id) => rateFor(id)?.buyerOutPerM ?? 0;
    const sorted = [...models].sort((a, b) => outPrice(b.model_id) - outPrice(a.model_id));
    const noneSelected = state.selectedModels.size === 0;
    const b = pricingBounds();
    const def = keyDiscount();
    const updated = formatDate(state.rateCard.updated);
    const hasAnyMarket = sorted.some((m) => marketBestDiscount(state.marketSummary, m.model_id, b).bestDiscount !== null);
    if (!hasAnyMarket) state.matchBest = false;

    return `
      <h2 class="earn-h2">Set your price</h2>
      <p class="earn-body">Buyers pay Malibu's list price. You choose a discount off it and are paid the rest, in USDC.</p>
      <div class="earn-field">
        <label class="earn-label" for="earn-discount">Discount off list price</label>
        <div class="earn-discount-row">
          <span class="earn-pct"><input id="earn-discount" type="number" inputmode="numeric" min="${b.min}" max="${b.max}" step="1" class="earn-input earn-mono" data-input="discount" value="${def}" aria-describedby="earn-discount-hint earn-discount-help" /><span aria-hidden="true">%</span></span>
          <p class="earn-discount-hint" id="earn-discount-hint">A bigger discount puts your key first in line, as long as it's healthy and under its daily cap.</p>
        </div>
        <p class="earn-help" id="earn-discount-help">A whole number from ${b.min}% to ${b.max}%, used for every model unless you change it in the table. A ${b.min}% discount pays you ${100 - b.min}% of list.</p>
        ${hasAnyMarket ? `
        <label class="earn-checkbox earn-match-toggle">
          <input type="checkbox" data-input="match-best" ${state.matchBest ? 'checked' : ''} />
          <span>
            <strong>Match cheapest offer</strong>
            <span class="earn-help" style="display:block;margin:2px 0 0;">Set each model with active offers to match the deepest active discount on the book (within ${b.min}% to ${b.max}%).</span>
          </span>
        </label>` : ''}
      </div>
      <div class="earn-table-wrap">
        <table class="earn-table earn-price-table">
          <thead><tr><th scope="col">Model</th><th scope="col" class="num">Discount</th><th scope="col" class="num">Buyer pays<br>in / out per 1M</th><th scope="col" class="num">You are paid, USDC<br>in / out per 1M</th></tr></thead>
          <tbody>
            ${sorted.map((m) => {
              const cells = rateCells(m.model_id);
              const unpriced = !isPriced(m.model_id);
              const mkt = marketBestDiscount(state.marketSummary, m.model_id, b);
              const reasonId = `earn-unpriced-${String(m.model_id).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
              return `<tr>
                <td><label style="display:flex;align-items:center;gap:10px;cursor:${unpriced ? 'not-allowed' : 'pointer'};">
                  <input type="checkbox" data-toggle-model="${esc(m.model_id)}" ${state.selectedModels.has(m.model_id) ? 'checked' : ''} ${unpriced ? `disabled${state.rateCardState === 'ready' ? ` aria-describedby="${reasonId}"` : ''}` : ''} />
                  <span class="earn-mono" style="font-size:13px;">${esc(m.model_id)}</span></label>
                  ${mkt.bestDiscount !== null ? `<div class="earn-market-hint">Cheapest active: <strong>${esc(mkt.bestDiscount)}% off</strong></div>` : ''}
                  ${unpriced && state.rateCardState === 'ready' ? `<div class="earn-help" id="${reasonId}" style="margin:4px 0 0 28px;">No rate card price, so this model cannot be sold yet.</div>` : ''}</td>
                <td class="num earn-pct-cell"><span class="earn-pct earn-pct-sm"><input type="number" inputmode="numeric" min="${b.min}" max="${b.max}" step="1" class="earn-input earn-mono" data-model-discount="${esc(m.model_id)}" value="${modelDiscount(m.model_id)}" aria-label="Discount for ${esc(m.model_id)}, percent" ${unpriced ? 'disabled' : ''} /><span aria-hidden="true">%</span></span></td>
                <td class="earn-mono num" data-label="Buyer pays, per 1M in / out">${esc(cells.buyer)}</td>
                <td class="earn-mono num earn-cash" data-label="You are paid, per 1M in / out" data-seller-cell="${esc(m.model_id)}">${esc(cells.seller)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      <p class="earn-help">
        ${state.rateCardState === 'failed'
          ? 'The live rate card did not load, so rates are not shown. <button type="button" class="earn-btn-ghost" data-action="retry-rate-card" style="min-height:32px;padding:0 12px;font-size:13px;">Try again</button>'
          : `Rate card <span class="earn-mono">${esc(state.rateCard.version || 'live')}</span>${updated ? `, updated ${esc(updated)}` : ''}. You are paid only for requests that run on your key.`}
        <a href="/models/" style="color:var(--e-w);">See all model prices</a>
      </p>
      <div class="earn-field" style="margin-top:24px;">
        <label class="earn-label" for="earn-cap">Daily spend cap in USD (optional)</label>
        <input id="earn-cap" type="number" inputmode="decimal" min="0" max="1000000" step="1" class="earn-input earn-mono" style="max-width:200px;" data-input="cap" value="${esc(state.capDailyUSD)}" />
        <p class="earn-help">0 means no Malibu-side cap. Your provider's own spend cap still applies.</p>
      </div>
      <div class="earn-actions">
        <button type="button" class="earn-btn" data-action="to-step-4" aria-disabled="${noneSelected}">Choose payout wallet</button>
        ${noneSelected ? '<span class="earn-reason">Select at least one model to continue.</span>' : ''}
      </div>`;
  }

  function renderStep4() {
    const lockedAddr = state.payoutLocked && isValidEvmAddress(state.payoutAddress);
    const goLiveErr = ['payout_address_mismatch', 'payout_address_required', 'invalid_payout_address', 'seller_payout_wallet_required'].includes(state.liveCheckErrorCode) ? state.liveCheckErrorCode : '';
    if (lockedAddr) {
      return `
        <h2 class="earn-h2">Payout wallet</h2>
        <div class="earn-row" style="margin-bottom:14px;">
          <span class="earn-chip earn-mono">${esc(formatWalletChipLabel({ walletName: state.walletName, address: state.payoutAddress, locked: true }))}</span>
          <span style="font-size:14px;color:var(--e-w82);">Locked. Payouts go here.</span>
        </div>
        <p class="earn-help">This wallet is bound to your seller account and cannot be changed here. Every offer pays out to it, in USDC on Base.</p>
        ${state.bindErrorCode === 'payout_wallet_locked' ? renderErrorBox('payout_wallet_locked', errorMessage('payout_wallet_locked')) : ''}
        ${goLiveErr ? renderErrorBox(goLiveErr, state.liveCheckError) : ''}
        <div class="earn-actions">
          <button type="button" class="earn-btn" data-action="go-live">Go live</button>
        </div>`;
    }
    if (sessionWallet()) {
      return `
        <h2 class="earn-h2">Payout wallet</h2>
        ${renderNotice('Your wallet is not locked as the payout wallet yet', `Malibu could not lock ${shortAddr(sessionWallet())} when you signed in. Sign out and sign in with the same wallet again to lock it.`)}
        <div class="earn-actions"><button type="button" class="earn-btn" data-action="seller-signout">Sign out</button></div>`;
    }
    const busy = state.bindStep !== 'idle';
    const ticket = state.bindTicket;
    const mins = ticketMinutesLeft(ticket);
    const wallet = isValidEvmAddress(state.walletAddress) ? state.walletAddress : '';
    const shortcut = !wallet && !state.showWalletPicker && state.evmShortcut && isValidEvmAddress(state.evmShortcut.address) ? state.evmShortcut : null;
    const canSign = Boolean(ticket) && Boolean(wallet) && !busy;
    const canSignShortcut = Boolean(ticket) && Boolean(shortcut) && !busy;
    const signLabel = { signing: 'Check your wallet…', binding: 'Locking wallet…' }[state.bindStep] || 'Sign and lock wallet';
    const errCode = state.bindErrorCode;
    const signinErr = errCode && bindFailureAction(errCode) === 'signin';
    const sameTabOffer = errCode === 'popup_blocked' || errCode === 'seller_bind_signin_timeout';
    const renderWalletPicker = () => `
      <div class="earn-wallet-picker" data-wallet-picker role="region" aria-label="Choose an EVM wallet">
        <div class="earn-wallet-picker-head">
          <strong>Choose an EVM wallet for Base payouts</strong>
          <button type="button" class="earn-btn-ghost" style="min-height:32px;padding:0 12px;font-size:12px;" data-action="close-wallet-picker">Cancel</button>
        </div>
        ${state.pickerLoading
          ? '<p class="earn-help" style="margin:0;">Checking installed EVM wallets…</p>'
          : `<ul class="earn-wallet-list">
              ${detectedEvmWallets.map((w) => `<li><button type="button" class="earn-wallet-opt" data-pick-wallet="${esc(w.id)}"><span>${esc(w.name)}</span><span class="earn-wallet-badge">EVM</span></button></li>`).join('')}
            </ul>`}
      </div>`;
    return `
      <h2 class="earn-h2">Payout wallet</h2>
      <p class="earn-body">Malibu pays you in USDC on Base (chain 8453). Your first payout wallet is locked to your seller account, so two quick checks make sure it is really you.</p>

      <ol class="earn-bind">
        <li class="earn-bind-step${ticket ? ' is-done' : ''}">
          <span class="earn-step-dot" aria-hidden="true">${ticket ? '✓' : '1'}</span>
          <div>
            <strong>Confirm your Console sign-in</strong>
            ${ticket
              ? `<p class="earn-help" style="margin:4px 0 0;">Console sign-in confirmed. Valid for <span class="earn-mono" data-bind-mins>${mins} min</span>.</p>`
              : `<p class="earn-help" style="margin:4px 0 0;">A fresh Google or GitHub sign-in opens in a small window. This page and your key stay as they are.</p>
                 <div class="earn-row" style="margin-top:10px;">
                   ${state.bindStep === 'signing_in'
                     ? `<button type="button" class="earn-btn" aria-disabled="true">Waiting for ${state.bindProvider === 'google' ? 'Google' : 'GitHub'}…</button><button type="button" class="earn-btn-ghost" data-action="cancel-bind">Cancel</button>`
                     : `<button type="button" class="earn-btn" data-action="bind-signin-google" ${busy ? 'aria-disabled="true"' : ''}>Sign in with Google</button>
                        <button type="button" class="earn-btn-ghost" data-action="bind-signin" ${busy ? 'aria-disabled="true"' : ''}>Sign in with GitHub</button>`}
                   ${sameTabOffer ? `<button type="button" class="earn-btn-ghost" data-action="bind-signin-sametab" ${busy ? 'aria-disabled="true"' : ''}>Continue in this tab</button>` : ''}
                 </div>`}
          </div>
        </li>
        <li class="earn-bind-step${ticket ? '' : ' is-waiting'}">
          <span class="earn-step-dot" aria-hidden="true">2</span>
          <div style="min-width:0;flex:1;">
            <strong>Sign with your wallet</strong>
            <p class="earn-help" style="margin:4px 0 0;">Your wallet signs a message that proves you own the address. It costs no gas and moves no funds.</p>
            ${shortcut
              ? `<div class="earn-shortcut-card" data-evm-shortcut>
                  <p class="earn-shortcut-title">Get paid to this wallet: <span class="earn-mono">${esc(shortcut.walletName)} · ${esc(shortAddr(shortcut.address))}</span></p>
                  <div class="earn-row">
                    <button type="button" class="earn-btn" data-action="sign-bind-shortcut" aria-disabled="${!canSignShortcut}">${signLabel}</button>
                    ${state.bindStep === 'signing'
                      ? '<button type="button" class="earn-btn-ghost" data-action="cancel-bind">Cancel</button>'
                      : `<button type="button" class="earn-btn-ghost" data-action="different-wallet" ${busy ? 'aria-disabled="true"' : ''}>Use a different wallet</button>`}
                  </div>
                </div>
                ${!ticket ? '<p class="earn-reason" style="margin-top:8px;">Confirm your Console sign-in first, then sign.</p>' : ''}`
              : `<div class="earn-row" style="margin-top:10px;">
                  ${wallet
                    ? `<span class="earn-chip earn-mono">${esc(formatWalletChipLabel({ walletName: state.walletName, address: wallet, locked: false }))}</span>
                       <button type="button" class="earn-btn" data-action="sign-bind" aria-disabled="${!canSign}">${signLabel}</button>
                       ${state.bindStep === 'signing'
                         ? '<button type="button" class="earn-btn-ghost" data-action="cancel-bind">Cancel</button>'
                         : `<button type="button" class="earn-btn-ghost" data-action="different-wallet" ${busy ? 'aria-disabled="true"' : ''}>Use a different wallet</button>`}`
                    : `<button type="button" class="earn-btn${ticket ? '' : '-ghost'}" data-action="connect-wallet" ${busy ? 'aria-disabled="true"' : ''}>${state.bindStep === 'connecting' ? 'Connecting…' : 'Connect wallet'}</button>
                       ${state.bindStep === 'connecting' ? '<button type="button" class="earn-btn-ghost" data-action="cancel-bind">Cancel</button>' : ''}`}
                </div>
                ${state.showWalletPicker ? renderWalletPicker() : ''}
                ${wallet ? `<p class="earn-help" style="margin:8px 0 0;">Payouts will go to <span class="earn-mono" style="word-break:break-all;">${esc(wallet)}</span>. Once locked, it cannot be changed here.</p>` : ''}
                ${wallet && !ticket ? '<p class="earn-reason" style="margin-top:8px;">Confirm your Console sign-in first, then sign.</p>' : ''}`}
          </div>
        </li>
      </ol>
      <p class="earn-help">USDC on Base only. Use a wallet you control with a regular account; exchange deposit addresses and smart-contract wallets may not work.</p>
      ${state.walletError ? renderErrorBox('', state.walletError) : ''}
      ${errCode ? renderErrorBox(signinErr ? '' : errCode, state.bindErrorDetail || errorMessage(errCode), { title: signinErr ? 'Sign in with Google or GitHub again' : '' }) : ''}
      ${goLiveErr ? renderErrorBox(goLiveErr, state.liveCheckError) : ''}
      <div class="earn-actions">
        <button type="button" class="earn-btn" data-action="go-live" aria-disabled="true">Go live</button>
        <span class="earn-reason">Lock your payout wallet to go live.</span>
      </div>`;
  }

  function renderStep5() {
    const addrErr = ['payout_address_mismatch', 'payout_address_required', 'invalid_payout_address', 'seller_payout_wallet_required'].includes(state.liveCheckErrorCode);
    return `
      <h2 class="earn-h2">Verifying your offer</h2>
      <p class="earn-body">Running one last live request per model before your offer enters the order book.</p>
      <div class="earn-sub" aria-live="polite">
        <ul class="earn-list earn-mono">
          ${state.liveCheckResults.map((r) => `<li><span>${esc(r.model)}</span>
            <span style="color:${r.status === 'live' ? 'var(--e-sea)' : 'var(--e-w72)'};">${r.status === 'live' ? `${r.latency_ms ? `${esc(r.latency_ms)} ms · ` : ''}✓ live` : 'checking…'}</span></li>`).join('')}
        </ul>
      </div>
      ${state.liveCheckState === 'failed' ? `
        ${renderErrorBox(state.liveCheckErrorCode, state.liveCheckError, { title: 'Verification failed' })}
        <div class="earn-actions">
          <button type="button" class="earn-btn" data-action="retry-live-check">Try again</button>
          ${addrErr ? '<button type="button" class="earn-btn-ghost" data-action="back-to-payout">Back to payout address</button>' : '<button type="button" class="earn-btn-ghost" data-action="change-key">Change key</button>'}
        </div>` : ''}`;
  }

  function renderStep6() {
    const modeLabel = pricingSummary(state.offers.length > 0 ? state.offers.map((o) => o.model) : Array.from(state.selectedModels));
    const cap = Number(state.capDailyUSD);
    return `
      <div class="earn-check-pop" aria-hidden="true">✓</div>
      <h2 class="earn-h2">Your quota is live in the order book.</h2>
      ${state.notListed.length > 0 ? `<div class="earn-notice" role="status" data-not-listed><p class="earn-help" style="margin:0;"><strong>Not listed:</strong> <span class="earn-mono">${state.notListed.map(esc).join(', ')}</span>. ${esc(state.notListedError)} To list ${state.notListed.length === 1 ? 'it' : 'them'}, go back to Add your key and enter your key again. Malibu does not keep it on this page once an offer is live.</p></div>` : ''}
      <div class="earn-sub">
        <div class="earn-kv">
          <div><span>Active models</span><strong class="earn-mono">${state.offers.length || state.selectedModels.size}</strong></div>
          <div><span>Pricing</span><strong>${esc(modeLabel)}</strong></div>
          <div><span>Daily cap</span><strong class="earn-mono">${cap > 0 ? `${formatUSD(cap)} a day` : 'None'}</strong></div>
          <div><span>Base payout address</span><strong class="earn-mono">${esc(shortAddr(state.payoutAddress))}</strong></div>
        </div>
      </div>
      <p class="earn-body" style="margin-top:20px;">You earn USDC for every completed request on your key. ${esc(holdSentence())}Once ${formatUSD(minWithdrawUSDC(state.payouts))} is available, withdraw from your dashboard and Malibu sends it to your Base address.</p>
      <div class="earn-actions"><button type="button" class="earn-btn" data-action="to-step-7">Watch buyers arrive</button></div>`;
  }

  // "" when the Gateway does not report a hold (older versions).
  function holdSentence() {
    const h = sellerAccountStatus(state.earnings).holdHours;
    if (h === null) return '';
    return h === 0 ? 'There is no holding period. ' : `New earnings unlock after a ${h}-hour hold. `;
  }

  // SPEC-056 R009: fixed copy only; the freeze reason never reaches sellers.
  function renderFrozenBanner() {
    return `
      <div class="earn-error-box earn-frozen" role="alert">
        <strong>Payouts are paused on your account</strong>
        <div>Malibu is reviewing your account. Earnings keep accruing, and withdrawals stay paused until the review ends.
          <a href="mailto:${SUPPORT_EMAIL}" style="color:var(--e-w);text-decoration:underline;text-underline-offset:2px;">Contact support</a> to ask for a review.</div>
      </div>`;
  }

  // Track, trust level and hold (SPEC-056 R007); hidden on an older Gateway.
  function renderAccountCard(acct) {
    if (!acct.track) return '';
    const hold = holdLabel(acct.holdHours);
    const mature = acct.nextMatureAt ? unlockTime(acct.nextMatureAt) : '';
    const cell = (label, value, cls = '') => `<div><span>${label}</span><strong class="${cls}">${value}</strong></div>`;
    const help = acct.track === 'partner'
      ? 'Partner sellers have no hold: earnings can be withdrawn as soon as they land.'
      : 'Open sellers start with a hold on new earnings. It gets shorter as your level goes up after clean days of selling.';
    return `
      <div class="earn-sub">
        <strong>Your seller account</strong>
        <div class="earn-kv" style="margin-bottom:12px;">
          ${cell('Track', esc(acct.trackLabel))}
          ${acct.levelLabel ? cell('Trust level', esc(acct.levelLabel)) : ''}
          ${hold ? cell('Payout hold', esc(hold)) : ''}
          ${acct.pendingUSDC > 0 || (acct.holdHours || 0) > 0 ? cell('Pending', formatUSD(acct.pendingUSDC, 4), 'earn-mono') : ''}
          ${mature ? cell('Next unlock', esc(mature)) : ''}
          ${acct.voidedUSDC > 0 ? cell('Voided', formatUSD(acct.voidedUSDC, 4), 'earn-mono') : ''}
        </div>
        <p class="earn-help" style="margin:0;">${esc(help)}${acct.voidedUSDC > 0 ? ' Voided earnings were removed after a review and cannot be withdrawn.' : ''}</p>
      </div>`;
  }

  function renderOfferPrice(o, acts, dis) {
    const d = offerDiscountPercent(o);
    if (!acts.reprice) return d === null ? '' : `<p class="earn-help">Discount: <span class="earn-mono">${esc(d)}%</span> off list price</p>`;
    const b = pricingBounds();
    const id = esc(o.id);
    const value = d === null ? b.def : clampDiscount(d, b);
    return `
        <div class="earn-offer-price">
          <label class="earn-help" style="margin:0;" for="earn-offer-discount-${id}">Discount off list price</label>
          <span class="earn-pct earn-pct-sm"><input id="earn-offer-discount-${id}" type="number" inputmode="numeric" min="${b.min}" max="${b.max}" step="1" class="earn-input earn-mono" data-offer-discount-input="${id}" value="${value}" ${dis} /><span aria-hidden="true">%</span></span>
          <button type="button" class="earn-btn-ghost" data-offer-action="reprice" data-offer-id="${id}" ${dis}>Save</button>
        </div>`;
  }

  function renderOfferRow(o) {
    const acts = offerActions(o);
    const err = state.offerActionError?.offerId === o.id ? state.offerActionError : null;
    const retired = o.status === OFFER_STATUS.RETIRED;
    const label = offerStatusLabel(o);
    const dot = label === 'Live' ? 'seafoam' : (label === 'Paused' || label === 'Updating' ? '' : 'coral');
    const busy = state.offerBusyId === o.id;
    const dis = busy ? 'disabled aria-busy="true"' : '';
    const id = esc(o.id);
    return `
      <li class="earn-offer-row">
        <div class="earn-row">
          <span class="earn-status"><span class="earn-dot ${dot}"></span> ${esc(label)}</span>
          <span class="earn-mono" style="font-size:13px;">${esc(o.model)}</span>
          <span class="earn-help" style="margin:0;">${esc(state.providers.find((x) => x.id === o.provider_id)?.name || o.provider_id || '')}${o.key_last4 ? ` · key ••••${esc(o.key_last4)}` : ''}</span>
        </div>
        ${retired ? '<p class="earn-help">Paused after repeated failures. Check again once your quota resets.</p>' : ''}
        ${!retired && o.healthy === false ? `<p class="earn-help">Your provider returned <span class="earn-mono">${esc(o.last_error_status || 'an error')}</span> (rate limit or quota). Traffic moved to other sellers; recovery checks are scheduled.</p>` : ''}
        ${o.status === OFFER_STATUS.INACTIVE ? '<p class="earn-help">Offer paused. Buyers are not routed to this key.</p>' : ''}
        ${renderOfferPrice(o, acts, dis)}
        <div class="earn-row">
          ${acts.pause ? `<button type="button" class="earn-btn-ghost" data-offer-action="pause" data-offer-id="${id}" ${dis}>Pause</button>` : ''}
          ${acts.resume ? `<button type="button" class="earn-btn-ghost" data-offer-action="resume" data-offer-id="${id}" ${dis}>Resume</button>` : ''}
          ${acts.checkAgain ? `<button type="button" class="earn-btn" data-offer-action="check-again" data-offer-id="${id}" ${dis}>Check again</button>` : ''}
          ${acts.remove ? `<button type="button" class="earn-btn-ghost" data-action="open-remove-modal" data-offer-id="${id}" ${dis}>Remove</button>` : ''}
          ${busy ? '<span class="earn-help" style="margin:0;" aria-live="polite">Working…</span>' : ''}
        </div>
        ${err ? renderErrorBox(err.code, err.message) : ''}
      </li>`;
  }

  function renderStep7() {
    const summary = summarizeOffers(state.offers);
    const e = state.earnings;
    const p = state.payouts;
    // An older earnings response has no total: fall back to available + paid.
    const totalEarned = e.total_earned_usdc != null && Number.isFinite(Number(e.total_earned_usdc))
      ? Number(e.total_earned_usdc)
      : Number(e.available_usdc || 0) + Number(e.paid_usdc || 0);
    const capText = dailyCapText(e, formatUSD);
    const minW = minWithdrawUSDC(p);
    const acct = sellerAccountStatus(e);
    const walletOnly = Boolean(sessionWallet());
    const dest = state.payoutDestination === 'credits' ? 'credits' : 'usdc';
    const withdrawable = canWithdraw(p) && !acct.frozen;
    const convertible = canConvertCredits(p, { frozen: acct.frozen, walletOnly });
    const header = {
      live: ['seafoam', 'Live · in order book'],
      backing_off: ['coral', 'Backing off'],
      paused: ['', 'Paused'],
      retired: ['coral', 'Paused after failures'],
      other: ['', 'Updating offer status'],
      none: ['', 'No offers'],
    }[summary.state];
    const counts = [
      summary.live && `${summary.live} live`,
      summary.backingOff && `${summary.backingOff} backing off`,
      summary.paused && `${summary.paused} paused`,
      summary.retired && `${summary.retired} retired`,
      summary.other && `${summary.other} updating`,
    ].filter(Boolean).join(' · ');
    const feedRows = (e.feed || []).slice(0, 7).map((r) => {
      const k = [r.id, r.model, r.created_at, r.seller_earned_usd].join('|');
      const isNew = !seenFeed.has(k);
      seenFeed.add(k);
      return { ...r, isNew };
    });
    const atOfferLimit = state.offers.length >= MAX_ACTIVE_OFFERS;
    const stat = (label, value, cls = '') => `<div><span>${label}</span><strong class="earn-mono ${cls}">${formatUSD(value, 4)}</strong></div>`;

    return `
      <span class="earn-status"><span class="earn-dot ${header[0]}"></span> ${header[1]}</span>
      <div class="earn-live-total earn-mono">${formatUSD(totalEarned, totalEarned >= 1 ? 2 : 4)}</div>
      <p class="earn-body" style="margin-bottom:16px;">Earned so far · <span class="earn-mono">${esc(recentRequestsLabel(e.recent_requests))}</span> recent paid requests · <span class="earn-mono">${esc(capText)}</span></p>
      ${LISTINGS_CLOSED ? renderNotice('Earn is closed to new keys', 'You can still pause or remove your offers and withdraw your earnings here.') : ''}
      ${acct.frozen ? renderFrozenBanner() : ''}
      ${state.earningsNotOpen ? renderNotice('Earnings are not available right now', 'Your balance is safe. This page refreshes every 10 seconds.') : ''}
      ${renderErrorBox(state.authErrorCode, state.authErrorMessage)}

      <div class="earn-sub">
        <div class="earn-kv" style="margin-bottom:14px;">${stat('Available', p.available_usdc, 'earn-money')}${stat('In flight', p.in_flight_usdc)}${stat('Paid total', p.paid_usdc)}${Number(p.converted_usdc || 0) > 0 ? stat('API credits', p.converted_usdc) : ''}</div>
        <div class="earn-mode-grid" role="radiogroup" aria-label="Payout destination" style="margin-bottom:14px;">
          <button type="button" role="radio" aria-checked="${dest === 'usdc'}" class="earn-mode-card${dest === 'usdc' ? ' is-selected' : ''}" data-payout-dest="usdc">
            <strong>USDC on Base</strong>
            <span>Withdraw matured earnings (${formatUSD(minW)} minimum) to your bound Base wallet.</span>
          </button>
          <button type="button" role="radio" aria-checked="${dest === 'credits'}" class="earn-mode-card${dest === 'credits' ? ' is-selected' : ''}" data-payout-dest="credits">
            <strong>Malibu API credits</strong>
            <span>Apply matured earnings (${formatUSD(MIN_CONVERT_CREDITS_USD)} minimum) as non-withdrawable, non-expiring API credits.</span>
          </button>
        </div>
        <p class="earn-help" style="margin:0 0 14px;">${esc(holdSentence())}${dest === 'credits'
          ? 'Converted credits land on your Console account for inference only and cannot be withdrawn as USDC.'
          : `Withdraw any time once ${formatUSD(minW)} is available; USDC goes to <span class="earn-mono">${esc(shortAddr(state.payoutAddress))}</span> on Base.`}</p>
        ${state.payoutsNotOpen
          ? renderNotice('Payouts are not switched on yet', 'Your earnings keep accruing and are safe. Withdraw here as soon as payouts open.')
          : (dest === 'credits'
            ? `<div class="earn-row">
                <button type="button" class="earn-btn" data-action="convert-credits" aria-disabled="${!convertible || state.converting || state.withdrawing}">${state.converting ? 'Applying…' : 'Apply as API credits'}</button>
                ${acct.frozen
                  ? '<span class="earn-reason">Payouts are paused during the review.</span>'
                  : (walletOnly
                    ? '<span class="earn-reason">Sign in with a Malibu Console account to convert to API credits.</span>'
                    : (!convertible ? `<span class="earn-reason">Conversions start at ${formatUSD(MIN_CONVERT_CREDITS_USD)} available.</span>` : ''))}
              </div>`
            : `<div class="earn-row">
                <button type="button" class="earn-btn" data-action="withdraw" aria-disabled="${!withdrawable || state.withdrawing || state.converting}">${state.withdrawing ? 'Sending…' : 'Withdraw USDC'}</button>
                ${acct.frozen ? '<span class="earn-reason">Withdrawals are paused during the review.</span>' : (!withdrawable ? `<span class="earn-reason">Withdrawals start at ${formatUSD(minW)} available.</span>` : '')}
              </div>`)}
        ${state.withdrawErrorCode
          ? renderErrorBox(state.withdrawErrorCode, state.withdrawStatus)
          : `<div aria-live="assertive" style="margin-top:10px;font-size:13px;color:var(--e-w82);">${esc(state.withdrawStatus)}</div>`}
        ${(p.history || []).length > 0 ? `
          <div style="margin-top:14px;border-top:1px solid var(--e-w12);padding-top:12px;">
            <strong style="font-size:13px;display:block;margin-bottom:8px;">Recent payouts</strong>
            <ul class="earn-list earn-mono" style="font-size:12px;">
            ${p.history.slice(0, 5).map((h) => `<li><span class="earn-money">${formatUSD(h.amount_usdc, 4)} USDC</span>
              ${/^0x[0-9a-fA-F]{64}$/.test(h.tx_hash || '')
                ? `<a href="https://basescan.org/tx/${esc(h.tx_hash)}" target="_blank" rel="noopener" style="color:var(--e-w);">${esc(shortAddr(h.tx_hash))}</a>`
                : `<span>${esc(h.status)}</span>`}</li>`).join('')}
            </ul>
          </div>` : ''}
      </div>

      ${renderAccountCard(acct)}

      <div class="earn-sub">
        <div class="earn-row" style="justify-content:space-between;margin-bottom:10px;">
          <strong style="font-size:14px;">Your offers (${summary.total})</strong>
          ${counts ? `<span class="earn-help" style="margin:0;">${esc(counts)}</span>` : ''}
        </div>
        ${state.offers.length === 0
          ? `<p class="earn-help" style="margin:0;">${LISTINGS_CLOSED ? 'You have no offers.' : 'No offers yet. Add a key to list one.'}</p>`
          : `<ul class="earn-offer-list">${state.offers.map(renderOfferRow).join('')}</ul>`}
        ${state.offers.some((o) => o.healthy === false && o.status === OFFER_STATUS.ACTIVE)
          ? `<div style="margin-top:12px;"><button type="button" class="earn-btn-ghost" data-action="toggle-health-log" aria-expanded="${state.showHealthLog}">${state.showHealthLog ? 'Hide health log' : 'View health log'}</button></div>` : ''}
      </div>

      ${state.showHealthLog ? `
        <div class="earn-sub"><strong>Recent health log</strong>
          ${state.healthLog.length === 0
            ? '<p class="earn-help" style="margin:0;">No failures recorded yet.</p>'
            : `<ul class="earn-feed">${state.healthLog.slice(0, 8).map((ev) => `<li class="earn-mono">
                <span>${esc(ev.event_type)} · HTTP ${esc(ev.status_code || 'n/a')} · ${esc(ev.reason)}</span>
                <span style="color:var(--e-w72);">${ev.backoff_seconds ? `retry in ${esc(ev.backoff_seconds)}s` : ''}</span></li>`).join('')}</ul>`}
        </div>` : ''}

      ${(() => {
        const demandRows = Array.isArray(e.demand_by_model) ? e.demand_by_model.map(formatDemandRow) : [];
        return `
      <div class="earn-sub"><strong>Demand by model</strong>
        ${demandRows.length === 0
          ? '<p class="earn-help" style="margin:0;">No routing demand recorded yet today. Win rate and skip reasons appear here as buyer traffic arrives.</p>'
          : `<ul class="earn-demand-list">${demandRows.map((d) => `<li class="earn-demand-row">
              <div class="earn-demand-head">
                <span class="earn-mono earn-demand-model">${esc(d.model)}</span>
                <span class="earn-demand-pill is-${esc(d.tone)}">${esc(d.winRateText)}</span>
              </div>
              <div class="earn-demand-detail">${esc(d.detail)}</div>
            </li>`).join('')}</ul>`}
      </div>`;
      })()}

      <div class="earn-sub"><strong>Recent served requests</strong>
        ${feedRows.length === 0
          ? '<p class="earn-help" style="margin:0;">Waiting for buyer traffic. Completed requests show here, without prompts, outputs or buyer details.</p>'
          : `<ul class="earn-feed">${feedRows.map((r) => `<li class="earn-mono${r.isNew ? ' is-new' : ''}">
              <span>${esc(r.model || 'Model')}${feedTime(r.created_at) ? ` · ${esc(feedTime(r.created_at))}` : ''}</span>
              <span class="earn-money">+${formatUSD(r.seller_earned_usd, 4)}</span></li>`).join('')}</ul>`}
      </div>

      ${LISTINGS_CLOSED ? '' : `<div class="earn-actions">
        <button type="button" class="earn-btn-ghost" data-action="edit-price">Price and cap for new offers</button>
        <button type="button" class="earn-btn-ghost" data-action="add-offer" ${atOfferLimit ? 'aria-disabled="true"' : ''}>Add another offer</button>
        ${atOfferLimit ? `<span class="earn-reason">${MAX_ACTIVE_OFFERS} offers is the most one account can list.</span>` : ''}
      </div>`}`;
  }

  // Shown whenever simulated data is on screen (local and Vercel previews only).
  function renderPreviewBanner() {
    if (!state.previewMode) return '';
    return '<div class="earn-notice is-preview" role="status"><strong>Simulated preview data.</strong> Earnings and payouts on this page are made up for design review; prices come from the live rate card. Nothing is sent to Malibu.</div>';
  }

  function renderPreviewBar() {
    if (!localPreviewAvailable) return '';
    const b = (attr, label) => `<button type="button" ${attr}>${label}</button>`;
    return `
      <div class="earn-preview-bar" role="region" aria-label="Preview controls">
        <strong class="earn-mono" style="color:var(--e-gold);">Preview controls (local and preview builds only)</strong>
        <div>
          ${[1, 2, 3, 4, 5, 6, 7].map((n) => b(`data-preview-step="${n}"`, `Step ${n}`)).join('')}
          ${b('data-preview-reject="invalid_key"', 'Err: invalid_key')}
          ${b('data-preview-reject="seller_console_auth_required"', 'Err: auth')}
          ${b('data-preview-notopen="market"', 'Not open: listings')}
          ${b('data-preview-notopen="invite"', 'Not open: invite-only')}
          ${b('data-preview-notopen="payouts"', 'Not open: payouts')}
          ${['live', 'backing_off', 'retired', 'paused'].map((m) => b(`data-preview-live="${m}"`, `Live: ${m.replace('_', ' ')}`)).join('')}
          ${['signin', 'picker', 'shortcut', 'signed', 'timeout', 'locked', 'expired', 'conflict', 'rejected'].map((m) => b(`data-preview-bind="${m}"`, `Step 4: ${m}`)).join('')}
          ${b('data-preview-req="1"', '+ Paid request')}
          ${b('data-preview-busy="1"', 'Live: 50+ requests, no cap')}
          ${b('data-preview-signin="modal"', 'Sign-in dialog')}
          ${b('data-preview-signin="error"', 'Sign-in: wallet error')}
          ${b('data-preview-signin="wallet"', 'Signed in: wallet')}
          ${['partner', 'new', 'established', 'trusted', 'frozen', 'voided'].map((m) => b(`data-preview-account="${m}"`, `Account: ${m}`)).join('')}
          ${b('data-preview-gateway="v049"', 'Gateway: 30-95%')}${b('data-preview-gateway="legacy"', 'Gateway: older, 5-50%')}
          ${b('data-preview-celebrate="1"', 'Replay celebration')}
        </div>
      </div>`;
  }

  // Seller sign-in: seller copy only, no buyer privacy-tier text, and
  // no Sign out button, since the visitor is not signed in.
  function renderSignInModal() {
    if (!state.showSignIn) return '';
    const busy = state.signInStep !== 'idle';
    const walletLabel = { connecting: 'Open your wallet…', signing: 'Sign the message in your wallet…', minting: 'Signing you in…' }[state.signInStep] || 'Sign in with wallet';
    // A wallet and a GitHub sign-in are two seller accounts; a GitHub seller
    // re-signing in stays on GitHub rather than landing in an empty one.
    const consoleOnly = authMode() === 'key' && !state.previewMode;
    const err = state.signInError;
    return `
      <div class="earn-modal-back" data-signin-backdrop>
        <div class="earn-modal earn-signin" role="dialog" aria-modal="true" aria-labelledby="earn-signin-title" aria-describedby="earn-signin-desc">
          <h3 id="earn-signin-title" class="earn-signin-title">${LISTINGS_CLOSED ? 'Seller sign in' : 'Sign in to sell'}</h3>
          <p id="earn-signin-desc" class="earn-body" style="margin-bottom:18px;">${consoleOnly
            ? 'You sell with your Malibu Console account. Sign in with Google or GitHub again to continue.'
            : 'Sign in with a wallet, Google, or GitHub. They are separate seller accounts: offers and earnings stay with the one you list them under.'}</p>
          ${consoleOnly ? '' : `<div class="earn-signin-option">
            <button type="button" class="earn-btn" data-action="signin-wallet" ${busy ? 'aria-disabled="true"' : ''}>${walletLabel}</button>
            ${busy ? '<button type="button" class="earn-btn-ghost" data-action="signin-cancel">Cancel</button>' : ''}
            ${state.showSignInWalletPicker ? `
              <div class="earn-wallet-picker" role="region" aria-label="Choose an EVM wallet">
                <div class="earn-wallet-picker-head">
                  <strong>Choose an EVM wallet</strong>
                  <button type="button" class="earn-btn-ghost" style="min-height:32px;padding:0 12px;font-size:12px;" data-action="close-signin-picker">Cancel</button>
                </div>
                <ul class="earn-wallet-list">
                  ${signInEvmWallets.map((w) => `<li><button type="button" class="earn-wallet-opt" data-signin-pick-wallet="${esc(w.id)}"><span>${esc(w.name)}</span><span class="earn-wallet-badge">EVM</span></button></li>`).join('')}
                </ul>
              </div>` : ''}
            <p class="earn-help" aria-live="polite">Your wallet signs one message to prove you own it. No gas, no transaction. This wallet becomes your payout wallet on Base.</p>
          </div>
          <div class="earn-signin-or" aria-hidden="true"><span>or</span></div>`}
          <div class="earn-signin-option">
            <div class="earn-row">
              <button type="button" class="earn-btn-ghost" data-action="signin-google" ${busy ? 'aria-disabled="true"' : ''}>Sign in with Google</button>
              <button type="button" class="earn-btn-ghost" data-action="signin-github" ${busy ? 'aria-disabled="true"' : ''}>Sign in with GitHub</button>
            </div>
            <p class="earn-help">Uses your Malibu Console account.${LISTINGS_CLOSED ? '' : ' You lock a payout wallet in step 4.'}</p>
          </div>
          ${err ? renderErrorBox(err, state.signInErrorMessage || errorMessage(err)) : ''}
          ${LISTINGS_CLOSED ? '' : `<details class="earn-cli">
            <summary>CLI or agent: get a seller key with a wallet</summary>
            <p class="earn-help">No browser needed. Ask for a challenge, sign its <span class="earn-mono">message</span> with <span class="earn-mono">personal_sign</span> (EIP-191), then trade the signature for an <span class="earn-mono">ml_seller_</span> key:</p>
            <pre class="earn-mono">POST https://api.malibu.tech/v1/seller/auth/challenge
{"address":"0xYOUR_WALLET"}

POST https://api.malibu.tech/v1/seller/auth/keys
{"address":"0xYOUR_WALLET","nonce":"NONCE","signature":"0xSIGNATURE"}</pre>
            <p class="earn-help">Send the returned <span class="earn-mono">api_key</span> as <span class="earn-mono">Authorization: Bearer</span> on <span class="earn-mono">/v1/seller/*</span> only. It cannot call models.</p>
          </details>`}
          <div class="earn-actions" style="margin-top:18px;"><button type="button" class="earn-btn-ghost" data-action="signin-close">Not now</button></div>
        </div>
      </div>`;
  }

  function renderRemoveModal() {
    if (!state.showRemoveModal) return '';
    const target = state.offers.find((o) => o.id === state.removeTargetId);
    if (!target) return '';
    return `
      <div class="earn-modal-back" data-modal-backdrop>
        <div class="earn-modal" data-remove-modal role="dialog" aria-modal="true" aria-labelledby="earn-modal-title">
          <h3 id="earn-modal-title" style="margin:0 0 10px;font-size:20px;">Remove this offer?</h3>
          <p class="earn-body" style="margin-bottom:20px;">Removing <span class="earn-mono">${esc(target.model)}</span> stops serving and deletes the offer and its encrypted key. To stop traffic but keep the offer, pause it instead.</p>
          <div class="earn-actions" style="margin-top:0;">
            <button type="button" class="earn-btn" data-offer-action="remove" data-offer-id="${esc(target.id)}">Remove offer</button>
            <button type="button" class="earn-btn-ghost" data-action="close-modal">Cancel</button>
          </div>
        </div>
      </div>`;
  }

  const RENDERERS = [renderStep1, renderStep2, renderStep3, renderStep4, renderStep5, renderStep6, renderStep7];

  function renderScreen() {
    if (LISTINGS_CLOSED && state.step !== 7) return renderClosed();
    return (RENDERERS[state.step - 1] || renderStep2)();
  }

  let lastStep = 0;
  function render() {
    if (destroyed) return; // late async results never touch the next view
    // Carry a typed key across re-renders (late loads, provider switch) in the
    // DOM only; it is never put into state or storage.
    const typedKey = root.querySelector('#earn-api-key')?.value || '';
    const dialogFocus = document.activeElement?.closest?.('.earn-signin') ? document.activeElement : null;
    const dialogFocusSel = dialogFocus?.dataset?.action ? `[data-action="${dialogFocus.dataset.action}"]` : (dialogFocus?.tagName === 'SUMMARY' ? 'summary' : '');
    const cliOpen = Boolean(root.querySelector('.earn-cli')?.open);
    const entering = state.step !== lastStep;
    lastStep = state.step;
    root.innerHTML = `
      <div class="earn-shell">
        ${renderPreviewBanner()}
        <div class="earn-layout${LISTINGS_CLOSED ? ' is-closed' : ''}">
          ${LISTINGS_CLOSED ? '' : renderRail()}
          <section class="earn-card${entering ? ' is-entering' : ''}" tabindex="-1" aria-label="${LISTINGS_CLOSED ? 'Earn' : `Step ${state.step} of 7`}">${renderSessionRow()}${renderScreen()}</section>
        </div>
        ${renderPreviewBar()}
        ${renderRemoveModal()}
        ${renderSignInModal()}
      </div>`;
    const keyInput = root.querySelector('#earn-api-key');
    if (keyInput && typedKey && !keyInput.disabled) keyInput.value = typedKey;
    root.querySelector('[data-remove-modal] .earn-btn-ghost')?.focus();
    // Each render rebuilds the dialog: keep focus on the action in progress.
    const signIn = root.querySelector('.earn-signin');
    if (signIn && !signIn.querySelector('[data-action="signin-wallet"]')) {
      signIn.querySelector('[data-action="signin-github"]')?.focus();
    } else if (signIn) {
      if (cliOpen) signIn.querySelector('.earn-cli')?.setAttribute('open', '');
      const busy = state.signInStep !== 'idle';
      const yields = /signin-(wallet|github)/.test(dialogFocusSel);
      const kept = dialogFocusSel && !(busy && yields) ? signIn.querySelector(dialogFocusSel) : null;
      const target = kept && kept.getAttribute('aria-disabled') !== 'true'
        ? kept
        : signIn.querySelector(busy ? '[data-action="signin-cancel"]' : '[data-action="signin-wallet"]');
      // Only pull focus into the dialog when it is not already inside it.
      if (!dialogFocus || !kept) (target || signIn.querySelector('button'))?.focus();
    }
  }

  function updateTimerDOM() {
    if (state.step === 4 && state.bindTicket && !state.previewMode) {
      // Drop an expired sign-in ticket; otherwise refresh its minutes left.
      const rec = loadBindTicket();
      if (!rec) { state.bindTicket = null; render(); return; }
      const el = root.querySelector('[data-bind-mins]');
      if (el) el.textContent = `${ticketMinutesLeft(rec)} min`;
    }
    if (state.step === 7 && state.liveInText) return;
    const sec = elapsedSeconds();
    const txt = formatTimer(sec);
    root.querySelectorAll('[data-earn-timer],[data-earn-timer-mobile]').forEach((el) => { el.textContent = txt; });
    const bar = root.querySelector('[data-earn-timer-bar]');
    if (bar) bar.style.width = `${Math.min(100, (sec / 300) * 100).toFixed(1)}%`;
  }

  // One offer by id; never reports success when the server refused.
  async function runOfferAction(action, offerId) {
    const offer = state.offers.find((o) => o.id === offerId);
    if (!offer || state.offerBusyId) return;
    state.offerActionError = null;
    if (action === 'remove') Object.assign(state, { showRemoveModal: false, removeTargetId: '' });

    let discount;
    if (action === 'reprice') {
      const inp = [...root.querySelectorAll('[data-offer-discount-input]')].find((el) => el.dataset.offerDiscountInput === offerId);
      const b = pricingBounds();
      const n = Number(String(inp?.value ?? '').trim());
      if (String(inp?.value ?? '').trim() === '' || !Number.isInteger(n) || n < b.min || n > b.max) {
        state.offerActionError = { offerId, code: 'invalid_pricing', message: `Enter a whole number from ${b.min}% to ${b.max}%.` };
        render();
        return;
      }
      discount = n;
    }

    if (state.previewMode) {
      if (action === 'reprice') offer.discount_percent = discount;
      if (action === 'remove') state.offers = state.offers.filter((o) => o.id !== offerId);
      else if (action === 'pause') offer.status = OFFER_STATUS.INACTIVE;
      else if (action === 'resume' && offer.status === OFFER_STATUS.INACTIVE) offer.status = OFFER_STATUS.ACTIVE;
      else if (action === 'check-again' && offer.status === OFFER_STATUS.RETIRED) Object.assign(offer, { status: OFFER_STATUS.ACTIVE, healthy: true });
      render();
      return;
    }

    state.offerBusyId = offerId;
    render();
    const gen = sessionGen;
    const result = await performOfferAction({ fetchFn: (...args) => fetch(...args), apiBase: API_BASE, headers: authHeaders(), action, offer, discount, bounds: pricingBounds() });
    state.offerBusyId = '';
    if (destroyed || gen !== sessionGen) return;
    if (!result.ok) {
      state.offerActionError = { offerId, code: result.code, message: result.message };
      if (isAuthErrorCode(result.code)) setAuthError(result.code, result.message);
      render();
      return;
    }
    const done = { pause: 'Offer paused.', resume: 'Offer resumed.', reprice: `Discount set to ${discount}%.`, 'check-again': 'Check passed. Your offer is back in the order book.', remove: 'Offer removed.' };
    toast?.(done[action] || 'Done.');
    await refreshLiveDashboard();
  }

  function ensurePreviewOffers() {
    if (state.offers.length > 0) return;
    const models = state.selectedModels.size > 0 ? Array.from(state.selectedModels) : (currentProvider().supported_models || []).slice(0, 2).map((m) => m.model_id);
    state.offers = models.map((m, i) => ({ id: `off_preview_${i + 1}`, provider_id: state.selectedProviderId, model: m, key_last4: '3f9a', status: OFFER_STATUS.ACTIVE, healthy: true }));
  }

  // Seller account states from the earnings response (SPEC-056 R007, R009).
  const PREVIEW_ACCOUNTS = {
    partner: { track: 'partner', trust_level: null, hold_window_hours: 0, pending_usdc: 0 },
    new: { track: 'open', trust_level: 'new', hold_window_hours: 72, pending_usdc: 2.4135, next_mature_at_utc: new Date(Date.now() + 41 * 3600e3).toISOString() },
    established: { track: 'open', trust_level: 'established', hold_window_hours: 24, pending_usdc: 0.8812, next_mature_at_utc: new Date(Date.now() + 9 * 3600e3).toISOString() },
    trusted: { track: 'open', trust_level: 'trusted', hold_window_hours: 0, pending_usdc: 0 },
    frozen: { track: 'open', trust_level: 'new', hold_window_hours: 72, pending_usdc: 2.4135, frozen: true, frozen_code: 'seller_frozen' },
    voided: { track: 'open', trust_level: 'new', hold_window_hours: 72, pending_usdc: 0.5, voided_usdc: 3.25 },
  };

  function previewClick(e) {
    if (e.target.closest('[data-preview-celebrate]')) { celebrate(); return true; }
    const signin = e.target.closest('[data-preview-signin]');
    if (signin) {
      signInAttempt += 1;
      const mode = signin.dataset.previewSignin;
      endSellerSession();
      Object.assign(state, { previewMode: true, showSignIn: false, signInStep: 'idle', signInError: '' });
      if (mode === 'wallet') {
        state.previewWallet = PREVIEW_ADDR;
        finishSignIn(PREVIEW_ADDR, true);
        return true;
      }
      Object.assign(state, { showSignIn: true, signInError: mode === 'error' ? 'wallet_signature_rejected' : '' });
      render();
      return true;
    }
    const account = e.target.closest('[data-preview-account]');
    if (account) {
      Object.assign(state, { step: 7, previewMode: true, payoutLocked: true, signedIn: true });
      for (let i = 1; i < 7; i++) markStepDone(i);
      if (!isValidEvmAddress(state.payoutAddress)) state.payoutAddress = PREVIEW_ADDR;
      ensurePreviewOffers();
      const base = { ...state.earnings, frozen: false, frozen_code: null, voided_usdc: 0, next_mature_at_utc: null };
      state.earnings = { ...base, ...PREVIEW_ACCOUNTS[account.dataset.previewAccount] };
      if (!state.earnings.total_earned_usdc) Object.assign(state.earnings, { total_earned_usdc: 6.1442, available_usdc: 3.7307 });
      state.payouts.available_usdc = state.earnings.available_usdc;
      render();
      return true;
    }
    const gw = e.target.closest('[data-preview-gateway]');
    if (gw) {
      state.market = gw.dataset.previewGateway === 'legacy'
        ? { buyback_factor: 0.9, min_multiplier: 0.5, max_multiplier: 0.95 }
        // 30-95% discount corresponds to 0.70 down to 0.05 seller share.
        : { ...PREVIEW_MARKET, min_multiplier: 0.05, max_multiplier: 0.7 };
      render();
      return true;
    }
    const stepBtn = e.target.closest('[data-preview-step]');
    if (stepBtn) {
      const target = Number(stepBtn.dataset.previewStep);
      Object.assign(state, { previewMode: true, signedIn: target > 1, marketNotOpen: false, selfServe: true, payoutsNotOpen: false });
      if (target >= 3 && state.discoveredModels.length === 0) {
        state.keyLast4 = '3f9a';
        state.discoveredModels = (currentProvider().supported_models || []).map((m) => ({ model_id: m.model_id, check: { ok: true, latency_ms: 230 } }));
        state.selectedModels = pricedSelection(state.discoveredModels);
      }
      if (target >= 5) {
        if (!isValidEvmAddress(state.payoutAddress)) state.payoutAddress = PREVIEW_ADDR;
        state.payoutLocked = true;
      }
      if (target === 5) {
        state.liveCheckState = 'running';
        state.liveCheckResults = Array.from(state.selectedModels).map((m) => ({ model: m, status: 'live', latency_ms: 245 }));
      }
      if (target >= 6) ensurePreviewOffers();
      if (target === 7 && !state.liveInText) state.liveInText = formatTimer(elapsedSeconds());
      for (let i = 1; i < target; i++) markStepDone(i);
      state.step = target;
      render();
      if (target === 6) celebrate();
      return true;
    }
    const rej = e.target.closest('[data-preview-reject]');
    if (rej) {
      const code = rej.dataset.previewReject;
      Object.assign(state, { previewMode: true, step: 2, discoverState: 'rejected', discoverErrorCode: code, discoverErrorMessage: errorMessage(code) });
      render();
      return true;
    }
    const notOpen = e.target.closest('[data-preview-notopen]');
    if (notOpen) {
      // Shows the banners a real visitor sees before the seller routes deploy.
      const kind = notOpen.dataset.previewNotopen;
      if (kind === 'market') Object.assign(state, { previewMode: false, marketNotOpen: true, selfServe: true, providersLoaded: true, step: 2 });
      else if (kind === 'invite') Object.assign(state, { previewMode: true, marketNotOpen: false, selfServe: false, providersLoaded: true, step: 2, discoverState: 'idle' });
      else Object.assign(state, { step: 7, payoutsNotOpen: true });
      render();
      return true;
    }
    const live = e.target.closest('[data-preview-live]');
    if (live) {
      Object.assign(state, { step: 7, previewMode: true, payoutLocked: true });
      if (!isValidEvmAddress(state.payoutAddress)) state.payoutAddress = PREVIEW_ADDR;
      ensurePreviewOffers();
      const mode = live.dataset.previewLive;
      // Apply the state to the first offer only, so mixed rows can be reviewed.
      state.offers = state.offers.map((o, i) => {
        const base = { ...o, status: OFFER_STATUS.ACTIVE, healthy: true };
        if (i !== 0 && mode !== 'live') return base;
        if (mode === 'backing_off') return { ...base, healthy: false, last_error_status: 429 };
        if (mode === 'retired') return { ...base, status: OFFER_STATUS.RETIRED, healthy: false };
        if (mode === 'paused') return { ...base, status: OFFER_STATUS.INACTIVE };
        return base;
      });
      state.healthLog = mode === 'backing_off'
        ? [{ event_type: 'backoff', status_code: 429, reason: 'upstream_rate_limited', backoff_seconds: 20 }, { event_type: 'recovery', status_code: 200, reason: 'live_request_succeeded' }]
        : [];
      render();
      return true;
    }
    const bind = e.target.closest('[data-preview-bind]');
    if (bind) {
      const mode = bind.dataset.previewBind;
      Object.assign(state, {
        previewMode: true, step: 4, bindStep: 'idle', bindErrorCode: '', bindErrorDetail: '', walletError: '', liveCheckErrorCode: '',
        showWalletPicker: false, pickerLoading: false, evmShortcut: null, walletPickerDismissedShortcut: false,
      });
      if (state.discoveredModels.length === 0) {
        state.discoveredModels = (currentProvider().supported_models || []).map((m) => ({ model_id: m.model_id, check: { ok: true, latency_ms: 230 } }));
        state.selectedModels = pricedSelection(state.discoveredModels);
      }
      for (let i = 1; i < 4; i++) markStepDone(i);
      Object.assign(state, { bindTicket: null, walletAddress: '', walletId: '', walletName: '', payoutLocked: false, payoutAddress: '' });
      if (mode === 'picker') {
        state.bindTicket = previewTicket();
        detectedEvmWallets = PREVIEW_EVM_WALLETS.map((w) => ({ ...w, provider: { request: async () => [PREVIEW_ADDR] } }));
        state.showWalletPicker = true;
      }
      if (mode === 'shortcut') {
        state.bindTicket = previewTicket();
        state.evmShortcut = { address: PREVIEW_ADDR, walletId: 'phantom-evm', walletName: 'Phantom EVM' };
      }
      if (mode === 'signed' || mode === 'rejected' || mode === 'timeout') {
        state.bindTicket = previewTicket();
        state.walletAddress = PREVIEW_ADDR;
        state.walletId = 'phantom-evm';
        state.walletName = 'Phantom EVM';
      }
      if (mode === 'timeout') state.walletError = walletTimeoutMessage('Phantom EVM');
      if (mode === 'rejected') state.bindErrorCode = 'wallet_signature_rejected';
      if (mode === 'expired') { state.walletAddress = PREVIEW_ADDR; state.walletName = 'Phantom EVM'; state.bindErrorCode = 'seller_fresh_signin_required'; }
      if (mode === 'locked' || mode === 'conflict') { state.payoutAddress = PREVIEW_ADDR; state.walletName = 'Phantom EVM'; state.payoutLocked = true; }
      if (mode === 'conflict') state.bindErrorCode = 'payout_wallet_locked';
      render();
      return true;
    }
    if (e.target.closest('[data-preview-busy]')) {
      Object.assign(state, { step: 7, previewMode: true, payoutLocked: true });
      for (let i = 1; i < 7; i++) markStepDone(i);
      if (!isValidEvmAddress(state.payoutAddress)) state.payoutAddress = PREVIEW_ADDR;
      ensurePreviewOffers();
      const en = state.earnings;
      Object.assign(en, { recent_requests: 50, today_cap_unlimited: true, today_cap_usd: 0, available_usdc: 14.2318, total_earned_usdc: 21.4818, paid_usdc: 7.25, today_earned_usd: 3.1904 });
      Object.assign(state.payouts, { available_usdc: 14.2318, paid_usdc: 7.25, history: [{ amount_usdc: 7.25, status: 'paid', tx_hash: `0x${'4b'.repeat(32)}` }] });
      const now = Date.now();
      en.feed = Array.from({ length: 7 }, (_, i) => ({
        id: 900 - i,
        model: state.offers[i % state.offers.length]?.model || 'anthropic/claude-opus-5.5',
        created_at: new Date(now - i * 97000).toISOString(),
        seller_earned_usd: Number((0.21 + (i % 3) * 0.047).toFixed(4)),
      }));
      render();
      return true;
    }
    if (e.target.closest('[data-preview-req]')) {
      Object.assign(state, { step: 7, previewMode: true });
      ensurePreviewOffers();
      // About $0.30 per request so the $1.00 withdrawal minimum is reachable.
      const earned = Number((0.25 + Math.random() * 0.1).toFixed(4));
      const en = state.earnings;
      en.recent_requests = Math.min(50, en.recent_requests + 1);
      en.available_usdc = Number((en.available_usdc + earned).toFixed(4));
      en.total_earned_usdc = Number(((Number(en.total_earned_usdc) || 0) + earned).toFixed(4));
      en.today_earned_usd = Number((en.today_earned_usd + earned).toFixed(4));
      state.payouts.available_usdc = en.available_usdc;
      en.feed = [{
        id: Date.now(),
        model: state.offers[0]?.model || 'anthropic/claude-opus-5.5',
        created_at: new Date().toISOString(),
        seller_earned_usd: earned,
      }, ...en.feed].slice(0, 7);
      render();
      return true;
    }
    return false;
  }

  function refreshProviderList() {
    const listEl = root.querySelector('[data-provider-list]');
    if (!listEl) return;
    listEl.innerHTML = renderProviderOptionsHTML();
    const search = root.querySelector('[data-input="provider-search"]');
    const activeOpt = listEl.querySelector('.earn-combo-opt.is-active');
    if (activeOpt) {
      search?.setAttribute('aria-activedescendant', activeOpt.id);
      activeOpt.scrollIntoView?.({ block: 'nearest' });
    } else {
      search?.removeAttribute('aria-activedescendant');
    }
  }

  function openProviderMenu() {
    if (state.discoverState === 'checking' || state.offers.length >= MAX_ACTIVE_OFFERS) return;
    state.providerMenuOpen = true;
    state.providerQuery = '';
    const { flat } = filterProviders(state.providers, '');
    state.providerActiveIdx = Math.max(0, flat.findIndex((p) => p.id === state.selectedProviderId));
    const btn = root.querySelector('#earn-provider');
    const panel = root.querySelector('[data-provider-panel]');
    const search = root.querySelector('[data-input="provider-search"]');
    if (btn) btn.setAttribute('aria-expanded', 'true');
    if (panel) panel.hidden = false;
    if (search) {
      search.value = '';
      search.setAttribute('aria-expanded', 'true');
    }
    refreshProviderList();
    search?.focus();
  }

  function closeProviderMenu(restoreFocus = false) {
    if (!state.providerMenuOpen) return;
    state.providerMenuOpen = false;
    state.providerQuery = '';
    state.providerActiveIdx = -1;
    const btn = root.querySelector('#earn-provider');
    const panel = root.querySelector('[data-provider-panel]');
    const search = root.querySelector('[data-input="provider-search"]');
    if (search) {
      search.setAttribute('aria-expanded', 'false');
      search.removeAttribute('aria-activedescendant');
    }
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (restoreFocus) btn.focus();
    }
    if (panel) panel.hidden = true;
  }

  function selectProviderOption(providerId) {
    if (!providerId) return;
    const prevKey = root.querySelector('#earn-api-key')?.value || '';
    const projectEl = root.querySelector('#earn-project');
    if (projectEl) state.project = projectEl.value.trim();
    const regionEl = root.querySelector('#earn-region');
    if (regionEl) state.region = regionEl.value;
    state.selectedProviderId = providerId;
    state.providerMenuOpen = false;
    state.providerQuery = '';
    state.providerActiveIdx = -1;
    const p = currentProvider();
    if (p.allowed_regions?.length && !p.allowed_regions.includes(state.region)) state.region = p.allowed_regions[0];
    render();
    const keyInp = root.querySelector('#earn-api-key');
    if (keyInp && prevKey) keyInp.value = prevKey;
    root.querySelector('#earn-provider')?.focus();
  }

  const onClick = async (e) => {
    unlockAudio();
    const provOpt = e.target.closest('[data-provider-option]');
    if (provOpt) { selectProviderOption(provOpt.dataset.providerOption); return; }
    if (state.providerMenuOpen && !e.target.closest('[data-provider-combo]')) closeProviderMenu(false);

    const jump = e.target.closest('[data-jump-step]');
    if (jump) { state.step = Number(jump.dataset.jumpStep); render(); return; }

    const destBtn = e.target.closest('[data-payout-dest]');
    if (destBtn) {
      state.payoutDestination = destBtn.dataset.payoutDest === 'credits' ? 'credits' : 'usdc';
      state.withdrawErrorCode = '';
      render();
      return;
    }

    const offerBtn = e.target.closest('[data-offer-action]');
    if (offerBtn) { await runOfferAction(offerBtn.dataset.offerAction, offerBtn.dataset.offerId); return; }

    // Preview controls exist only on preview hosts; ignore them anywhere else.
    if (localPreviewAvailable && previewClick(e)) return;

    if (e.target.matches('[data-modal-backdrop]')) { Object.assign(state, { showRemoveModal: false, removeTargetId: '' }); render(); return; }
    if (e.target.matches('[data-signin-backdrop]')) { closeSellerSignIn(); return; }

    const pickWallet = e.target.closest('[data-pick-wallet]');
    if (pickWallet) {
      if (!state.payoutLocked && state.bindStep === 'idle') await connectSelectedEvmWallet(pickWallet.dataset.pickWallet);
      return;
    }
    const signInPickWallet = e.target.closest('[data-signin-pick-wallet]');
    if (signInPickWallet) {
      if (state.signInStep === 'idle') await walletSignIn(signInPickWallet.dataset.signinPickWallet);
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl || actionEl.getAttribute('aria-disabled') === 'true') return;
    const action = actionEl.dataset.action;

    if (action === 'signin' || action === 'signin-again') {
      openSellerSignIn(action);
    } else if (action === 'signin-close') {
      closeSellerSignIn();
    } else if (action === 'close-signin-picker') {
      state.showSignInWalletPicker = false;
      render();
    } else if (action === 'signin-cancel') {
      signInAttempt += 1;
      Object.assign(state, { signInStep: 'idle', showSignInWalletPicker: false });
      render();
    } else if (action === 'signin-wallet') {
      await walletSignIn();
    } else if (action === 'signin-google') {
      trackEvent('earn_signin', { provider: 'google' });
      if (state.previewMode) {
        Object.assign(state, { showSignIn: false, signedIn: true });
        startTimer();
        markStepDone(1);
        state.step = 2;
        render();
        return;
      }
      startGoogleSignIn();
    } else if (action === 'signin-github') {
      trackEvent('earn_signin');
      if (state.previewMode) {
        Object.assign(state, { showSignIn: false, signedIn: true });
        startTimer();
        markStepDone(1);
        state.step = 2;
        render();
        return;
      }
      startGitHubSignIn();
    } else if (action === 'seller-signout') {
      // Revoke the key on the Gateway too; sign-out never waits for it.
      if (sellerSession?.key) void revokeSellerKey(sellerSession.key, API_BASE);
      endSellerSession();
      setAuthError('', '');
      toast?.('Signed out of selling on this tab.');
      render();
      root.querySelector('[data-action="signin"]')?.focus();
    } else if (action === 'retry-rate-card') {
      state.rateCardState = 'loading';
      render();
      await loadRateCard();
      if (!destroyed) render();
    } else if (action === 'toggle-sound') {
      const on = !soundEnabled();
      try { localStorage.setItem(SOUND_KEY, on ? 'on' : 'off'); } catch { /* noop */ }
      if (on) unlockAudio();
      syncSoundSlots({ focus: true });
    } else if (action === 'toggle-key-vis') {
      state.showKey = !state.showKey;
      const inp = root.querySelector('#earn-api-key');
      if (inp) inp.type = state.showKey ? 'text' : 'password';
      actionEl.textContent = state.showKey ? 'Hide' : 'Show';
    } else if (action === 'change-key') {
      ephemeralKey = '';
      Object.assign(state, { discoverState: 'idle', discoverErrorCode: '', step: 2 });
      render();
    } else if (action === 'to-step-2') {
      state.step = 2;
      render();
    } else if (action === 'to-step-3') {
      markStepDone(2);
      state.step = 3;
      render();
    } else if (action === 'to-step-4') {
      if (state.selectedModels.size === 0) return;
      trackEvent('pricing_configured', { discount: keyDiscount(), per_model: state.modelDiscounts.size });
      markStepDone(3);
      state.step = 4;
      state.bindTicket = currentBindTicket();
      render();
      void syncStep4Wallets();
    } else if (action === 'bind-signin') {
      if (!state.payoutLocked && state.bindStep === 'idle') startFreshSignIn('github');
    } else if (action === 'bind-signin-google') {
      if (!state.payoutLocked && state.bindStep === 'idle') startFreshSignIn('google');
    } else if (action === 'bind-signin-sametab') {
      if (!state.payoutLocked && state.bindStep === 'idle') startSameTabSignIn();
    } else if (action === 'cancel-bind') {
      cancelBindStep();
    } else if (action === 'close-wallet-picker') {
      discoveryAttempt += 1;
      state.showWalletPicker = false;
      state.pickerLoading = false;
      if (!state.walletAddress) {
        state.walletPickerDismissedShortcut = false;
        void syncStep4Wallets();
      }
      render();
    } else if (action === 'different-wallet') {
      if (!state.payoutLocked && state.bindStep === 'idle') await useDifferentWallet();
    } else if (action === 'connect-wallet') {
      if (!state.payoutLocked && state.bindStep === 'idle') await connectBaseWallet();
    } else if (action === 'sign-bind') {
      if (!state.payoutLocked && state.bindStep === 'idle') await signAndBindWallet();
    } else if (action === 'sign-bind-shortcut') {
      if (!state.payoutLocked && state.bindStep === 'idle') await signAndBindWallet({ useShortcut: true });
    } else if (action === 'back-to-payout') {
      state.step = 4;
      state.bindTicket = currentBindTicket();
      render();
      void syncStep4Wallets();
    } else if (action === 'go-live') {
      // Only a bound (signed and locked) wallet can go live.
      if (!state.payoutLocked || !isValidEvmAddress(state.payoutAddress)) return;
      markStepDone(4);
      await runLiveCheckAndCreateOffers();
    } else if (action === 'retry-live-check' && !state.payoutLocked) {
      // Go live needs a locked wallet; a retry cannot succeed without one.
      state.step = 4;
      state.bindTicket = currentBindTicket();
      render();
    } else if (action === 'retry-live-check') {
      await runLiveCheckAndCreateOffers();
    } else if (action === 'to-step-7') {
      markStepDone(6);
      state.step = 7;
      render();
      await refreshLiveDashboard();
    } else if (action === 'toggle-health-log') {
      state.showHealthLog = !state.showHealthLog;
      render();
    } else if (action === 'withdraw') {
      if (canWithdraw(state.payouts) && !sellerAccountStatus(state.earnings).frozen) await triggerWithdraw();
    } else if (action === 'convert-credits') {
      if (canConvertCredits(state.payouts, { frozen: sellerAccountStatus(state.earnings).frozen, walletOnly: Boolean(sessionWallet()) })) await triggerConvertCredits();
    } else if (action === 'edit-price') {
      state.step = 3;
      render();
    } else if (action === 'add-offer') {
      if (state.offers.length >= MAX_ACTIVE_OFFERS) return;
      Object.assign(state, { discoverState: 'idle', step: 2 });
      render();
    } else if (action === 'open-remove-modal') {
      state.removeTargetId = actionEl.dataset.offerId || '';
      state.showRemoveModal = Boolean(state.removeTargetId);
      render();
    } else if (action === 'toggle-provider-menu') {
      if (state.providerMenuOpen) closeProviderMenu(true);
      else openProviderMenu();
    } else if (action === 'close-modal') {
      Object.assign(state, { showRemoveModal: false, removeTargetId: '' });
      render();
    }
  };

  const onChange = (e) => {
    const t = e.target;
    if (t.matches('[data-input="region"]')) {
      state.region = t.value;
    } else if (t.matches('[data-input="project"]')) {
      state.project = t.value.trim();
    } else if (t.matches('[data-input="ack-provider-terms"], [data-input="ack-persists-state"]')) {
      // Update in place so a typed key is not wiped by a re-render.
      if (t.dataset.input === 'ack-provider-terms') state.ackProviderTerms = t.checked;
      else state.ackPersistsState = t.checked;
      const blocked = !acksGiven() || state.discoverState === 'checking' || state.offers.length >= MAX_ACTIVE_OFFERS;
      root.querySelector('[data-btn="discover"]')?.setAttribute('aria-disabled', String(blocked));
      const reason = root.querySelector('[data-reason="acks"]');
      if (reason) reason.hidden = acksGiven();
    } else if (t.matches('[data-input="match-best"]')) {
      if (t.checked) {
        const b = pricingBounds();
        const models = state.discoveredModels.length > 0 ? state.discoveredModels : (currentProvider().supported_models || []);
        let applied = 0;
        for (const m of models) {
          const mkt = marketBestDiscount(state.marketSummary, m.model_id, b);
          if (mkt.bestDiscount !== null) {
            setModelDiscount(m.model_id, mkt.bestDiscount);
            applied += 1;
          }
        }
        state.matchBest = applied > 0;
        t.checked = state.matchBest;
        render();
      } else {
        state.matchBest = false;
      }
    } else if (t.matches('[data-input="discount"]')) {
      if (state.matchBest) {
        state.matchBest = false;
        const mb = root.querySelector('[data-input="match-best"]');
        if (mb) mb.checked = false;
      }
      setKeyDiscount(clampDiscount(t.value, pricingBounds(), keyDiscount()));
      t.value = String(keyDiscount());
    } else if (t.matches('[data-model-discount]')) {
      if (state.matchBest) {
        state.matchBest = false;
        const mb = root.querySelector('[data-input="match-best"]');
        if (mb) mb.checked = false;
      }
      setModelDiscount(t.dataset.modelDiscount, clampDiscount(t.value, pricingBounds(), modelDiscount(t.dataset.modelDiscount)));
      t.value = String(modelDiscount(t.dataset.modelDiscount));
    } else if (t.matches('[data-offer-discount-input]')) {
      t.value = String(clampDiscount(t.value, pricingBounds(), pricingBounds().def));
    } else if (t.matches('[data-input="cap"]')) {
      state.capDailyUSD = Math.min(1000000, Math.max(0, Number(t.value) || 0));
    } else if (t.matches('[data-toggle-model]')) {
      if (t.checked && isPriced(t.dataset.toggleModel)) state.selectedModels.add(t.dataset.toggleModel);
      else state.selectedModels.delete(t.dataset.toggleModel);
      render();
    }
  };

  // Discount edits update the exact payout cells in place, so focus stays
  // in the field; blur (change) clamps the value to the allowed range.
  function refreshPriceCells() {
    root.querySelectorAll('[data-seller-cell]').forEach((td) => { td.textContent = rateCells(td.dataset.sellerCell).seller; });
  }

  function setKeyDiscount(d) {
    state.discountPct = d;
    for (const [m, v] of [...state.modelDiscounts]) if (v === d) state.modelDiscounts.delete(m);
    root.querySelectorAll('[data-model-discount]').forEach((inp) => {
      if (!state.modelDiscounts.has(inp.dataset.modelDiscount) && document.activeElement !== inp) inp.value = String(d);
    });
    refreshPriceCells();
  }

  function setModelDiscount(modelId, d) {
    if (d === keyDiscount()) state.modelDiscounts.delete(modelId);
    else state.modelDiscounts.set(modelId, d);
    refreshPriceCells();
  }

  const onInput = (e) => {
    const t = e.target;
    if (t.matches('[data-input="provider-search"]')) {
      state.providerQuery = t.value;
      state.providerActiveIdx = 0;
      refreshProviderList();
      return;
    }
    const b = pricingBounds();
    const n = Number(t.value);
    const valid = t.value.trim() !== '' && Number.isInteger(n) && n >= b.min && n <= b.max;
    if (t.matches('[data-input="discount"]')) {
      if (valid) setKeyDiscount(n);
    } else if (t.matches('[data-model-discount]')) {
      if (valid) setModelDiscount(t.dataset.modelDiscount, n);
    }
  };

  const onSubmit = async (e) => {
    const form = e.target.closest('[data-form="discover"]');
    if (!form) return;
    e.preventDefault();
    if (LISTINGS_CLOSED) return;
    if (!acksGiven() || state.discoverState === 'checking' || state.offers.length >= MAX_ACTIVE_OFFERS) return;
    const inp = form.querySelector('#earn-api-key');
    const rawKey = inp ? inp.value : '';
    // Canary safety: clear the key from the DOM the moment it is submitted.
    if (inp) inp.value = '';
    if (!rawKey.trim()) {
      Object.assign(state, { discoverState: 'rejected', discoverErrorCode: 'invalid_key', discoverErrorMessage: errorMessage('invalid_key') });
      render();
      return;
    }
    await runDiscover(rawKey);
  };

  const onKeyDown = (e) => {
    if (state.showSignIn) {
      if (e.key === 'Escape') { e.preventDefault(); closeSellerSignIn(); return; }
      if (e.key === 'Tab') {
        // Keep Tab inside the dialog.
        const items = [...root.querySelectorAll('.earn-signin button, .earn-signin summary, .earn-signin a[href]')];
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
      return;
    }
    if (state.providerMenuOpen) {
      if (e.key === 'Escape') { e.preventDefault(); closeProviderMenu(true); return; }
      const inCombo = Boolean(e.target?.closest?.('[data-provider-combo]'));
      if (inCombo) {
        const { flat } = filterProviders(state.providers, state.providerQuery);
        if (e.key === 'ArrowDown' && flat.length > 0) {
          e.preventDefault();
          state.providerActiveIdx = (state.providerActiveIdx + 1) % flat.length;
          refreshProviderList();
          return;
        }
        if (e.key === 'ArrowUp' && flat.length > 0) {
          e.preventDefault();
          state.providerActiveIdx = state.providerActiveIdx <= 0 ? flat.length - 1 : state.providerActiveIdx - 1;
          refreshProviderList();
          return;
        }
        if (e.key === 'Enter' && e.target?.matches?.('[data-input="provider-search"]')) {
          e.preventDefault();
          if (flat.length > 0) {
            const picked = flat[Math.max(0, state.providerActiveIdx)];
            if (picked) selectProviderOption(picked.id);
          }
          return;
        }
      }
    }
    if (e.key === 'Escape' && state.showRemoveModal) {
      Object.assign(state, { showRemoveModal: false, removeTargetId: '' });
      render();
    }
  };

  // Prevent focusout from hiding the panel before click/tap lands on Safari/iOS
  // (where tapping a button can blur the search input with relatedTarget === null).
  let comboCloseTimer = null;
  const onPointerDown = (e) => {
    if (state.providerMenuOpen && e.target?.closest?.('[data-provider-option]')) {
      clearTimeout(comboCloseTimer);
      e.preventDefault();
    }
  };

  const onFocusOut = (e) => {
    if (!state.providerMenuOpen) return;
    if (!e.target?.closest?.('[data-provider-combo]')) return;
    if (e.relatedTarget?.closest?.('[data-provider-combo]')) return;
    clearTimeout(comboCloseTimer);
    comboCloseTimer = setTimeout(() => {
      if (destroyed || !state.providerMenuOpen) return;
      if (root.querySelector('[data-provider-combo]')?.contains(document.activeElement)) return;
      closeProviderMenu(false);
    }, 120);
  };

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('input', onInput);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('mousedown', onPointerDown);
  root.addEventListener('focusout', onFocusOut);
  window.addEventListener('keydown', onKeyDown);
  let layoutQuery = null;
  const onLayoutChange = () => syncSoundSlots();
  try {
    layoutQuery = window.matchMedia(MOBILE_LAYOUT_QUERY);
    layoutQuery.addEventListener('change', onLayoutChange);
  } catch { layoutQuery = null; }

  timerInterval = setInterval(updateTimerDOM, 1000);
  pollInterval = setInterval(() => {
    if (state.step === 7 && !state.previewMode) refreshLiveDashboard();
  }, 10000);

  render();
  loadInitialData();

  return () => {
    destroyed = true;
    ephemeralKey = '';
    try { bindChannel?.close(); } catch { /* noop */ }
    stopSignInTimer();
    setSelectedEvmProvider(null);
    clearInterval(timerInterval);
    clearInterval(pollInterval);
    clearTimeout(autoJumpTimeout);
    clearTimeout(comboCloseTimer);
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    root.removeEventListener('input', onInput);
    root.removeEventListener('submit', onSubmit);
    root.removeEventListener('pointerdown', onPointerDown);
    root.removeEventListener('mousedown', onPointerDown);
    root.removeEventListener('focusout', onFocusOut);
    window.removeEventListener('keydown', onKeyDown);
    try { layoutQuery?.removeEventListener('change', onLayoutChange); } catch { /* noop */ }
  };
}
