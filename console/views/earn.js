import { authMode, loadKey } from '../api.js';
import { startGitHubSignIn } from '../auth.js';
import {
  BUYBACK_FACTOR,
  MAX_ACTIVE_OFFERS,
  MAX_COST_MULTIPLIER,
  MIN_COST_MULTIPLIER,
  OFFER_STATUS,
  errorMessage,
  formatCashUSDC,
  formatUSD,
  isAuthErrorCode,
  isPreviewHostname,
  isValidEvmAddress,
  offerActions,
  offerStatusLabel,
  payoutFactor,
  performOfferAction,
  readApiError,
  sellerPayoutPerM,
  sharePctLabel,
  summarizeOffers,
} from './earn-helpers.mjs';

export const title = 'Earn';

const API_BASE = '/api/mp/v1/seller';
const RATE_CARD_URL = '/api/mp/v1/rate-card';
const RATE_CARD_FALLBACK_URL = 'https://api.malibu.tech/v1/rate-card';
const TIMER_KEY = 'malibu.earn.started_at';
const STEPS = [
  { id: 1, label: 'Sign in' },
  { id: 2, label: 'Add your key' },
  { id: 3, label: 'Set your price' },
  { id: 4, label: 'Payout address' },
  { id: 5, label: 'Live check' },
  { id: 6, label: 'Ready to earn' },
  { id: 7, label: 'Live' },
];

const PREVIEW_PROVIDERS = [
  {
    id: 'openai', name: 'OpenAI', category: 'direct_lab', base_url: 'https://api.openai.com/v1', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'gpt-6.2-astra', upstream_model_id: 'gpt-6.2-astra', display_name: 'GPT-6.2 Astra' },
      { model_id: 'openai/gpt-oss-120b', upstream_model_id: 'gpt-oss-120b', display_name: 'GPT-OSS 120B' },
      { model_id: 'openai/gpt-oss-20b', upstream_model_id: 'gpt-oss-20b', display_name: 'GPT-OSS 20B' },
    ],
  },
  {
    id: 'google_ai_studio', name: 'Google AI Studio', category: 'direct_lab', base_url: 'https://generativelanguage.googleapis.com/v1beta/openai', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'gemini-4-neon', upstream_model_id: 'gemini-4-neon', display_name: 'Gemini 4 Neon' },
      { model_id: 'gemma-4-26b-a4b-it', upstream_model_id: 'gemma-4-26b-a4b-it', display_name: 'Gemma 4 26B' },
    ],
  },
  {
    id: 'moonshot', name: 'Moonshot', category: 'direct_lab', base_url: 'https://api.moonshot.ai/v1', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'moonshotai/kimi-k3', upstream_model_id: 'kimi-k3', display_name: 'Kimi K3' },
      { model_id: 'moonshotai/kimi-k3.1-pro', upstream_model_id: 'kimi-k3.1-pro', display_name: 'Kimi K3.1 Pro' },
    ],
  },
  {
    id: 'zai', name: 'Z.ai', category: 'direct_lab', base_url: 'https://api.z.ai/api/paas/v4', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'z-ai/glm-5.3', upstream_model_id: 'glm-5.3', display_name: 'GLM-5.3' },
      { model_id: 'z-ai/glm-5.2', upstream_model_id: 'glm-5.2', display_name: 'GLM-5.2' },
      { model_id: 'zai-org/glm-5.3-flash', upstream_model_id: 'glm-5.3-flash', display_name: 'GLM-5.3 Flash' },
    ],
  },
  {
    id: 'aws_bedrock_mantle', name: 'AWS Bedrock Mantle', category: 'surplus_quota', base_url: 'https://bedrock-mantle.us-east-1.api.aws/v1', route_kind: 'openai', live_routing_supported: true,
    requires_region: true, allowed_regions: ['us-east-1', 'us-west-2', 'eu-west-1', 'eu-central-1', 'ap-northeast-1'],
    supported_models: [
      { model_id: 'anthropic/claude-fable-5.2', upstream_model_id: 'anthropic.claude-fable-5-2-v1', display_name: 'Claude Fable 5.2' },
      { model_id: 'anthropic/claude-opus-5.5', upstream_model_id: 'anthropic.claude-opus-5-5-v1', display_name: 'Claude Opus 5.5' },
      { model_id: 'anthropic/claude-sonnet-5.5', upstream_model_id: 'anthropic.claude-sonnet-5-5-v1', display_name: 'Claude Sonnet 5.5' },
      { model_id: 'deepseek/deepseek-v4-pro-0813', upstream_model_id: 'deepseek.v4-pro-v1', display_name: 'DeepSeek V4 Pro' },
    ],
  },
  {
    id: 'gcp_vertex', name: 'GCP Vertex', category: 'surplus_quota', base_url: 'https://us-central1-aiplatform.googleapis.com/v1beta1/projects/{project}/locations/us-central1/endpoints/openapi', route_kind: 'openai', live_routing_supported: true,
    requires_region: true, requires_project: true, allowed_regions: ['us-central1', 'us-east4', 'europe-west4', 'asia-northeast1'],
    supported_models: [
      { model_id: 'gemini-4-neon', upstream_model_id: 'google/gemini-4-neon', display_name: 'Gemini 4 Neon' },
      { model_id: 'anthropic/claude-opus-5.5', upstream_model_id: 'anthropic/claude-opus-5-5', display_name: 'Claude Opus 5.5' },
      { model_id: 'anthropic/claude-sonnet-5.5', upstream_model_id: 'anthropic/claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' },
    ],
  },
  {
    id: 'zai_coding_plan', name: 'Z.ai Coding Plan', category: 'surplus_quota', base_url: 'https://api.z.ai/api/coding/paas/v4', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'z-ai/glm-5.3', upstream_model_id: 'glm-5.3', display_name: 'GLM-5.3' },
      { model_id: 'z-ai/glm-5.2', upstream_model_id: 'glm-5.2', display_name: 'GLM-5.2' },
      { model_id: 'zai-org/glm-5.3-flash', upstream_model_id: 'glm-5.3-flash', display_name: 'GLM-5.3 Flash' },
    ],
  },
  {
    id: 'venice', name: 'Venice AI', category: 'surplus_quota', base_url: 'https://api.venice.ai/api/v1', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'cognitivecomputations/dolphin-mistral-24b-venice-edition', upstream_model_id: 'dolphin-mistral-24b-venice-edition', display_name: 'Dolphin Mistral 24B Venice' },
      { model_id: 'deepseek/deepseek-v4-pro-0813', upstream_model_id: 'deepseek-v4-pro-0813', display_name: 'DeepSeek V4 Pro' },
      { model_id: 'qwen3.6-27b', upstream_model_id: 'qwen3.6-27b', display_name: 'Qwen3.6 27B' },
    ],
  },
  {
    id: 'openrouter', name: 'OpenRouter', category: 'surplus_quota', base_url: 'https://openrouter.ai/api/v1', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'anthropic/claude-opus-5.5', upstream_model_id: 'anthropic/claude-opus-5.5', display_name: 'Claude Opus 5.5' },
      { model_id: 'anthropic/claude-sonnet-5.5', upstream_model_id: 'anthropic/claude-sonnet-5.5', display_name: 'Claude Sonnet 5.5' },
      { model_id: 'gpt-6.2-astra', upstream_model_id: 'openai/gpt-6.2-astra', display_name: 'GPT-6.2 Astra' },
      { model_id: 'gemini-4-neon', upstream_model_id: 'google/gemini-4-neon', display_name: 'Gemini 4 Neon' },
      { model_id: 'deepseek/deepseek-v4-pro-0813', upstream_model_id: 'deepseek/deepseek-v4-pro-0813', display_name: 'DeepSeek V4 Pro' },
    ],
  },
  {
    id: 'together', name: 'Together', category: 'surplus_quota', base_url: 'https://api.together.xyz/v1', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'deepseek/deepseek-v4-pro-0813', upstream_model_id: 'deepseek-ai/DeepSeek-V4-Pro-0813', display_name: 'DeepSeek V4 Pro' },
      { model_id: 'qwen3.6-27b', upstream_model_id: 'Qwen/Qwen3.6-27B-Instruct', display_name: 'Qwen3.6 27B' },
    ],
  },
  {
    id: 'fireworks', name: 'Fireworks', category: 'surplus_quota', base_url: 'https://api.fireworks.ai/inference/v1', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'moonshotai/kimi-k3.1-pro', upstream_model_id: 'accounts/fireworks/models/kimi-k3p1-pro', display_name: 'Kimi K3.1 Pro' },
      { model_id: 'deepseek/deepseek-v4-flash', upstream_model_id: 'accounts/fireworks/models/deepseek-v4-flash', display_name: 'DeepSeek V4 Flash' },
    ],
  },
  {
    id: 'deepseek', name: 'DeepSeek', category: 'surplus_quota', base_url: 'https://api.deepseek.com/v1', route_kind: 'openai', live_routing_supported: true,
    supported_models: [
      { model_id: 'deepseek/deepseek-v4-pro-0813', upstream_model_id: 'deepseek-chat', display_name: 'DeepSeek V4 Pro' },
      { model_id: 'deepseek/deepseek-v4-flash', upstream_model_id: 'deepseek-v4-flash', display_name: 'DeepSeek V4 Flash' },
      { model_id: 'deepseek/deepseek-v4.1-flash', upstream_model_id: 'deepseek-v4.1-flash', display_name: 'DeepSeek V4.1 Flash' },
    ],
  },
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function isPreviewHost() {
  return isPreviewHostname(location.hostname);
}

