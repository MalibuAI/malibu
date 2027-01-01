import { captureFirstTouchReferral, normalizeReferralSlug } from './referral-attribution.mjs';
import { buildAffiliateSeoSnippets, normalizeRefCode } from './affiliate-seo-kit.mjs';
import { LINK_NAMES_ON, SHARE_POSTS, estimateUnlimitedEarnings, rememberWantedName, shareUrl } from './affiliate-share.mjs';
import {
  API_KEY_STORAGE_KEY,
  clearWalletAuthSession,
  formatShortAddress,
  mountWalletSignInButtons,
  readWalletAuthSession,
} from './wallet-auth.mjs';

const NAME_RULE = 'That name is not available. Use 3 to 32 letters, numbers, - or _.';
const $ = (id) => document.getElementById(id);

function readKey() {
  try {
    return localStorage.getItem(API_KEY_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function formatUsd(v) {
  return v.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function initCalculator() {
  const input = $('aff-people');
  if (!input) return;
  const render = () => {
    const n = Number(input.value);
    const { first, monthly, yearly } = estimateUnlimitedEarnings(n);
    $('aff-people-val').textContent = n === 1 ? '1 person' : `${n} people`;
    $('aff-monthly').textContent = formatUsd(monthly);
    $('aff-first').textContent = formatUsd(first);
    $('aff-yearly').textContent = formatUsd(yearly);
  };
  input.addEventListener('input', render);
  render();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

const CARD_COLORS = { coral: '#F76B57', gold: '#FFC629', deep: '#0C3A45', photo: '#0C3A45' };

// Draws the card at 1080 x 1350 so it can be posted as it is.
async function saveCard(card, link) {
  const W = 1080;
  const H = 1350;
  const pad = 84;
  const kind = card.dataset.card;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  c.fillStyle = CARD_COLORS[kind];
  c.fillRect(0, 0, W, H);
  if (kind === 'photo') {
    const bg = await loadImage('/images/ambassadors/pier.webp');
    const k = Math.max(W / bg.width, H / bg.height);
    c.drawImage(bg, (W - bg.width * k) / 2, (H - bg.height * k) / 2, bg.width * k, bg.height * k);
    const shade = c.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(12,58,69,.3)');
    shade.addColorStop(1, 'rgba(12,58,69,.85)');
    c.fillStyle = shade;
    c.fillRect(0, 0, W, H);
  }
  c.drawImage(await loadImage(card.querySelector('img').getAttribute('src')), pad, pad, 330, 79);
  c.fillStyle = getComputedStyle(card).color;
  await document.fonts?.load("600 126px 'Hanken Grotesk'");
  c.font = "600 126px 'Hanken Grotesk', sans-serif";
  const lines = [];
  for (const word of card.querySelector('b').textContent.split(' ')) {
    const next = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
    if (lines.length && c.measureText(next).width <= W - pad * 2) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  const top = kind === 'photo'
    ? H - pad - 110 - (lines.length - 1) * 134
    : (H - (lines.length - 1) * 134) / 2 + 40;
  lines.forEach((line, i) => c.fillText(line, pad, top + i * 134));
  let size = 54;
  do {
    c.font = `600 ${size}px 'Hanken Grotesk', sans-serif`;
    size -= 2;
  } while (size > 20 && c.measureText(link).width > W - pad * 2);
  c.fillText(link, pad, H - pad);

  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
  if (!blob) throw new Error('no image');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `malibu-${kind}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function initLinkAndPosts() {
  const form = $('aff-claim');
  const input = $('aff-name');
  if (!form || !input) return;
  const btn = $('aff-claim-btn');
  const msg = $('aff-claim-msg');
  input.readOnly = !LINK_NAMES_ON;
  let code = ''; // the signed-in account's active name
  let post = 'X';

  const say = (text, isErr = false) => {
    msg.textContent = text;
    msg.classList.toggle('is-err', isErr);
  };
  const typed = () => normalizeReferralSlug(input.value);
  // Copied links must work, so a name that is not the visitor's own is never copied.
  const isLive = () => Boolean(code) && (!input.value.trim() || typed() === code);

  const draw = () => {
    const url = shareUrl(input.value || code);
    document.querySelectorAll('[data-share-link]').forEach((n) => { n.textContent = url.replace('https://', ''); });
    $('aff-post').textContent = SHARE_POSTS[post](url);
    if (isLive()) btn.textContent = 'Copy my link';
    else btn.textContent = code ? 'Use this name' : 'Get my link';
  };

  const syncAccount = () => {
    const signedIn = Boolean(readKey());
    const wallet = readWalletAuthSession();
    $('aff-account').hidden = !signedIn;
    $('ref-wallet-badge').hidden = !wallet;
    if (wallet) $('ref-wallet-badge').textContent = `${wallet.walletName || 'Wallet'} · ${formatShortAddress(wallet.address)}`;
    if (signedIn) $('aff-signin').hidden = true;
  };

  const setCode = (raw, { keepTyped = false } = {}) => {
    code = normalizeReferralSlug(raw);
    if (!keepTyped) input.value = code;
    syncAccount();
    draw();
    window.dispatchEvent(new CustomEvent('malibu:ref-change', { detail: { slug: code } }));
  };

  const api = async (path, body) => {
    const headers = { Accept: 'application/json', Authorization: `Bearer ${readKey()}` };
    if (body) headers['Content-Type'] = 'application/json';
    const r = await fetch(`/api/mp/v1/affiliate/${path}`, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(data?.error?.message || 'That did not work. Try again in a moment.');
    return data;
  };

  const claim = async (name) => {
    btn.disabled = true;
    try {
      const res = await api('claim-code', { code: name });
      setCode(res.code);
      rememberWantedName('');
      say('Your link is on. Copy it, or use a post below.');
    } catch (err) {
      say(err.message, true);
    } finally {
      btn.disabled = false;
    }
  };

  const askSignIn = (name) => {
    rememberWantedName(name);
    $('aff-signin').hidden = false;
    say('Sign in to turn your link on.');
    $('aff-signin').scrollIntoView({ block: 'center' });
  };

  const load = async (wanted = '') => {
    if (!readKey()) return;
    syncAccount();
    try {
      const me = await api('me');
      setCode(me.code, { keepTyped: Boolean(wanted || input.value.trim()) });
      if (wanted && wanted !== code) await claim(wanted);
      else say('Your link is on. Copy it, or use a post below.');
    } catch {
      say('We could not load your link. Refresh the page or open the Console.', true);
    }
  };

  // Runs fn when the shown link works; otherwise starts the missing step.
  const withLiveLink = async (fn) => {
    if (isLive()) {
      await fn();
      return;
    }
    if (input.value.trim() && !typed()) {
      say(NAME_RULE, true);
      input.focus();
    } else if (!readKey()) {
      askSignIn(typed());
    } else if (code) {
      say('Choose "Use this name" first, so the link works.', true);
      input.focus();
    } else {
      await load(typed());
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (code && typed() && !isLive()) {
      void claim(typed());
      return;
    }
    void withLiveLink(async () => {
      say((await copyText(shareUrl(code))) ? 'Link copied.' : 'Copy was blocked. Select the link to copy it.');
    });
  });
  input.addEventListener('input', draw);

  $('aff-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-post]');
    if (!tab) return;
    post = tab.dataset.post;
    $('aff-tabs').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === tab)));
    draw();
  });
  const copyFromKit = (text, done) => withLiveLink(async () => {
    $('aff-copy-msg').textContent = (await copyText(text())) ? done : 'Copy was blocked. Select the text to copy it.';
  });
  $('aff-copy-post').addEventListener('click', () => { void copyFromKit(() => SHARE_POSTS[post](shareUrl(code)), 'Post copied.'); });
  $('aff-copy-link').addEventListener('click', () => { void copyFromKit(() => shareUrl(code), 'Link copied.'); });

  document.querySelectorAll('[data-card]').forEach((card) => card.addEventListener('click', () => {
    void withLiveLink(async () => {
      try {
        await saveCard(card, shareUrl(code).replace('https://', ''));
        $('aff-card-msg').textContent = 'Image saved.';
      } catch {
        $('aff-card-msg').textContent = 'We could not make the image here. Take a screenshot instead.';
      }
    });
  }));

  $('aff-wallet-signout').addEventListener('click', () => {
    try {
      localStorage.removeItem(API_KEY_STORAGE_KEY);
    } catch { /* storage blocked */ }
    clearWalletAuthSession();
    setCode('');
    say('Signed out.');
  });

  const walletStatus = $('aff-wallet-status');
  mountWalletSignInButtons({
    container: $('aff-wallet-buttons'),
    buttonClass: 'aff-wallet-btn',
    detectedClass: 'is-detected',
    badgeClass: 'aff-wallet-chain',
    notDetectedMessage: (w) => `${w.name} was not found. Unlock or install it, or use GitHub or Google below.`,
    onStatus: (text, isErr) => {
      walletStatus.textContent = text || '';
      walletStatus.hidden = !text;
      walletStatus.classList.toggle('is-err', Boolean(isErr));
    },
    onSignedIn: () => load(typed()),
  }).catch(() => {});

  draw();
  void load();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.setAttribute('readonly', '');
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    const ok = document.execCommand('copy');
    tmp.remove();
    return ok;
  }
}

async function copyTextWithFeedback(text, btn, fallbackLabel) {
  if (!text || !(await copyText(text)) || !btn) return;
  const prev = btn.textContent;
  btn.textContent = 'Copied ✓';
  setTimeout(() => {
    btn.textContent = prev || fallbackLabel;
  }, 1800);
}

export function initSeoKit({ doc = document, win = window } = {}) {
  const refInput = doc.getElementById('seo-kit-ref');
  const urlEl = doc.getElementById('seo-kit-uncensored-url');
  const htmlOut = doc.getElementById('seo-kit-html-out');
  const mdOut = doc.getElementById('seo-kit-md-out');
  const openHubEl = doc.getElementById('seo-kit-open-hub');
  const copyHtmlBtn = doc.getElementById('seo-kit-copy-html');
  const copyMdBtn = doc.getElementById('seo-kit-copy-md');
  if (!refInput || !htmlOut || !mdOut) return null;

  let current = buildAffiliateSeoSnippets(refInput.value);
  const render = (raw) => {
    current = buildAffiliateSeoSnippets(raw);
    if (urlEl) urlEl.textContent = current.isCustom ? current.uncensoredUrl : 'https://malibu.tech/uncensored/';
    if (openHubEl) openHubEl.setAttribute('href', current.isCustom ? `/uncensored/?ref=${encodeURIComponent(current.handle)}` : '/uncensored/');
    htmlOut.textContent = current.htmlBadge;
    mdOut.textContent = current.markdownSnippet;
  };

  refInput.addEventListener('input', () => render(refInput.value));
  win.addEventListener('malibu:ref-change', (ev) => {
    const slug = normalizeRefCode(ev?.detail?.slug || '');
    if (slug && !refInput.value) {
      refInput.value = slug;
    }
    render(refInput.value || slug);
  });

  copyHtmlBtn?.addEventListener('click', () => copyTextWithFeedback(current.htmlBadge, copyHtmlBtn, 'Copy HTML'));
  copyMdBtn?.addEventListener('click', () => copyTextWithFeedback(current.markdownSnippet, copyMdBtn, 'Copy Markdown'));
  render(refInput.value);
  return { getCurrent: () => current };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  captureFirstTouchReferral();
  initCalculator();
  initSeoKit();
  initLinkAndPosts();
}
