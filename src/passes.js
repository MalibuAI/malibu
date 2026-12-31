// /passes/: shows whether Malibu Pass and Pass Plus can be bought right now.
// The page never guesses: until the live plan catalog says otherwise it stays on "opens soon".
import { PASS_PLANS, UNLIMITED_SEAT_PRICE_USD, normalizePassCatalog } from './plans-data.mjs';
import { passSalesText } from './pass-sale.mjs';
import { appendAttributionParams } from './referral-attribution.mjs';
import { normalizePassBoard, passInvitesOpen, renderPassBoard } from './pass-board.mjs';
import { fitMonth, passPageState, passTierView, seatRows, tokenLabel } from './passes-state.mjs';
import { wirePassSignIn } from './pass-signin.mjs';
import { loadRateCard } from './rate-card-source.mjs';

const root = document.querySelector('.psp');
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const CHAIR = '<svg viewBox="0 0 60 56"><rect class="chair" x="11" y="3" width="38" height="36" rx="11"/><g class="who"><circle cx="30" cy="15" r="8.5"/><path d="M15 41c0-10 6-15 15-15s15 5 15 15z"/></g><rect class="cush" x="9" y="36" width="42" height="13" rx="6"/><rect class="chair" x="3" y="25" width="10" height="26" rx="5"/><rect class="chair" x="47" y="25" width="10" height="26" rx="5"/></svg>';

function drawSeats(lot, total) {
  lot.querySelector('[data-seats]').classList.toggle('few', total <= 10);
  let i = 0;
  lot.querySelector('[data-seats]').innerHTML = seatRows(total)
    .map((n) => `<div class="row">${Array.from({ length: n }, () => `<span class="seat free" style="--i:${i++ % 10}">${CHAIR}</span>`).join('')}</div>`)
    .join('');
}

function fillSeats(lot, taken) {
  lot.querySelectorAll('.seat').forEach((seat, i) => {
    seat.className = `seat ${i < taken ? 'taken' : 'free'}${i === taken ? ' next' : ''}`;
  });
}

/** Seats people into the taken chairs one by one, once the card is on screen. */
function playFill(lot, taken) {
  if (calm || !taken || !('IntersectionObserver' in window)) {
    fillSeats(lot, taken);
    return;
  }
  const seen = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    seen.disconnect();
    let n = 0;
    const timer = setInterval(() => {
      n += 1;
      fillSeats(lot, n);
      if (n >= taken) clearInterval(timer);
    }, 120);
  }, { threshold: 0.35 });
  seen.observe(lot);
}

function render(data) {
  const catalog = normalizePassCatalog(data);
  root.dataset.state = passPageState(catalog);
  // The invite rules show only while inviting friends works.
  root.toggleAttribute('data-line', passInvitesOpen(catalog));
  renderPassBoard(root.querySelector('[data-board]'), normalizePassBoard(data?.pass));
  const saleText = passSalesText(catalog.tiers);
  root.toggleAttribute('data-sale', Boolean(saleText));
  for (const el of root.querySelectorAll('[data-sale-text]')) el.textContent = saleText;
  for (const plan of PASS_PLANS) {
    const view = passTierView(plan, catalog, data);
    const lot = root.querySelector(`[data-lot="${plan.id}"]`);
    drawSeats(lot, view.chairs);
    playFill(lot, view.taken);
    lot.toggleAttribute('data-sold', view.soldOut);
    lot.querySelector('.count').toggleAttribute('data-word', view.soldOut);
    lot.querySelector('[data-count-num]').textContent = view.countNumber;
    lot.querySelector('[data-count-label]').textContent = view.countLabel;
    lot.querySelector('[data-lot-go]').textContent = view.lotLabel;
    // The hero does not advertise a sold-out Pass.
    root.querySelector(`[data-hero="${plan.id}"]`).toggleAttribute('data-off', view.soldOut || view.waitlistOnly === true);

    const buy = root.querySelector(`[data-buy="${plan.id}"]`);
    buy.querySelector('[data-left]').textContent = view.seatsText;
    const old = buy.querySelector('[data-cta]');
    const cta = document.createElement(view.href ? 'a' : 'span');
    cta.className = old.className;
    cta.dataset.cta = '';
    cta.textContent = view.ctaLabel;
    if (view.href) cta.href = appendAttributionParams(view.href, window.location.search);
    else cta.setAttribute('aria-disabled', 'true');
    old.replaceWith(cta);
  }
}

root.querySelector('#copy').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  try {
    await navigator.clipboard.writeText(root.querySelector('#p').textContent);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Select and copy';
  }
  setTimeout(() => { button.textContent = 'Copy prompt'; }, 1500);
});

const usd = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
const cents = (n) => Math.round(n * 100) / 100;
const sliders = [...root.querySelectorAll('[data-in]')];
function showFit() {
  const tokens = {};
  for (const el of sliders) {
    const label = tokenLabel(Number(el.value));
    tokens[el.dataset.in] = Number(el.value);
    el.style.setProperty('--at', `${(el.value / el.max) * 100}%`);
    el.setAttribute('aria-valuetext', `${label} tokens`);
    root.querySelector(`[data-out="${el.dataset.in}"]`).textContent = label;
  }
  const { plan, peakUsd, offPeakUsd, share } = fitMonth(tokens, PASS_PLANS);
  const name = plan ? plan.name : 'Malibu Unlimited';
  const set = (key, text) => { root.querySelector(`[data-fit-${key}]`).textContent = text; };
  set('name', name);
  set('price', usd(plan ? plan.priceUsd : UNLIMITED_SEAT_PRICE_USD));
  set('peak', usd(cents(peakUsd)));
  set('off', usd(cents(offPeakUsd)));
  set('use-label', plan ? `Share of your ${plan.shortName}` : 'Monthly cap');
  set('use', plan ? `${share}%` : 'None');
  set('link', `See ${name}`);
  root.querySelector('[data-fit-link]').setAttribute('href', plan ? '#plans' : '/unlimited/');
}
for (const el of sliders) el.addEventListener('input', showFit);
showFit();

// Pay-as-you-go prices in the FAQ follow the live rate card.
loadRateCard((url) => fetch(url, { credentials: 'omit' }).then((res) => {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}), '/api/mp').then((card) => {
  const row = card?.rows?.['deepseek/deepseek-v4.1-flash-1214'];
  for (const el of root.querySelectorAll('[data-rate]')) {
    const rate = row?.[el.dataset.rate];
    if (rate > 0) el.textContent = `$${Number((rate / 1e6).toFixed(5))}`;
  }
}).catch(() => {});

function openLimits() {
  if (window.location.hash === '#limits') document.getElementById('limits').open = true;
}
window.addEventListener('hashchange', openLimits);
for (const link of root.querySelectorAll('a[href="#limits"]')) {
  link.addEventListener('click', () => { document.getElementById('limits').open = true; });
}
openLimits();

wirePassSignIn();
render(null);
fetch('/api/mp/v1/plans/catalog', { headers: { Accept: 'application/json' } })
  .then((res) => (res.ok ? res.json() : null))
  .then((data) => {
    if (!data) return;
    render(data);
    // The section was hidden when the page opened.
    if (window.location.hash === '#leaderboard') document.getElementById('leaderboard').scrollIntoView();
  })
  .catch(() => {});
