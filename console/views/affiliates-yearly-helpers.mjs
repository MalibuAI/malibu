import { formatUsd } from './balance-helpers.mjs';
import { formatDay } from './buyer-gifts.mjs';

export function yearlyTermsStarted(dash, nowMs = Date.now()) {
  const since = Date.parse(dash?.new_terms_since_utc || '');
  return Number.isFinite(since) && since <= nowMs;
}

const STATUS_LABELS = {
  available: 'Ready', withdrawn: 'Paid out', converted: 'Paid out', void: 'Cancelled',
};

const COMMISSION_KINDS = { unlimited: 'Unlimited', card_usage: 'Pay-as-you-go, card' };

/** Both commission ledgers as one list, newest first. */
export function earningRows(dash) {
  const rows = [
    ...(dash?.commission_ledger || []).map((r) => ({
      at: r.accrued_at_utc,
      what: COMMISSION_KINDS[r.kind] || 'Other',
      spend: r.spend_credits,
      rate: r.rate_bps,
      earned: r.commission_credits - (r.reversed_credits || 0),
      status: r.reversed_credits > 0 && r.reversed_credits >= r.commission_credits ? 'void' : r.status,
      readyAt: r.mature_at_utc,
    })),
    ...(dash?.ledger || []).map((r) => ({
      at: r.accrued_at_utc,
      what: 'Pay-as-you-go, crypto',
      spend: r.paid_spend_credits,
      rate: r.rate_bps,
      earned: r.commission_credits,
      status: r.status,
    })),
  ];
  return rows
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0))
    .map((r) => ({
      ...r,
      status: r.status === 'pending'
        ? (formatDay(r.readyAt) ? `Ready ${formatDay(r.readyAt)}` : 'On hold')
        : STATUS_LABELS[r.status] || String(r.status || ''),
      good: r.status === 'available',
    }));
}

/** One sentence on what happens next with the USDC payout. */
export function payoutNote(dash, wallet) {
  const min = Number(dash?.min_withdrawal_usdc || 50);
  const ready = Number(dash?.available_usdc || 0);
  const prepared = Number(dash?.prepared_payout_usdc || 0);
  if (prepared > 0) return `${formatUsd(prepared)} in USDC is being sent to your wallet.`;
  if (ready < min) return `We send USDC once a month when you have ${formatUsd(min)} ready. You need ${formatUsd(min - ready)} more.`;
  return wallet
    ? `${formatUsd(ready)} is ready. We will send it in USDC with the next monthly payout.`
    : `${formatUsd(ready)} is ready. Add your Base wallet so we can send it.`;
}