function formatTimer(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

// --- Celebratory Confetti Burst (pure Canvas, zero dependencies) ---
function launchMalibuConfetti() {
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
  } catch { /* noop */ }

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;';
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);
  ctx.scale(dpr, dpr);

  const palette = ['#FFC629', '#F76B57', '#60AB9A', '#4BB8D0', '#FAFBFF'];
  const particles = [];

  const spawnBurst = (originX, originY, angleMin, angleMax, speedMin, speedMax, count) => {
    for (let i = 0; i < count; i++) {
      const angle = angleMin + Math.random() * (angleMax - angleMin);
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const isSparkle = Math.random() < 0.28;
      particles.push({
        x: originX + (Math.random() - 0.5) * 28,
        y: originY + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        w: isSparkle ? 5 + Math.random() * 4 : 6 + Math.random() * 6,
        h: isSparkle ? 5 + Math.random() * 4 : 10 + Math.random() * 8,
        color: palette[Math.floor(Math.random() * palette.length)],
        sparkle: isSparkle,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.24,
        tilt: Math.random() * Math.PI * 2,
        vTilt: 0.08 + Math.random() * 0.14,
        gravity: 0.22 + Math.random() * 0.10,
        drag: 0.986,
      });
    }
  };

  // Dual lower-corner cannons (~80) + top shower (~30) = ~110 particles
  spawnBurst(width * 0.06, height * 0.96, -Math.PI * 0.44, -Math.PI * 0.16, 11, 20, 40);
  spawnBurst(width * 0.94, height * 0.96, -Math.PI * 0.84, -Math.PI * 0.56, 11, 20, 40);
  for (let i = 0; i < 30; i++) {
    const isSparkle = Math.random() < 0.35;
    particles.push({
      x: Math.random() * width,
      y: -16 - Math.random() * 80,
      vx: (Math.random() - 0.5) * 3.2,
      vy: 2.2 + Math.random() * 3.8,
      w: isSparkle ? 5 + Math.random() * 4 : 6 + Math.random() * 5,
      h: isSparkle ? 5 + Math.random() * 4 : 10 + Math.random() * 7,
      color: palette[Math.floor(Math.random() * palette.length)],
      sparkle: isSparkle,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 0.18,
      tilt: Math.random() * Math.PI * 2,
      vTilt: 0.07 + Math.random() * 0.12,
      gravity: 0.09 + Math.random() * 0.06,
      drag: 0.994,
    });
  }

  const durationMs = 3200;
  const startTime = performance.now();

  const tick = (now) => {
    const elapsed = now - startTime;
    if (elapsed >= durationMs) {
      canvas.remove();
      return;
    }
    const alpha = elapsed > 2300 ? Math.max(0, 1 - (elapsed - 2300) / 900) : 1;
    ctx.clearRect(0, 0, width, height);
    ctx.globalAlpha = alpha;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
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
      if (p.sparkle) {
        const s = p.w * (0.65 + 0.35 * Math.abs(Math.cos(p.tilt)));
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.35, -s * 0.35);
        ctx.lineTo(s, 0);
        ctx.lineTo(s * 0.35, s * 0.35);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.35, s * 0.35);
        ctx.lineTo(-s, 0);
        ctx.lineTo(-s * 0.35, -s * 0.35);
        ctx.closePath();
        ctx.fill();
      } else {
        const scaleY = Math.max(0.18, Math.abs(Math.cos(p.tilt)));
        ctx.scale(1, scaleY);
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      }
      ctx.restore();
    }
    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

function shortAddr(addr) {
  const s = String(addr || '').trim();
  if (s.length < 12) return s;
  return `${s.slice(0, 6)}…${s.slice(-4)}`;
}

function trackEvent(name, props = {}) {
  // Never include key material or wallet addresses in analytics payloads.
  try {
    window.dispatchEvent(new CustomEvent('malibu:analytics', { detail: { event: name, ...props } }));
  } catch { /* noop */ }
}

function ensureStyles() {
  if (document.getElementById('malibu-earn-styles')) return;
  const style = document.createElement('style');
  style.id = 'malibu-earn-styles';
  style.textContent = `
    .earn-shell {
      --earn-bg: var(--ocean-night, #143A45);
      --earn-card: var(--ocean-night-deep, #0C3A45);
      --earn-coral: var(--sunset-coral, #F76B57);
      --earn-coral-hover: var(--sunset-coral-hover, #FF836F);
      --earn-gold: var(--malibu-gold, #FFC629);
      --earn-seafoam: var(--seafoam-teal, #60AB9A);
      --earn-ink: var(--ink-blue, #101D29);
      --earn-white: var(--ice-white, #FAFBFF);
      --earn-white-82: var(--ice-white-82, rgba(250, 251, 255, 0.82));
      --earn-white-72: rgba(250, 251, 255, 0.76);
      --earn-white-18: var(--ice-white-18, rgba(250, 251, 255, 0.18));
      --earn-white-12: var(--ice-white-12, rgba(250, 251, 255, 0.12));
      font-family: 'Hanken Grotesk', system-ui, sans-serif;
      color: var(--earn-white);
      max-width: 1080px;
      margin: 0 auto;
    }
    .earn-mono {
      font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
      font-variant-numeric: tabular-nums;
    }
    .earn-layout {
      display: grid;
      grid-template-columns: 280px minmax(0, 760px);
      gap: 28px;
      align-items: start;
    }
    .earn-rail {
      background: var(--earn-card);
      border: 1px solid var(--earn-white-12);
      border-radius: 24px;
      padding: 24px 20px;
      position: sticky;
      top: 16px;
    }
    .earn-rail-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 20px;
    }
    .earn-timer-val {
      font-size: 44px;
      line-height: 1.05;
      font-weight: 600;
      color: var(--earn-gold);
      margin: 0 0 8px;
    }
    .earn-timer-caption {
      font-size: 13px;
      color: var(--earn-white-72);
      margin: 0 0 10px;
    }
    .earn-timer-bar {
      height: 3px;
      width: 100%;
      background: var(--earn-white-12);
      border-radius: 999px;
      overflow: hidden;
      margin-bottom: 22px;
    }
    .earn-timer-bar > span {
      display: block;
      height: 100%;
      background: var(--earn-gold);
      transition: width 0.4s linear;
    }
    .earn-steps {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .earn-step-btn {
      width: 100%;
      min-height: 44px;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 12px;
      border-radius: 12px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--earn-white-72);
      font-size: 14px;
      font-weight: 500;
      text-align: left;
      cursor: default;
    }
    .earn-step-btn.is-done {
      color: var(--earn-white);
      cursor: pointer;
    }
    .earn-step-btn.is-done:hover {
      background: rgba(250, 251, 255, 0.05);
    }
    .earn-step-btn.is-current {
      color: var(--earn-white);
      background: rgba(247, 107, 87, 0.14);
      border-color: rgba(247, 107, 87, 0.35);
    }
    .earn-step-dot {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 600;
      flex-shrink: 0;
      background: rgba(250, 251, 255, 0.1);
      color: var(--earn-white-82);
    }
    .earn-step-btn.is-current .earn-step-dot {
      background: var(--earn-coral);
      color: var(--earn-ink);
    }
    .earn-step-btn.is-done .earn-step-dot {
      background: var(--earn-seafoam);
      color: var(--earn-ink);
    }
    .earn-step-ts {
      margin-left: auto;
      font-size: 12px;
      color: var(--earn-white-72);
    }
    .earn-mobile-head {
      display: none;
    }
    .earn-card {
      background: var(--earn-card);
      border: 1px solid var(--earn-white-12);
      border-radius: 24px;
      padding: 40px;
      max-width: 760px;
      animation: earnStepIn 300ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    @keyframes earnStepIn {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .earn-h1, .earn-h2 {
      font-weight: 600;
      letter-spacing: -0.02em;
      margin: 0 0 12px;
      color: var(--earn-white);
    }
    .earn-h1 { font-size: 32px; line-height: 1.15; }
    .earn-h2 { font-size: 26px; line-height: 1.2; }
    .earn-body {
      font-size: 15px;
      line-height: 1.55;
      color: var(--earn-white-82);
      margin: 0 0 24px;
    }
    .earn-field {
      margin-bottom: 20px;
    }
    .earn-label {
      display: block;
      font-size: 14px;
      font-weight: 500;
      color: var(--earn-white);
      margin-bottom: 8px;
    }
    .earn-help {
      font-size: 13px;
      color: var(--earn-white-72);
      margin-top: 6px;
    }
    .earn-input, .earn-select {
      width: 100%;
      min-height: 46px;
      padding: 10px 14px;
      border-radius: 12px;
      border: 1px solid var(--earn-white-18);
      background: #143A45;
      color: var(--earn-white);
      font-size: 14px;
      box-sizing: border-box;
    }
    .earn-input:focus-visible, .earn-select:focus-visible,
    .earn-btn:focus-visible, .earn-btn-ghost:focus-visible,
    .earn-step-btn:focus-visible, .earn-toggle-btn:focus-visible,
    .earn-checkbox input:focus-visible {
      outline: 2px solid var(--earn-coral);
      outline-offset: 1px;
    }
    .earn-input-row {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .earn-checkbox {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      font-size: 14px;
      line-height: 1.45;
      color: var(--earn-white-82);
      margin: 20px 0 24px;
      cursor: pointer;
    }
    .earn-checkbox input {
      width: 20px;
      height: 20px;
      margin-top: 2px;
      accent-color: var(--earn-coral);
      flex-shrink: 0;
    }
    .earn-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      margin-top: 24px;
    }
    .earn-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 48px;
      padding: 0 26px;
      border-radius: 9999px;
      border: none;
      background: var(--earn-coral);
      color: var(--earn-ink);
      font-family: inherit;
      font-size: 15px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
    }
    .earn-btn:hover:not([aria-disabled="true"]) {
      background: var(--earn-coral-hover);
    }
    .earn-btn[aria-disabled="true"], .earn-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .earn-btn-ghost {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 0 18px;
      border-radius: 9999px;
      border: 1px solid var(--earn-white-18);
      background: transparent;
      color: var(--earn-white);
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      text-decoration: none;
    }
    .earn-btn-ghost:hover:not(:disabled) {
      background: rgba(250, 251, 255, 0.08);
    }
    .earn-disabled-reason {
      font-size: 13px;
      color: var(--earn-white-72);
    }
    .earn-chip {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 10px 16px;
      border-radius: 14px;
      border: 1px solid var(--earn-seafoam);
      background: rgba(96, 171, 154, 0.12);
      color: var(--earn-white);
      font-size: 14px;
    }
    .earn-error-box {
      padding: 16px 18px;
      border-radius: 14px;
      border: 1px solid rgba(247, 107, 87, 0.55);
      background: rgba(247, 107, 87, 0.12);
      color: var(--earn-white);
      margin: 18px 0;
    }
    .earn-error-box strong { color: #FFB3A6; display: block; margin-bottom: 4px; }
    .earn-mode-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .earn-mode-card {
      padding: 16px;
      border-radius: 16px;
      border: 1px solid var(--earn-white-18);
      background: #143A45;
      color: var(--earn-white);
      text-align: left;
      cursor: pointer;
      min-height: 44px;
    }
    .earn-mode-card.is-selected {
      border-color: var(--earn-coral);
      background: rgba(247, 107, 87, 0.14);
    }
    .earn-mode-card strong { display: block; font-size: 15px; margin-bottom: 6px; }
    .earn-mode-card span { font-size: 13px; color: var(--earn-white-82); line-height: 1.45; display: block; }
    .earn-table {
      width: 100%;
      border-collapse: collapse;
      margin: 16px 0 10px;
      font-size: 14px;
    }
    .earn-table th {
      text-align: left;
      font-weight: 500;
      color: var(--earn-white-72);
      padding: 10px 8px;
      border-bottom: 1px solid var(--earn-white-12);
    }
    .earn-table td {
      padding: 12px 8px;
      border-bottom: 1px solid rgba(250, 251, 255, 0.08);
    }
    .earn-money {
      color: var(--earn-gold);
    }
    .earn-check-pop {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: var(--earn-seafoam);
      color: var(--earn-ink);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 28px;
      font-weight: 700;
      margin-bottom: 16px;
      animation: earnCheckPop 600ms ease-out;
    }
    @keyframes earnCheckPop {
      0% { transform: scale(0.6); }
      65% { transform: scale(1.06); }
      100% { transform: scale(1); }
    }
    .earn-live-total {
      font-size: 56px;
      line-height: 1.05;
      font-weight: 600;
      color: var(--earn-gold);
      margin: 12px 0 8px;
    }
    .earn-status-line {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      font-weight: 500;
    }
    .earn-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      display: inline-block;
    }
    .earn-dot.seafoam { background: var(--earn-seafoam); }
    .earn-dot.coral { background: var(--earn-coral); }
    .earn-dot.muted { background: rgba(250, 251, 255, 0.45); }
    .earn-subcard {
      background: #143A45;
      border: 1px solid var(--earn-white-12);
      border-radius: 16px;
      padding: 20px;
      margin-top: 20px;
    }
    .earn-feed {
      list-style: none;
      margin: 12px 0 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .earn-feed-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      border-radius: 10px;
      background: rgba(12, 58, 69, 0.75);
      border: 1px solid rgba(250, 251, 255, 0.08);
      font-size: 13px;
      animation: earnRowIn 250ms cubic-bezier(0.23, 1, 0.32, 1);
    }
    @keyframes earnRowIn {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .earn-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(16, 29, 41, 0.72);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      z-index: 9999;
    }
    .earn-modal {
      background: var(--earn-card);
      border: 1px solid var(--earn-white-18);
      border-radius: 20px;
      padding: 28px;
      max-width: 440px;
      width: 100%;
    }
    .earn-cash-cell {
      color: var(--earn-gold);
      font-weight: 600;
    }
    .earn-preview-banner {
      margin: 0 0 16px;
      padding: 12px 16px;
      border-radius: 14px;
      border: 1px solid rgba(255, 198, 41, 0.6);
      background: rgba(255, 198, 41, 0.12);
      color: var(--earn-white);
      font-size: 14px;
      line-height: 1.45;
    }
    .earn-preview-banner strong { color: var(--earn-gold); }
    .earn-offer-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .earn-offer-row {
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid var(--earn-white-12);
      background: rgba(250, 251, 255, 0.03);
    }
    .earn-offer-main {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 14px;
    }
    .earn-offer-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-top: 10px;
    }
    .earn-offer-row .earn-error-box { margin: 10px 0 0; }
    .earn-range {
      width: 100%;
      max-width: 420px;
      accent-color: var(--earn-coral);
    }
    .earn-preview-bar {
      margin-top: 24px;
      padding: 14px 18px;
      border-radius: 16px;
      border: 1px dashed rgba(255, 198, 41, 0.45);
      background: rgba(12, 58, 69, 0.7);
      font-size: 13px;
    }
    .earn-preview-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
    }
    .earn-preview-controls button {
      min-height: 36px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--earn-white-18);
      background: #143A45;
      color: var(--earn-white);
      font-size: 12px;
      cursor: pointer;
    }
    @media (max-width: 1023px) {
      .earn-layout {
        grid-template-columns: 1fr;
        gap: 16px;
      }
      .earn-rail { display: none; }
      .earn-mobile-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        background: var(--earn-card);
        border: 1px solid var(--earn-white-12);
        border-radius: 16px;
        padding: 14px 18px;
      }
      .earn-card {
        padding: 20px;
        max-width: 100%;
      }
      .earn-mode-grid {
        grid-template-columns: 1fr;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .earn-card, .earn-check-pop, .earn-feed-row {
        animation: none !important;
      }
      .earn-shell *, .earn-shell *::before, .earn-shell *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
      }
      .earn-timer-bar > span {
        transition: none !important;
      }
    }
  `;
  document.head.appendChild(style);
}

export function mount(root, { openSignIn, toast }) {
  ensureStyles();
  trackEvent('earn_view');

  const params = new URLSearchParams(location.search);
  // Simulated data only on local and Vercel preview hosts; never on malibu.tech.
  const localPreviewAvailable = isPreviewHost();
  const signedInInitial = authMode() === 'key' || (localPreviewAvailable && params.get('signed_in') !== '0');

  let startedAt = null;
  try {
    const saved = sessionStorage.getItem(TIMER_KEY);
    if (saved) startedAt = Number(saved);
  } catch { /* noop */ }
  if (signedInInitial && !startedAt) {
    startedAt = Date.now();
    try { sessionStorage.setItem(TIMER_KEY, String(startedAt)); } catch { /* noop */ }
  }

  // Ephemeral in-memory key reference ONLY during onboarding steps 2 -> 5; never written to storage or DOM after submit.
  let ephemeralKey = '';

  const state = {
    previewMode: localPreviewAvailable && authMode() !== 'key',
    signedIn: signedInInitial,
    step: signedInInitial ? 2 : 1,
    completedSteps: signedInInitial ? { 1: '0:00' } : {},
    liveInText: '',
    providers: localPreviewAvailable ? PREVIEW_PROVIDERS : [],
    providersLoaded: false,
    selectedProviderId: localPreviewAvailable ? 'aws_bedrock_mantle' : '',
    region: 'us-east-1',
    project: '',
    showKey: false,
    declarationChecked: false,
    discoverState: 'idle', // idle | checking | accepted | rejected
    discoverErrorCode: '',
    discoverErrorMessage: '',
    keyLast4: '',
    discoveredModels: [],
    selectedModels: new Set(),
    pricingMode: 'buyback', // buyback | cost_multiplier
    sharePct: 85, // cost_multiplier mode: seller share of the buyer price, 50..95
    capDailyUSD: 25,
    rateCardVersion: 'live',
    rateCardUpdated: '',
    rateCardByModel: {},
    payoutAddress: '',
    payoutMethod: '',
    payoutLocked: false, // true once the backend has bound a payout address
    walletError: '',
    authErrorCode: '',
    authErrorMessage: '',
    liveCheckState: 'idle', // idle | running | passed | failed
    liveCheckResults: [],
    liveCheckError: '',
    liveCheckErrorCode: '',
    offers: [],
    offerBusyId: '',
    offerActionError: null, // { offerId, code, message }
    removeTargetId: '',
    earnings: { earned_usd: 0, available_usdc: 0, paid_usdc: 0, requests: 0, today_earned_usd: 0, today_cap_usd: 25, feed: [] },
    payouts: { available_usdc: 0, in_flight_usdc: 0, paid_usdc: 0, next_trigger: '', history: [] },
    healthLog: [],
    showHealthLog: false,
    withdrawStatus: '',
    withdrawErrorCode: '',
    showRemoveModal: false,
  };

  let timerInterval = null;
  let pollInterval = null;
  let autoJumpTimeout = null;
  let destroyed = false;

  function authHeaders() {
    const key = loadKey();
    const h = { 'Content-Type': 'application/json' };
    if (key) h.Authorization = `Bearer ${key}`;
    return h;
  }

  function elapsedSeconds() {
    if (!startedAt) return 0;
    return Math.max(0, (Date.now() - startedAt) / 1000);
  }

  function markStepDone(stepId) {
    if (!state.completedSteps[stepId]) {
      state.completedSteps[stepId] = formatTimer(elapsedSeconds());
    }
  }

  async function loadInitialData() {
    // Load live providers
    try {
      const res = await fetch(`${API_BASE}/providers`, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.providers) && data.providers.length > 0) {
          const routable = data.providers.filter((p) => p.live_routing_supported !== false);
          if (routable.length > 0) {
            state.providers = routable;
            if (!routable.some((p) => p.id === state.selectedProviderId)) {
              state.selectedProviderId = routable[0].id;
            }
          }
        }
      }
    } catch { /* no providers: preview hosts keep simulated ones, malibu.tech shows unavailable */ }
    state.providersLoaded = true;

    // Load live rate card (try /api/mp/v1/rate-card first, fall back directly to api.malibu.tech)
    const parseRateCard = (rc) => {
      if (!rc || typeof rc !== 'object') return;
      state.rateCardVersion = rc.policy_version || rc.version || rc.rate_card_version || 'live';
      state.rateCardUpdated = rc.generated_at || rc.updated_at || rc.effective_at || '';
      const rows = rc.rows || rc.models || rc.rates || rc.rate_card || {};
      if (rows && typeof rows === 'object' && !Array.isArray(rows)) {
        Object.entries(rows).forEach(([k, r]) => {
          if (!r || typeof r !== 'object') return;
          const mult = Number(r.global_multiplier_ppm || 1e6) / 1e6;
          const buyerIn = (Number(r.prompt_rate_per_mtok ?? 0) / 1e6) * mult;
          const buyerOut = (Number(r.completion_rate_per_mtok ?? 0) / 1e6) * mult;
          state.rateCardByModel[k.toLowerCase()] = {
            buyerInPerM: buyerIn,
            buyerOutPerM: buyerOut,
          };
        });
      }
    };
    for (const url of [RATE_CARD_URL, RATE_CARD_FALLBACK_URL]) {
      try {
        const res = await fetch(url, { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const rc = await res.json();
          parseRateCard(rc);
          if (Object.keys(state.rateCardByModel).length > 0) break;
        }
      } catch { /* try next URL */ }
    }

    // If authenticated against real backend, check if seller already has offers -> jump to Live screen (5.7)
    if (!state.previewMode && authMode() === 'key') {
      try {
        const res = await fetch(`${API_BASE}/offers`, { headers: authHeaders() });
        if (!res.ok) {
          const err = await readApiError(res);
          if (isAuthErrorCode(err.code)) setAuthError(err.code, err.message);
        } else {
          const data = await res.json();
          applyBoundPayoutAddress(data.payout_address);
          if (Array.isArray(data.offers) && data.offers.length > 0) {
            state.offers = data.offers;
            state.step = 7;
            for (let i = 1; i <= 6; i++) markStepDone(i);
            await refreshLiveDashboard();
          }
        }
      } catch { /* stay on onboarding */ }
    }

    if (!destroyed) render();
  }

  async function refreshLiveDashboard() {
    if (state.previewMode) return;
    try {
      const [offRes, earnRes, payRes, logRes] = await Promise.all([
        fetch(`${API_BASE}/offers`, { headers: authHeaders() }),
        fetch(`${API_BASE}/earnings`, { headers: authHeaders() }),
        fetch(`${API_BASE}/payouts`, { headers: authHeaders() }),
        fetch(`${API_BASE}/health-log`, { headers: authHeaders() }),
      ]);
      if (offRes.ok) {
        const d = await offRes.json();
        state.offers = d.offers || [];
        applyBoundPayoutAddress(d.payout_address);
      } else {
        const err = await readApiError(offRes);
        if (isAuthErrorCode(err.code)) setAuthError(err.code, err.message);
      }
      if (earnRes.ok) state.earnings = await earnRes.json();
      if (payRes.ok) state.payouts = await payRes.json();
      if (logRes.ok) state.healthLog = (await logRes.json()).events || [];
      if (!destroyed) render();
    } catch { /* noop */ }
  }

  function currentProvider() {
    return state.providers.find((p) => p.id === state.selectedProviderId) || state.providers[0] || { supported_models: [] };
  }

  function setAuthError(code, message) {
    state.authErrorCode = code;
    state.authErrorMessage = message || errorMessage(code);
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

  function getModelRate(modelId) {
    const key = String(modelId || '').toLowerCase();
    return state.rateCardByModel[key] || null;
  }

  // Seller share of the buyer price that the backend applies to earnings.
  function currentFactor() {
    return payoutFactor(state.pricingMode, state.sharePct);
  }

  function celebrateGoLive() {
    launchMalibuConfetti(); // no-op under prefers-reduced-motion
  }

  async function runDiscover(rawKey) {
    const key = String(rawKey || '').trim();
    if (!key) return;
    ephemeralKey = key;
    state.discoverState = 'checking';
    state.discoverErrorCode = '';
    state.discoverErrorMessage = '';
    trackEvent('key_submitted', { provider_id: state.selectedProviderId });
    render();

    if (state.previewMode) {
      await new Promise((r) => setTimeout(r, 650));
      if (destroyed) return;
      const prov = currentProvider();
      state.keyLast4 = key.slice(-4);
      state.discoveredModels = (prov.supported_models || []).map((m, idx) => ({
        model_id: m.model_id,
        upstream_model_id: m.upstream_model_id,
        display_name: m.display_name || m.model_id,
        check: { ok: true, latency_ms: 210 + idx * 75 },
      }));
      state.selectedModels = new Set(state.discoveredModels.map((m) => m.model_id));
      state.discoverState = 'accepted';
      trackEvent('discover_passed', { provider_id: prov.id });
      render();
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/discover`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          provider_id: state.selectedProviderId,
          api_key: key,
          region: currentProvider().requires_region ? state.region : undefined,
          project: currentProvider().requires_project ? state.project : undefined,
        }),
      });
      if (!res.ok) {
        const err = await readApiError(res, 'provider_probe_failed');
        state.discoverState = 'rejected';
        state.discoverErrorCode = err.code;
        state.discoverErrorMessage = err.message;
        ephemeralKey = '';
        trackEvent('discover_failed', { reason: err.code });
        render();
        return;
      }
      const data = await res.json();
      state.keyLast4 = data.key_last4 || '';
      state.discoveredModels = (data.models || []).filter((m) => m.check?.ok);
      state.selectedModels = new Set(state.discoveredModels.map((m) => m.model_id));
      state.discoverState = 'accepted';
      trackEvent('discover_passed', { provider_id: state.selectedProviderId });
      render();
    } catch {
      state.discoverState = 'rejected';
      state.discoverErrorCode = 'network_error';
      state.discoverErrorMessage = errorMessage('network_error');
      ephemeralKey = '';
      render();
    }
  }

  async function runLiveCheckAndCreateOffers() {
    state.step = 5;
    state.liveCheckState = 'running';
    state.liveCheckError = '';
    state.liveCheckErrorCode = '';
    const models = Array.from(state.selectedModels);
    state.liveCheckResults = models.map((m) => ({ model: m, status: 'checking', latency_ms: 0 }));
    render();

    if (state.previewMode) {
      for (let i = 0; i < models.length; i++) {
        await new Promise((r) => setTimeout(r, 380));
        if (destroyed) return;
        state.liveCheckResults[i] = { model: models[i], status: 'live', latency_ms: 240 + i * 60 };
        render();
      }
      state.liveCheckState = 'passed';
      state.offers = models.map((m, i) => ({
        id: `off_preview_${i + 1}`,
        provider_id: state.selectedProviderId,
        model: m,
        key_last4: state.keyLast4 || '3f9a',
        pricing_mode: state.pricingMode,
        cost_multiplier: currentFactor(),
        cap_daily_usd: Number(state.capDailyUSD || 0),
        daily_spent_usd: 0,
        payout_address: state.payoutAddress,
        status: 'active',
        healthy: true,
      }));
      state.earnings.today_cap_usd = Number(state.capDailyUSD || 0);
      state.payoutLocked = true;
      ephemeralKey = '';
      markStepDone(5);
      state.liveInText = `Live in ${formatTimer(elapsedSeconds())}.`;
      trackEvent('offer_created', { count: models.length });
      render();
      autoJumpTimeout = setTimeout(() => {
        if (destroyed) return;
        state.step = 6;
        render();
        celebrateGoLive();
      }, 600);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/offers/bulk`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          provider_id: state.selectedProviderId,
          api_key: ephemeralKey,
          region: currentProvider().requires_region ? state.region : undefined,
          project: currentProvider().requires_project ? state.project : undefined,
          models,
          pricing_mode: state.pricingMode,
          cost_multiplier: state.pricingMode === 'cost_multiplier' ? currentFactor() : undefined,
          cap_daily_usd: Number(state.capDailyUSD || 0),
          payout_address: state.payoutAddress,
        }),
      });
      let data = null;
      try { data = await res.json(); } catch { /* non-JSON body */ }
      ephemeralKey = '';
      if (!res.ok || !(data?.offers && data.offers.length > 0)) {
        const fail = data?.failures?.[0];
        const code = fail?.code || data?.error?.code || 'provider_probe_failed';
        state.liveCheckState = 'failed';
        state.liveCheckErrorCode = code;
        state.liveCheckError = errorMessage(code, fail?.message || data?.error?.message, 'Offer verification failed.');
        if (isAuthErrorCode(code)) setAuthError(code, state.liveCheckError);
        if (code === 'payout_address_mismatch') await reloadBoundPayoutAddress();
        render();
        return;
      }
      state.offers = data.offers;
      applyBoundPayoutAddress(data.offers[0]?.payout_address || state.payoutAddress);
      state.liveCheckResults = data.offers.map((o) => ({ model: o.model, status: 'live', latency_ms: 0 }));
      state.liveCheckState = 'passed';
      markStepDone(5);
      state.liveInText = `Live in ${formatTimer(elapsedSeconds())}.`;
      trackEvent('offer_created', { count: data.offers.length });
      render();
      autoJumpTimeout = setTimeout(() => {
        if (destroyed) return;
        state.step = 6;
        render();
        celebrateGoLive();
      }, 600);
    } catch {
      ephemeralKey = '';
      state.liveCheckState = 'failed';
      state.liveCheckErrorCode = 'network_error';
      state.liveCheckError = errorMessage('network_error');
      render();
    }
  }

  async function connectBaseWallet() {
    state.walletError = '';
    if (!window.ethereum) {
      state.walletError = 'No browser wallet detected. Paste a Base 0x address below instead.';
      render();
      return;
    }
    try {
      // Phase 1: the wallet only fills in the address. Nothing is signed,
      // because the backend does not verify a signature.
      const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
      const addr = accounts?.[0];
      if (!isValidEvmAddress(addr)) throw new Error('The wallet did not return a valid 0x address.');
      state.payoutAddress = addr;
      state.payoutMethod = 'wallet';
      trackEvent('payout_address_set', { method: 'wallet' });
      render();
    } catch (err) {
      state.walletError = err?.message || 'Wallet connection was cancelled.';
      render();
    }
  }

  async function triggerWithdraw() {
    state.withdrawStatus = 'Submitting Base USDC payout…';
    state.withdrawErrorCode = '';
    render();
    if (state.previewMode) {
      await new Promise((r) => setTimeout(r, 400));
      if (destroyed) return;
      const amt = state.payouts.available_usdc;
      if (amt <= 0) {
        state.withdrawStatus = 'Nothing available to withdraw yet.';
        render();
        return;
      }
      const txHash = '0x' + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
      state.payouts.paid_usdc = Number((state.payouts.paid_usdc + amt).toFixed(4));
      state.payouts.available_usdc = 0;
      state.earnings.available_usdc = 0;
      state.earnings.paid_usdc = state.payouts.paid_usdc;
      state.payouts.history.unshift({
        id: 'po_preview_' + Date.now(),
        amount_usdc: amt,
        status: 'paid',
        tx_hash: txHash,
        created_at: new Date().toISOString(),
      });
      state.withdrawStatus = `Sent ${formatUSD(amt, 4)} USDC on Base.`;
      trackEvent('payout_withdrawn');
      render();
      launchMalibuConfetti();
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/payouts/withdraw`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ mode: 'sponsored', payout_address: state.payoutAddress }),
      });
      if (!res.ok) {
        const err = await readApiError(res, 'withdraw_failed');
        state.withdrawErrorCode = err.code;
        state.withdrawStatus = errorMessage(err.code, err.data?.error?.message, 'Withdrawal failed.');
        if (isAuthErrorCode(err.code)) setAuthError(err.code, state.withdrawStatus);
        render();
        return;
      }
      let data = {};
      try { data = await res.json(); } catch { /* empty body */ }
      state.withdrawStatus = data.tx_hash
        ? `Payout sent on Base (${shortAddr(data.tx_hash)}).`
        : 'Payout queued. It shows under Recent Base payouts with a transaction link once sent.';
      trackEvent('payout_withdrawn');
      launchMalibuConfetti();
      await refreshLiveDashboard();
    } catch {
      state.withdrawErrorCode = 'network_error';
      state.withdrawStatus = errorMessage('network_error');
      render();
    }
  }

  function renderRail() {
    const sec = elapsedSeconds();
    const pct = Math.min(100, (sec / 300) * 100);
    const timerText = state.step === 7 && state.liveInText ? state.liveInText : formatTimer(sec);
    return `
      <aside class="earn-rail" aria-label="Onboarding progress">
        <div class="earn-rail-brand">
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="brand-mark-circle"><img src="/logo-mark-white.png" alt="" /></span>
            <span class="brand-wordmark">Malibu<span class="brand-period brand-period--square" aria-hidden="true"></span></span>
          </div>
        </div>
        <div class="earn-timer-val earn-mono" data-earn-timer aria-live="off">${esc(timerText)}</div>
        <p class="earn-timer-caption">${state.step === 7 ? 'Order-book status active' : 'Elapsed toward 5:00 target'}</p>
        <div class="earn-timer-bar" aria-hidden="true"><span data-earn-timer-bar style="width:${pct.toFixed(1)}%"></span></div>
        <ol class="earn-steps">
          ${STEPS.map((st) => {
            const done = Boolean(state.completedSteps[st.id]) && st.id < state.step;
            const current = st.id === state.step;
            const cls = current ? 'is-current' : (done ? 'is-done' : '');
            const canClick = done && state.step < 6;
            return `
              <li>
                <button type="button" class="earn-step-btn ${cls}" ${canClick ? `data-jump-step="${st.id}"` : 'disabled'}>
                  <span class="earn-step-dot" aria-hidden="true">${done ? '✓' : st.id}</span>
                  <span>${esc(st.label)}</span>
                  ${done ? `<span class="earn-step-ts earn-mono">${esc(state.completedSteps[st.id])}</span>` : ''}
                </button>
              </li>`;
          }).join('')}
        </ol>
      </aside>
      <div class="earn-mobile-head">
        <span class="earn-mono earn-money" style="font-size:20px;font-weight:600;" data-earn-timer-mobile aria-live="off">${esc(timerText)}</span>
        <span style="font-size:14px;color:var(--earn-white-82);">Step ${state.step} of 7</span>
      </div>`;
  }

  // One error box for every seller API error. Auth errors get a direct
  // GitHub sign-in button, because seller onboarding needs GitHub auth.
  function renderErrorBox(code, message, { title = '' } = {}) {
    if (!code && !message) return '';
    const showSignIn = isAuthErrorCode(code);
    return `
      <div class="earn-error-box" role="alert">
        ${title ? `<strong style="display:block;margin-bottom:4px;">${esc(title)}</strong>` : ''}
        <div>${esc(message || errorMessage(code))}</div>
        ${code ? `<div class="earn-mono" style="margin-top:6px;font-size:12px;opacity:0.8;">${esc(code)}</div>` : ''}
        ${showSignIn ? '<div style="margin-top:12px;"><button type="button" class="earn-btn" data-action="signin">Sign in with GitHub</button></div>' : ''}
      </div>`;
  }

  function renderStep1() {
    return `
      <h1 class="earn-h1">Turn unused API credits and quotas into USDC.</h1>
      <p class="earn-body">Connect a key from a supported provider, set your price and daily cap, and earn USDC on Base when buyer requests run on your key.</p>
      <div class="earn-subcard" style="margin-top:0;">
        <strong style="display:block;margin-bottom:6px;font-size:14px;">GitHub sign-in required</strong>
        <p class="earn-help" style="margin:0;">Seller onboarding works only with a GitHub-verified Console session. Wallet-only sessions, prepaid-only keys and budgeted sub-keys cannot list or manage offers.</p>
      </div>
      ${renderErrorBox(state.authErrorCode, state.authErrorMessage)}
      <div class="earn-actions">
        <button type="button" class="earn-btn" data-action="signin">Sign in with GitHub</button>
      </div>`;
  }

  function renderStep2() {
    if (!state.previewMode && state.providersLoaded && state.providers.length === 0) {
      return `
        <h2 class="earn-h2">Add your key</h2>
        ${renderErrorBox(state.authErrorCode || 'seller_marketplace_unavailable', state.authErrorMessage)}`;
    }
    const prov = currentProvider();
    const directLabs = state.providers.filter((p) => p.category === 'direct_lab');
    const surplus = state.providers.filter((p) => p.category !== 'direct_lab');
    const locked = state.discoverState === 'checking';
    const atOfferLimit = state.offers.length >= MAX_ACTIVE_OFFERS;

    if (state.discoverState === 'accepted') {
      return `
        <h2 class="earn-h2">Key verified</h2>
        <p class="earn-body">Your key passed a 1-request live check and was cleared from this page.</p>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-bottom:22px;">
          <span class="earn-chip earn-mono">sk-…••••${esc(state.keyLast4)} · ${esc(prov.name)}</span>
          <button type="button" class="earn-btn-ghost" data-action="change-key">Change key</button>
        </div>
        <div class="earn-subcard">
          <strong style="display:block;margin-bottom:10px;font-size:14px;">Servable models</strong>
          <ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;">
            ${state.discoveredModels.map((m) => `
              <li class="earn-mono" style="font-size:13px;display:flex;justify-content:space-between;gap:10px;">
                <span><span style="color:var(--earn-seafoam);">✓</span> ${esc(m.model_id)}</span>
                <span style="color:var(--earn-white-72);">${m.check?.latency_ms ? `${m.check.latency_ms} ms` : 'ready'}</span>
              </li>`).join('')}
          </ul>
        </div>
        <div class="earn-actions">
          <button type="button" class="earn-btn" data-action="to-step-3">Set your price</button>
        </div>`;
    }

    return `
      <h2 class="earn-h2">Add your key</h2>
      <p class="earn-body">Choose a direct lab or surplus-quota source. Malibu sends one minimal check request per candidate model and encrypts your key at rest.</p>
      ${renderErrorBox(state.authErrorCode, state.authErrorMessage)}
      ${atOfferLimit ? renderErrorBox('', `You have ${MAX_ACTIVE_OFFERS} offers, the most one account can list. Remove an offer before adding another.`) : ''}
      <form data-form="discover" novalidate>
        <div class="earn-field">
          <label class="earn-label" for="earn-provider">Provider</label>
          <select id="earn-provider" class="earn-select" data-input="provider" ${locked ? 'disabled' : ''}>
            <optgroup label="Direct labs">
              ${directLabs.map((p) => `<option value="${esc(p.id)}" ${p.id === state.selectedProviderId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </optgroup>
            <optgroup label="Surplus quota &amp; cloud credits">
              ${surplus.map((p) => `<option value="${esc(p.id)}" ${p.id === state.selectedProviderId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
            </optgroup>
          </select>
        </div>

        ${prov.requires_region ? `
          <div class="earn-field">
            <label class="earn-label" for="earn-region">Region</label>
            <select id="earn-region" class="earn-select earn-mono" data-input="region" ${locked ? 'disabled' : ''}>
              ${(prov.allowed_regions || ['us-east-1']).map((r) => `<option value="${esc(r)}" ${r === state.region ? 'selected' : ''}>${esc(r)}</option>`).join('')}
            </select>
          </div>` : ''}

        ${prov.requires_project ? `
          <div class="earn-field">
            <label class="earn-label" for="earn-project">GCP Project ID</label>
            <input id="earn-project" type="text" class="earn-input earn-mono" data-input="project" value="${esc(state.project)}" placeholder="my-gcp-project-id" autocomplete="off" spellcheck="false" ${locked ? 'disabled' : ''} />
          </div>` : ''}

        <div class="earn-field">
          <label class="earn-label" for="earn-api-key">API key</label>
          <div class="earn-input-row">
            <input id="earn-api-key" type="${state.showKey ? 'text' : 'password'}" class="earn-input earn-mono" autocomplete="off" spellcheck="false" placeholder="Paste dedicated provider API key" ${locked ? 'disabled' : ''} />
            <button type="button" class="earn-btn-ghost" data-action="toggle-key-vis" ${locked ? 'disabled' : ''}>${state.showKey ? 'Hide' : 'Show'}</button>
          </div>
          <p class="earn-help">Use a dedicated key with a provider-side spend cap.</p>
        </div>

        <label class="earn-checkbox">
          <input type="checkbox" data-input="declaration" ${state.declarationChecked ? 'checked' : ''} ${locked ? 'disabled' : ''} />
          <span>This key is mine to use, and I authorize Malibu to route requests through it within my configured limits.</span>
        </label>

        ${state.discoverState === 'checking' ? `
          <div class="earn-subcard" aria-live="polite">
            <strong style="display:block;margin-bottom:8px;">Running a 1-request check per model…</strong>
            <div class="earn-mono" style="font-size:13px;color:var(--earn-white-72);">
              ${(prov.supported_models || []).map((m) => `<div>Checking ${esc(m.model_id)}…</div>`).join('')}
            </div>
          </div>` : ''}

        ${state.discoverState === 'rejected' ? renderErrorBox(state.discoverErrorCode, state.discoverErrorMessage) : ''}

        <div class="earn-actions">
          <button type="submit" class="earn-btn" data-btn="discover" aria-disabled="${locked || atOfferLimit || !state.declarationChecked ? 'true' : 'false'}">Discover models</button>
          ${!state.declarationChecked ? '<span class="earn-disabled-reason">Tick the authorization box to continue.</span>' : ''}
        </div>
      </form>`;
  }

  function renderStep3() {
    const factor = currentFactor();
    const models = state.discoveredModels.length > 0
      ? state.discoveredModels
      : (currentProvider().supported_models || []).map((m) => ({ model_id: m.model_id }));
    const sorted = [...models].sort((a, b) => {
      const ra = getModelRate(a.model_id)?.buyerOutPerM ?? 0;
      const rb = getModelRate(b.model_id)?.buyerOutPerM ?? 0;
      return rb - ra;
    });
    const noneSelected = state.selectedModels.size === 0;
    const minPct = Math.round(MIN_COST_MULTIPLIER * 100);
    const maxPct = Math.round(MAX_COST_MULTIPLIER * 100);
    const sharePct = Math.round(factor * 100);

    return `
      <h2 class="earn-h2">What Malibu pays you in USDC</h2>
      <p class="earn-body">You earn a share of what the buyer pays for every token your key serves, paid in USDC on Base.</p>

      <div class="earn-mode-grid" role="radiogroup" aria-label="Payout mode">
        <button type="button" class="earn-mode-card ${state.pricingMode === 'buyback' ? 'is-selected' : ''}" data-pricing-mode="buyback" role="radio" aria-checked="${state.pricingMode === 'buyback'}">
          <strong>Standard payout</strong>
          <span>You keep ${sharePctLabel(BUYBACK_FACTOR)} of the buyer price. Nothing to tune.</span>
        </button>
        <button type="button" class="earn-mode-card ${state.pricingMode === 'cost_multiplier' ? 'is-selected' : ''}" data-pricing-mode="cost_multiplier" role="radio" aria-checked="${state.pricingMode === 'cost_multiplier'}">
          <strong>Set your own share</strong>
          <span>Choose from ${minPct}% to ${maxPct}% of the buyer price. Offers with a lower share sort ahead of higher ones in the order book.</span>
        </button>
      </div>

      ${state.pricingMode === 'cost_multiplier' ? `
        <div class="earn-field">
          <label class="earn-label" for="earn-share">Your share of the buyer price: <span class="earn-mono">${sharePct}%</span></label>
          <input id="earn-share" type="range" class="earn-range" min="${minPct}" max="${maxPct}" step="1" data-input="share-pct" value="${sharePct}" aria-valuetext="${sharePct}% of the buyer price" />
          <div class="earn-help" style="display:flex;justify-content:space-between;margin:4px 0 0;">
            <span>${minPct}%: sorts first</span>
            <span>${maxPct}%: highest payout</span>
          </div>
        </div>` : ''}

      <div class="earn-field">
        <label class="earn-label" for="earn-cap">Daily spend cap in USD (optional)</label>
        <input id="earn-cap" type="number" min="0" max="1000000" step="1" class="earn-input earn-mono" style="max-width:200px;" data-input="cap" value="${esc(state.capDailyUSD)}" placeholder="25" />
        <p class="earn-help">Leave at 0 for no daily Malibu-side cap. Your provider-side spend cap still applies.</p>
      </div>

      <table class="earn-table">
        <thead>
          <tr>
            <th>Model</th>
            <th>You get paid · Input (per 1M)</th>
            <th>You get paid · Output (per 1M)</th>
          </tr>
        </thead>
        <tbody>
          ${sorted.map((m) => {
            const rate = getModelRate(m.model_id);
            const checked = state.selectedModels.has(m.model_id);
            const inCell = rate && rate.buyerInPerM > 0 ? formatCashUSDC(sellerPayoutPerM(rate.buyerInPerM, factor)) : 'Loading…';
            const outCell = rate && rate.buyerOutPerM > 0 ? formatCashUSDC(sellerPayoutPerM(rate.buyerOutPerM, factor)) : 'Loading…';
            return `
              <tr>
                <td>
                  <label style="display:flex;align-items:center;gap:10px;cursor:pointer;">
                    <input type="checkbox" data-toggle-model="${esc(m.model_id)}" ${checked ? 'checked' : ''} />
                    <span class="earn-mono" style="font-size:13px;">${esc(m.model_id)}</span>
                  </label>
                </td>
                <td class="earn-mono earn-cash-cell">${esc(inCell)}</td>
                <td class="earn-mono earn-cash-cell">${esc(outCell)}</td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>
      <p class="earn-help">
        Buyer prices from rate card <span class="earn-mono">${esc(state.rateCardVersion)}</span>${state.rateCardUpdated ? `, updated ${esc(state.rateCardUpdated)}` : ''}. You earn only on requests that run on your key. ·
        <a href="/models/" style="color:var(--earn-white);text-decoration:underline;">View full rate card</a>
      </p>

      <div class="earn-actions">
        <button type="button" class="earn-btn" data-action="to-step-4" aria-disabled="${noneSelected ? 'true' : 'false'}">Choose payout wallet</button>
        ${noneSelected ? '<span class="earn-disabled-reason">Select at least one model to continue.</span>' : ''}
      </div>`;
  }

  function renderStep4() {
    if (state.payoutLocked && isValidEvmAddress(state.payoutAddress)) {
      return `
        <h2 class="earn-h2">Payout address</h2>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-bottom:14px;">
          <span class="earn-chip earn-mono">${esc(shortAddr(state.payoutAddress))}</span>
          <span style="font-size:14px;color:var(--earn-white-82);">Locked. All payouts go here.</span>
        </div>
        <p class="earn-help" style="margin:0 0 6px;">Your seller account's payout address is locked once it is bound to an offer, and it cannot be changed here. New offers pay out to the same address.</p>
        <p class="earn-help" style="margin:0;">USDC on Base only. Sending to an exchange deposit address may not work.</p>
        ${state.liveCheckErrorCode === 'payout_address_mismatch' ? renderErrorBox('payout_address_mismatch', state.liveCheckError) : ''}
        <div class="earn-actions">
          <button type="button" class="earn-btn" data-action="go-live">Go live</button>
        </div>`;
    }
    const valid = isValidEvmAddress(state.payoutAddress);
    return `
      <h2 class="earn-h2">Payout address</h2>
      <p class="earn-body">Where Malibu sends your USDC on Base (chain 8453).</p>

      <div class="earn-subcard" style="margin-top:0;margin-bottom:18px;">
        <strong style="display:block;margin-bottom:8px;">The first address is locked</strong>
        <p class="earn-help" style="margin:0;">The address you go live with is locked to your seller account, and all payouts go there. Double-check it before you continue.</p>
      </div>

      <div class="earn-field" style="margin-bottom:8px;">
        <label class="earn-label" for="earn-wallet-addr">Base address</label>
        <div class="earn-input-row">
          <input id="earn-wallet-addr" type="text" class="earn-input earn-mono" data-input="payout-address" value="${esc(state.payoutAddress)}" placeholder="0x…" autocomplete="off" spellcheck="false" />
          <button type="button" class="earn-btn-ghost" data-action="connect-wallet">Fill from wallet</button>
        </div>
        <p class="earn-help" style="margin:6px 0 0;">Paste a 0x address, or fill it from a browser wallet. Nothing is signed. USDC on Base only; an exchange deposit address may not work.</p>
      </div>

      ${state.walletError ? renderErrorBox('', state.walletError) : ''}
      ${state.liveCheckErrorCode === 'payout_address_required' || state.liveCheckErrorCode === 'invalid_payout_address' ? renderErrorBox(state.liveCheckErrorCode, state.liveCheckError) : ''}

      <div class="earn-actions">
        <button type="button" class="earn-btn" data-action="go-live" aria-disabled="${valid ? 'false' : 'true'}">Go live</button>
        ${!valid ? '<span class="earn-disabled-reason">Enter a valid 0x Base address.</span>' : ''}
      </div>`;
  }

  function renderStep5() {
    return `
      <h2 class="earn-h2">Verifying your offer</h2>
      <p class="earn-body">Running a final 1-request live check per selected model before listing in the order book.</p>
      <div class="earn-subcard" aria-live="polite">
        <ul style="list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px;">
          ${state.liveCheckResults.map((r) => `
            <li class="earn-mono" style="font-size:13px;display:flex;justify-content:space-between;gap:10px;">
              <span>${esc(r.model)}</span>
              <span style="color:${r.status === 'live' ? 'var(--earn-seafoam)' : 'var(--earn-white-72)'};">
                ${r.status === 'live' ? `${r.latency_ms ? `${r.latency_ms} ms · ` : ''}✓ live` : 'checking…'}
              </span>
            </li>`).join('')}
        </ul>
      </div>
      ${state.liveCheckState === 'failed' ? `
        ${renderErrorBox(state.liveCheckErrorCode, state.liveCheckError, { title: 'Verification failed' })}
        <div class="earn-actions">
          <button type="button" class="earn-btn" data-action="retry-live-check">Try again</button>
          ${state.liveCheckErrorCode === 'payout_address_mismatch' || state.liveCheckErrorCode === 'payout_address_required' || state.liveCheckErrorCode === 'invalid_payout_address'
            ? '<button type="button" class="earn-btn-ghost" data-action="back-to-payout">Back to payout address</button>'
            : '<button type="button" class="earn-btn-ghost" data-action="change-key">Change key</button>'}
        </div>` : ''}`;
  }

  function renderStep6() {
    const modeLabel = state.pricingMode === 'cost_multiplier'
      ? `Your share: ${sharePctLabel(currentFactor())}`
      : `Standard: ${sharePctLabel(BUYBACK_FACTOR)}`;
    return `
      <div class="earn-check-pop" aria-hidden="true">✓</div>
      <h2 class="earn-h2">Your quota is live in the order book.</h2>
      <div class="earn-subcard">
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;font-size:14px;">
          <div><span style="color:var(--earn-white-72);display:block;font-size:12px;">Active models</span><strong class="earn-mono">${state.offers.length || state.selectedModels.size}</strong></div>
          <div><span style="color:var(--earn-white-72);display:block;font-size:12px;">Pricing</span><strong>${esc(modeLabel)}</strong></div>
          <div><span style="color:var(--earn-white-72);display:block;font-size:12px;">Daily cap</span><strong class="earn-mono">${Number(state.capDailyUSD) > 0 ? `${formatUSD(state.capDailyUSD)}/day` : 'No daily cap'}</strong></div>
          <div><span style="color:var(--earn-white-72);display:block;font-size:12px;">Base payout address (locked)</span><strong class="earn-mono">${esc(shortAddr(state.payoutAddress))}</strong></div>
        </div>
      </div>
      <p class="earn-body" style="margin-top:20px;">Earnings accrue in USDC for each completed request on your key. Withdraw from your dashboard once you have at least $0.01 available; Malibu sends it in USDC on Base.</p>
      <div class="earn-actions">
        <button type="button" class="earn-btn" data-action="to-step-7">Watch buyers arrive</button>
      </div>`;
  }

  function renderOfferRow(o) {
    const acts = offerActions(o);
    const busy = state.offerBusyId === o.id;
    const err = state.offerActionError && state.offerActionError.offerId === o.id ? state.offerActionError : null;
    const retired = o.status === OFFER_STATUS.RETIRED;
    const label = offerStatusLabel(o);
    const dot = label === 'Live' ? 'seafoam' : (label === 'Paused' ? 'muted' : 'coral');
    const dis = busy ? 'disabled aria-busy="true"' : '';
    return `
      <li class="earn-offer-row">
        <div class="earn-offer-main">
          <span class="earn-status-line" style="margin:0;"><span class="earn-dot ${dot}"></span> ${esc(label)}</span>
          <span class="earn-mono" style="font-size:13px;">${esc(o.model)}</span>
          <span class="earn-help" style="margin:0;">${esc(o.provider_id || '')}${o.key_last4 ? ` · key ••••${esc(o.key_last4)}` : ''}</span>
        </div>
        ${retired ? '<p class="earn-help" style="margin:6px 0 0;">Retired after repeated failures. Check again once your quota resets; Resume is not available for retired offers.</p>' : ''}
        ${!retired && o.healthy === false ? `<p class="earn-help" style="margin:6px 0 0;">Upstream returned <span class="earn-mono">${esc(o.last_error_status || 'an error')}</span>. Traffic moved to other sellers while recovery probes run.</p>` : ''}
        <div class="earn-offer-actions">
          ${acts.pause ? `<button type="button" class="earn-btn-ghost" data-offer-action="pause" data-offer-id="${esc(o.id)}" ${dis}>Pause</button>` : ''}
          ${acts.resume ? `<button type="button" class="earn-btn-ghost" data-offer-action="resume" data-offer-id="${esc(o.id)}" ${dis}>Resume</button>` : ''}
          ${acts.checkAgain ? `<button type="button" class="earn-btn" data-offer-action="check-again" data-offer-id="${esc(o.id)}" ${dis}>Check again</button>` : ''}
          ${acts.remove ? `<button type="button" class="earn-btn-ghost" data-action="open-remove-modal" data-offer-id="${esc(o.id)}" ${dis}>Remove</button>` : ''}
          ${busy ? '<span class="earn-help" style="margin:0;" aria-live="polite">Working…</span>' : ''}
        </div>
        ${err ? renderErrorBox(err.code, err.message) : ''}
      </li>`;
  }

  function renderStep7() {
    const summary = summarizeOffers(state.offers);
    const totalEarned = Number(state.earnings.available_usdc || 0) + Number(state.earnings.paid_usdc || 0);
    const capText = Number(state.earnings.today_cap_usd) > 0
      ? `${formatUSD(state.earnings.today_earned_usd, 4)} / ${formatUSD(state.earnings.today_cap_usd)} daily cap`
      : `${formatUSD(state.earnings.today_earned_usd, 4)} today`;
    const canWithdraw = Number(state.payouts.available_usdc || 0) > 0;
    const headerByState = {
      live: '<span class="earn-dot seafoam"></span> Live · in order book',
      backing_off: '<span class="earn-dot coral"></span> Backing off',
      paused: '<span class="earn-dot muted"></span> Paused',
      retired: '<span class="earn-dot coral"></span> Retired',
      none: '<span class="earn-dot muted"></span> No offers',
    };
    const counts = [
      summary.live ? `${summary.live} live` : '',
      summary.backingOff ? `${summary.backingOff} backing off` : '',
      summary.paused ? `${summary.paused} paused` : '',
      summary.retired ? `${summary.retired} retired` : '',
    ].filter(Boolean).join(' · ');
    const feedRows = (state.earnings.feed || []).slice(0, 7);
    const atOfferLimit = state.offers.length >= MAX_ACTIVE_OFFERS;

    return `
      <span class="earn-status-line">${headerByState[summary.state]}</span>
      <div class="earn-live-total earn-mono">${formatUSD(totalEarned, 4)}</div>
      <p class="earn-body" style="margin-bottom:16px;">
        <span class="earn-mono">${esc(state.earnings.requests || 0)}</span> completed requests ·
        <span class="earn-mono">${esc(capText)}</span>
      </p>

      ${renderErrorBox(state.authErrorCode, state.authErrorMessage)}

      <div class="earn-subcard">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;margin-bottom:10px;">
          <strong style="font-size:14px;">Your offers (${summary.total})</strong>
          ${counts ? `<span class="earn-help" style="margin:0;">${esc(counts)}</span>` : ''}
        </div>
        ${state.offers.length === 0
          ? '<p class="earn-help" style="margin:0;">No offers yet. Add a key to list one.</p>'
          : `<ul class="earn-offer-list">${state.offers.map(renderOfferRow).join('')}</ul>`}
        ${state.offers.some((o) => o.healthy === false && o.status === OFFER_STATUS.ACTIVE) ? `
          <div style="margin-top:12px;"><button type="button" class="earn-btn-ghost" data-action="toggle-health-log">${state.showHealthLog ? 'Hide health log' : 'View health log'}</button></div>` : ''}
      </div>

      ${state.showHealthLog ? `
        <div class="earn-subcard">
          <strong style="display:block;margin-bottom:8px;">Recent health log</strong>
          ${state.healthLog.length === 0
            ? '<p class="earn-help" style="margin:0;">No failures recorded yet.</p>'
            : `<ul class="earn-feed">${state.healthLog.slice(0, 8).map((ev) => `
                <li class="earn-feed-row earn-mono">
                  <span>${esc(ev.event_type)} · HTTP ${esc(ev.status_code || 'n/a')} · ${esc(ev.reason)}</span>
                  <span style="color:var(--earn-white-72);">${ev.backoff_seconds ? `backoff ${ev.backoff_seconds}s` : ''}</span>
                </li>`).join('')}</ul>`}
        </div>` : ''}

      <div class="earn-subcard">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;margin-bottom:12px;">
          <div><span style="color:var(--earn-white-72);font-size:12px;display:block;">Available</span><strong class="earn-mono earn-money">${formatUSD(state.payouts.available_usdc, 4)}</strong></div>
          <div><span style="color:var(--earn-white-72);font-size:12px;display:block;">In flight</span><strong class="earn-mono">${formatUSD(state.payouts.in_flight_usdc, 4)}</strong></div>
          <div><span style="color:var(--earn-white-72);font-size:12px;display:block;">Paid total</span><strong class="earn-mono">${formatUSD(state.payouts.paid_usdc, 4)}</strong></div>
        </div>
        <p class="earn-help" style="margin:0 0 6px;">Payouts go to your locked address <span class="earn-mono">${esc(shortAddr(state.payoutAddress))}</span> in USDC on Base.</p>
        ${state.payouts.next_trigger ? `<p class="earn-help" style="margin:0 0 14px;">Next payout: ${esc(state.payouts.next_trigger)}</p>` : '<div style="height:8px;"></div>'}
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px;">
          <button type="button" class="earn-btn" data-action="withdraw" aria-disabled="${canWithdraw ? 'false' : 'true'}">Withdraw USDC</button>
          ${!canWithdraw ? '<span class="earn-disabled-reason">Earn USDC from buyer requests to enable withdrawal.</span>' : ''}
        </div>
        ${state.withdrawErrorCode
          ? renderErrorBox(state.withdrawErrorCode, state.withdrawStatus)
          : `<div aria-live="polite" style="margin-top:10px;font-size:13px;color:var(--earn-white-82);">${esc(state.withdrawStatus)}</div>`}
        ${(state.payouts.history || []).length > 0 ? `
          <div style="margin-top:14px;border-top:1px solid var(--earn-white-12);padding-top:12px;">
            <strong style="font-size:13px;display:block;margin-bottom:8px;">Recent Base payouts</strong>
            ${state.payouts.history.slice(0, 5).map((p) => `
              <div class="earn-mono" style="font-size:12px;display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;">
                <span class="earn-money">${formatUSD(p.amount_usdc, 4)} USDC</span>
                ${p.tx_hash && /^0x[0-9a-fA-F]{64}$/.test(p.tx_hash)
                  ? `<a href="https://basescan.org/tx/${esc(p.tx_hash)}" target="_blank" rel="noopener" style="color:var(--earn-white);text-decoration:underline;">${esc(shortAddr(p.tx_hash))}</a>`
                  : `<span>${esc(p.status)}</span>`}
              </div>`).join('')}
          </div>` : ''}
      </div>

      <div class="earn-subcard">
        <strong style="display:block;font-size:14px;">Recent served requests</strong>
        ${feedRows.length === 0
          ? '<p class="earn-help" style="margin:8px 0 0;">Waiting for buyer traffic. Completed requests appear here without prompts, outputs, or buyer details.</p>'
          : `<ul class="earn-feed">
              ${feedRows.map((r) => `
                <li class="earn-feed-row earn-mono">
                  <span>${esc(r.model)} · ${esc((r.prompt_tokens || 0) + (r.completion_tokens || 0))} tok · ${esc(r.latency_ms || 0)} ms</span>
                  <span class="earn-money">+${formatUSD(r.seller_earned_usd, 4)}</span>
                </li>`).join('')}
            </ul>`}
      </div>

      <div class="earn-actions">
        <button type="button" class="earn-btn-ghost" data-action="edit-price">Price and cap for new offers</button>
        <button type="button" class="earn-btn-ghost" data-action="add-offer" ${atOfferLimit ? 'aria-disabled="true"' : ''}>Add another offer</button>
        ${atOfferLimit ? `<span class="earn-disabled-reason">${MAX_ACTIVE_OFFERS} offers is the most one account can list.</span>` : ''}
      </div>`;
  }

  // Shown whenever simulated data is on screen. Preview only exists on local
  // and Vercel preview hosts (see isPreviewHostname).
  function renderPreviewBanner() {
    if (!state.previewMode) return '';
    return `
      <div class="earn-preview-banner" role="status">
        <strong>Simulated preview data.</strong>
        Providers, models, earnings and payouts on this page are made up for design review. Nothing is sent to Malibu.
      </div>`;
  }

  function renderPreviewBar() {
    if (!localPreviewAvailable) return '';
    return `
      <div class="earn-preview-bar" role="region" aria-label="Preview controls">
        <strong class="earn-mono" style="color:var(--earn-gold);">Preview controls (local and preview builds only)</strong>
        <div class="earn-preview-controls">
          ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" data-preview-step="${n}">Step ${n}</button>`).join('')}
          <button type="button" data-preview-reject="invalid_key">Err: invalid_key</button>
          <button type="button" data-preview-reject="seller_probe_rate_limited">Err: probe rate limit</button>
          <button type="button" data-preview-reject="seller_console_auth_required">Err: auth</button>
          <button type="button" data-preview-live="live">Live: healthy</button>
          <button type="button" data-preview-live="backing_off">Live: backing off</button>
          <button type="button" data-preview-live="retired">Live: retired</button>
          <button type="button" data-preview-live="paused">Live: paused</button>
          <button type="button" data-preview-req="1">+ Simulate paid request</button>
          <button type="button" data-preview-celebrate="1">Replay confetti</button>
        </div>
      </div>`;
  }

  function renderRemoveModal() {
    if (!state.showRemoveModal) return '';
    const target = state.offers.find((o) => o.id === state.removeTargetId);
    if (!target) return '';
    return `
      <div class="earn-modal-backdrop" data-modal-backdrop>
        <div class="earn-modal" role="dialog" aria-modal="true" aria-labelledby="earn-modal-title">
          <h3 id="earn-modal-title" style="margin:0 0 10px;font-size:20px;">Remove this offer?</h3>
          <p class="earn-body" style="margin-bottom:20px;">Removing <span class="earn-mono">${esc(target.model)}</span> permanently deletes the offer and its encrypted key. To stop traffic but keep the offer, use Pause instead.</p>
          <div class="earn-actions" style="margin-top:0;">
            <button type="button" class="earn-btn" data-offer-action="remove" data-offer-id="${esc(target.id)}">Remove permanently</button>
            <button type="button" class="earn-btn-ghost" data-action="close-modal">Cancel</button>
          </div>
        </div>
      </div>`;
  }

  function render() {
    let stepHtml = '';
    switch (state.step) {
      case 1: stepHtml = renderStep1(); break;
      case 2: stepHtml = renderStep2(); break;
      case 3: stepHtml = renderStep3(); break;
      case 4: stepHtml = renderStep4(); break;
      case 5: stepHtml = renderStep5(); break;
      case 6: stepHtml = renderStep6(); break;
      case 7: stepHtml = renderStep7(); break;
      default: stepHtml = renderStep2();
    }
    root.innerHTML = `
      <div class="earn-shell">
        ${renderPreviewBanner()}
        <div class="earn-layout">
          ${renderRail()}
          <section class="earn-card" aria-label="Step ${state.step} of 7">
            ${stepHtml}
          </section>
        </div>
        ${renderPreviewBar()}
        ${renderRemoveModal()}
      </div>`;
  }

  function updateTimerDOM() {
    if (state.step === 7 && state.liveInText) return;
    const sec = elapsedSeconds();
    const txt = formatTimer(sec);
    const pct = Math.min(100, (sec / 300) * 100);
    const el = root.querySelector('[data-earn-timer]');
    const mob = root.querySelector('[data-earn-timer-mobile]');
    const bar = root.querySelector('[data-earn-timer-bar]');
    if (el) el.textContent = txt;
    if (mob) mob.textContent = txt;
    if (bar) bar.style.width = `${pct.toFixed(1)}%`;
  }

  // Runs pause, resume, check-again or remove on one offer by id and shows
  // the real outcome. Never reports success when the server refused.
  async function runOfferAction(action, offerId) {
    const offer = state.offers.find((o) => o.id === offerId);
    if (!offer || state.offerBusyId) return;
    state.offerActionError = null;
    if (action === 'remove') {
      state.showRemoveModal = false;
      state.removeTargetId = '';
    }

    if (state.previewMode) {
      if (action === 'remove') state.offers = state.offers.filter((o) => o.id !== offerId);
      else if (action === 'pause') offer.status = OFFER_STATUS.INACTIVE;
      else if (action === 'resume' && offer.status === OFFER_STATUS.INACTIVE) offer.status = OFFER_STATUS.ACTIVE;
      else if (action === 'check-again' && offer.status === OFFER_STATUS.RETIRED) {
        offer.status = OFFER_STATUS.ACTIVE;
        offer.healthy = true;
      }
      render();
      return;
    }

    state.offerBusyId = offerId;
    render();
    const result = await performOfferAction({
      fetchFn: (...args) => fetch(...args),
      apiBase: API_BASE,
      headers: authHeaders(),
      action,
      offer,
    });
    state.offerBusyId = '';
    if (destroyed) return;
    if (!result.ok) {
      state.offerActionError = { offerId, code: result.code, message: result.message };
      if (isAuthErrorCode(result.code)) setAuthError(result.code, result.message);
      render();
      return;
    }
    const done = { pause: 'Offer paused.', resume: 'Offer resumed.', 'check-again': 'Check passed. Offer is back in the order book.', remove: 'Offer removed.' };
    toast?.(done[action] || 'Done.');
    await refreshLiveDashboard();
    if (!destroyed) render();
  }

  function ensurePreviewOffers() {
    if (state.offers.length > 0) return;
    const models = state.selectedModels.size > 0
      ? Array.from(state.selectedModels)
      : (currentProvider().supported_models || []).slice(0, 2).map((m) => m.model_id);
    state.offers = models.map((m, i) => ({
      id: `off_preview_${i + 1}`,
      provider_id: state.selectedProviderId,
      model: m,
      key_last4: '3f9a',
      status: OFFER_STATUS.ACTIVE,
      healthy: true,
    }));
  }

  const onClick = async (e) => {
    const jump = e.target.closest('[data-jump-step]');
    if (jump) {
      state.step = Number(jump.dataset.jumpStep);
      render();
      return;
    }

    const modeBtn = e.target.closest('[data-pricing-mode]');
    if (modeBtn) {
      state.pricingMode = modeBtn.dataset.pricingMode === 'cost_multiplier' ? 'cost_multiplier' : 'buyback';
      render();
      return;
    }

    const offerBtn = e.target.closest('[data-offer-action]');
    if (offerBtn) {
      await runOfferAction(offerBtn.dataset.offerAction, offerBtn.dataset.offerId);
      return;
    }

    // Preview controls exist only on preview hosts; ignore them anywhere else.
    if (localPreviewAvailable) {
      if (e.target.closest('[data-preview-celebrate]')) {
        celebrateGoLive();
        return;
      }

      const previewStep = e.target.closest('[data-preview-step]');
      if (previewStep) {
        const target = Number(previewStep.dataset.previewStep);
        state.previewMode = true;
        state.signedIn = target > 1;
        if (target >= 3 && state.discoveredModels.length === 0) {
          const prov = currentProvider();
          state.keyLast4 = '3f9a';
          state.discoveredModels = (prov.supported_models || []).map((m) => ({
            model_id: m.model_id,
            check: { ok: true, latency_ms: 230 },
          }));
          state.selectedModels = new Set(state.discoveredModels.map((m) => m.model_id));
        }
        if (target >= 5 && !isValidEvmAddress(state.payoutAddress)) {
          state.payoutAddress = '0x7a3e00000000000000000000000000000000c91f';
        }
        if (target >= 5) state.payoutLocked = true;
        if (target === 5) {
          state.liveCheckState = 'running';
          state.liveCheckResults = Array.from(state.selectedModels).map((m) => ({ model: m, status: 'live', latency_ms: 245 }));
        }
        if (target >= 6) ensurePreviewOffers();
        if (target === 7 && !state.liveInText) state.liveInText = `Live in ${formatTimer(elapsedSeconds())}.`;
        for (let i = 1; i < target; i++) markStepDone(i);
        state.step = target;
        render();
        if (target === 6) celebrateGoLive();
        return;
      }

      const previewRej = e.target.closest('[data-preview-reject]');
      if (previewRej) {
        state.previewMode = true;
        state.step = 2;
        state.discoverState = 'rejected';
        state.discoverErrorCode = previewRej.dataset.previewReject;
        state.discoverErrorMessage = errorMessage(state.discoverErrorCode);
        render();
        return;
      }

      const previewLive = e.target.closest('[data-preview-live]');
      if (previewLive) {
        state.step = 7;
        state.previewMode = true;
        state.payoutLocked = true;
        if (!isValidEvmAddress(state.payoutAddress)) state.payoutAddress = '0x7a3e00000000000000000000000000000000c91f';
        ensurePreviewOffers();
        const mode = previewLive.dataset.previewLive;
        state.offers = state.offers.map((o, i) => {
          // Mix states across offers so multi-offer rows can be reviewed.
          const apply = i === 0 || mode === 'live';
          if (!apply) return { ...o, status: OFFER_STATUS.ACTIVE, healthy: true };
          if (mode === 'backing_off') return { ...o, status: OFFER_STATUS.ACTIVE, healthy: false, last_error_status: 429 };
          if (mode === 'retired') return { ...o, status: OFFER_STATUS.RETIRED, healthy: false };
          if (mode === 'paused') return { ...o, status: OFFER_STATUS.INACTIVE, healthy: true };
          return { ...o, status: OFFER_STATUS.ACTIVE, healthy: true };
        });
        state.healthLog = mode === 'backing_off'
          ? [
            { event_type: 'backoff', status_code: 429, reason: 'upstream_rate_limited', backoff_seconds: 20 },
            { event_type: 'recovery', status_code: 200, reason: 'live_request_succeeded', backoff_seconds: 0 },
          ]
          : [];
        render();
        return;
      }

      if (e.target.closest('[data-preview-req]')) {
        state.step = 7;
        state.previewMode = true;
        ensurePreviewOffers();
        const earned = Number((0.0018 + Math.random() * 0.0065).toFixed(4));
        const model = state.offers[0]?.model || 'anthropic/claude-opus-5.5';
        state.earnings.requests += 1;
        state.earnings.available_usdc = Number((state.earnings.available_usdc + earned).toFixed(4));
        state.earnings.today_earned_usd = Number((state.earnings.today_earned_usd + earned).toFixed(4));
        state.payouts.available_usdc = state.earnings.available_usdc;
        state.earnings.feed.unshift({
          model,
          prompt_tokens: 920 + Math.floor(Math.random() * 900),
          completion_tokens: 240 + Math.floor(Math.random() * 480),
          latency_ms: 310 + Math.floor(Math.random() * 320),
          seller_earned_usd: earned,
        });
        state.earnings.feed = state.earnings.feed.slice(0, 7);
        render();
        return;
      }
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;

    if (action === 'signin') {
      trackEvent('earn_signin');
      if (state.previewMode) {
        state.signedIn = true;
        startedAt = Date.now();
        markStepDone(1);
        state.step = 2;
        render();
        return;
      }
      if (openSignIn) openSignIn();
      else startGitHubSignIn();
    } else if (action === 'toggle-key-vis') {
      state.showKey = !state.showKey;
      const inp = root.querySelector('#earn-api-key');
      if (inp) inp.type = state.showKey ? 'text' : 'password';
      actionEl.textContent = state.showKey ? 'Hide' : 'Show';
    } else if (action === 'change-key') {
      ephemeralKey = '';
      state.discoverState = 'idle';
      state.discoverErrorCode = '';
      state.step = 2;
      render();
    } else if (action === 'to-step-3') {
      markStepDone(2);
      state.step = 3;
      render();
    } else if (action === 'to-step-4') {
      if (state.selectedModels.size === 0) return;
      trackEvent('pricing_configured', { mode: state.pricingMode });
      markStepDone(3);
      state.step = 4;
      render();
    } else if (action === 'connect-wallet') {
      if (state.payoutLocked) return;
      await connectBaseWallet();
    } else if (action === 'back-to-payout') {
      state.step = 4;
      render();
    } else if (action === 'go-live') {
      if (!isValidEvmAddress(state.payoutAddress)) return;
      if (!state.payoutMethod) trackEvent('payout_address_set', { method: 'paste' });
      markStepDone(4);
      await runLiveCheckAndCreateOffers();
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
      if (Number(state.payouts.available_usdc || 0) <= 0) return;
      await triggerWithdraw();
    } else if (action === 'edit-price') {
      state.step = 3;
      render();
    } else if (action === 'add-offer') {
      if (state.offers.length >= MAX_ACTIVE_OFFERS) return;
      state.discoverState = 'idle';
      state.step = 2;
      render();
    } else if (action === 'open-remove-modal') {
      state.removeTargetId = actionEl.dataset.offerId || '';
      state.showRemoveModal = Boolean(state.removeTargetId);
      render();
    } else if (action === 'close-modal') {
      state.showRemoveModal = false;
      state.removeTargetId = '';
      render();
    }
  };

  const onChange = (e) => {
    const t = e.target;
    if (t.matches('[data-input="provider"]')) {
      state.selectedProviderId = t.value;
      const p = currentProvider();
      if (p.allowed_regions?.length) state.region = p.allowed_regions[0];
      render();
    } else if (t.matches('[data-input="region"]')) {
      state.region = t.value;
    } else if (t.matches('[data-input="project"]')) {
      state.project = t.value.trim();
    } else if (t.matches('[data-input="declaration"]')) {
      state.declarationChecked = t.checked;
      const btn = root.querySelector('[data-btn="discover"]');
      if (btn) btn.setAttribute('aria-disabled', state.declarationChecked ? 'false' : 'true');
      const reason = root.querySelector('.earn-disabled-reason');
      if (reason) reason.style.display = state.declarationChecked ? 'none' : '';
    } else if (t.matches('[data-input="share-pct"]')) {
      state.sharePct = Math.round(payoutFactor('cost_multiplier', t.value) * 100);
      render();
    } else if (t.matches('[data-input="cap"]')) {
      state.capDailyUSD = Math.min(1000000, Math.max(0, Number(t.value) || 0));
    } else if (t.matches('[data-toggle-model]')) {
      const id = t.dataset.toggleModel;
      if (t.checked) state.selectedModels.add(id);
      else state.selectedModels.delete(id);
      render();
    } else if (t.matches('[data-input="payout-address"]')) {
      if (state.payoutLocked) return;
      state.payoutAddress = t.value.trim();
      state.payoutMethod = '';
      render();
    }
  };

  const onSubmit = async (e) => {
    const form = e.target.closest('[data-form="discover"]');
    if (!form) return;
    e.preventDefault();
    if (!state.declarationChecked || state.discoverState === 'checking') return;
    const inp = form.querySelector('#earn-api-key');
    const rawKey = inp ? inp.value : '';
    // Canary safety: immediately clear the key value from the DOM on submit.
    if (inp) inp.value = '';
    if (!rawKey.trim()) {
      state.discoverState = 'rejected';
      state.discoverErrorCode = 'invalid_key';
      state.discoverErrorMessage = errorMessage('invalid_key');
      render();
      return;
    }
    await runDiscover(rawKey);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && state.showRemoveModal) {
      state.showRemoveModal = false;
      state.removeTargetId = '';
      render();
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('submit', onSubmit);
  window.addEventListener('keydown', onKeyDown);

  timerInterval = setInterval(updateTimerDOM, 1000);
  pollInterval = setInterval(() => {
    if (state.step === 7 && !state.previewMode) refreshLiveDashboard();
  }, 10000);

  render();
  loadInitialData();

  return () => {
    destroyed = true;
    ephemeralKey = '';
    clearInterval(timerInterval);
    clearInterval(pollInterval);
    clearTimeout(autoJumpTimeout);
    root.removeEventListener('click', onClick);
    root.removeEventListener('change', onChange);
    root.removeEventListener('submit', onSubmit);
    window.removeEventListener('keydown', onKeyDown);
  };
}
