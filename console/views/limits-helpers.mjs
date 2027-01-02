// Pure display helpers for the Console Limits view.
// Kept free of DOM and fetch so node --test can cover them directly.
import { modelDisplayName } from '../../j/network-routability.mjs';
import { UNLIMITED_PLAN, getPassTierById } from '../../src/plans-data.mjs';

function parseFiniteNonNegative(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function resolveUnlimitedModelName(rawModel) {
  const clean = String(rawModel || '').trim();
  if (!clean) return UNLIMITED_PLAN.modelName;
  const bare = clean.replace(/^[^/]+\//, '').toLowerCase();
  if (bare === UNLIMITED_PLAN.model.toLowerCase()) return UNLIMITED_PLAN.modelName;
  return modelDisplayName(clean);
}

/**
 * Derives the Account Tier and Concurrency Limit cards for Console Limits.
 * Precedence: Unlimited Plan, then Malibu Pass / Pass Plus, then free/PAYG.
 */
export function buildLimitsCards(usage, myPlan, passStatus = null) {
  const q = usage?.quota || {};
  const limit = Number(q.daily_tokens_limit) || 0;
  const usageConcurrency = parseFiniteNonNegative(q.concurrency_limit);
  const unlimitedActive = Boolean(myPlan && !myPlan.unavailable && myPlan.unlimited?.active);
  const passActive = Boolean(passStatus && !passStatus.unavailable && passStatus.active === true);

  if (!unlimitedActive && passActive) {
    const spec = getPassTierById(passStatus.tier);
    const rawSlots = Number(passStatus.max_concurrent_slots);
    const passSlots = Number.isFinite(rawSlots) && rawSlots >= 1 ? Math.floor(rawSlots) : spec.maxConcurrentSlots;
    const rawRpm = Number(passStatus.rpm_limit);
    const passRpm = Number.isFinite(rawRpm) && rawRpm >= 1 ? Math.floor(rawRpm) : spec.rpmLimit;
    const paygFunded = usageConcurrency != null && usageConcurrency > passSlots;

    return {
      unlimitedActive: false,
      passActive: true,
      passSlots,
      passRpm,
      tierLabel: paygFunded ? `${spec.name} + PAYG` : spec.name,
      tierHint: paygFunded
        ? `${passSlots} streams · ${passRpm} RPM + PAYG balance`
        : `Hard monthly cap · ${passRpm} RPM limit`,
      concurrencyValue: String(paygFunded ? usageConcurrency : passSlots),
      concurrencyHint: paygFunded
        ? `${passSlots} on ${spec.name} · ${usageConcurrency} on Pay-As-You-Go`
        : `${spec.name} concurrent streams (${passRpm} RPM)`,
    };
  }

  if (!unlimitedActive) {
    return {
      unlimitedActive: false,
      passActive: false,
      tierLabel: limit > 0 ? 'Free + PAYG' : 'Pay-As-You-Go',
      tierHint: limit > 0 ? '1M free daily tokens + Pay-As-You-Go overflow' : 'Pay-as-you-go balance',
      concurrencyValue: String(q.concurrency_limit ?? '—'),
      concurrencyHint: 'Simultaneous active requests',
    };
  }

  const unlimited = myPlan.unlimited;
  const rawSeats = Number(unlimited.agents);
  const seats = Number.isFinite(rawSeats) && rawSeats >= 1 ? Math.floor(rawSeats) : 1;
  const rawSlots = Number(unlimited.max_concurrent_slots);
  const unlimitedSlots = Number.isFinite(rawSlots) && rawSlots >= 1
    ? Math.floor(rawSlots)
    : seats * UNLIMITED_PLAN.maxConcurrentSlots;
  const modelName = resolveUnlimitedModelName(unlimited.model);
  const paygFunded = usageConcurrency != null && usageConcurrency > unlimitedSlots;

  const seatText = `${seats} ${seats === 1 ? 'seat' : 'seats'}`;
  const tierLabel = paygFunded ? 'Unlimited + PAYG' : 'Unlimited Plan';
  const tierHint = `${seatText} · ${modelName}${paygFunded ? ' + PAYG balance' : ''}`;

  if (!paygFunded) {
    const showFreeTierHint = usageConcurrency != null && usageConcurrency < unlimitedSlots;
    return {
      unlimitedActive: true,
      seats,
      unlimitedSlots,
      tierLabel,
      tierHint,
      concurrencyValue: String(unlimitedSlots),
      concurrencyHint: showFreeTierHint
        ? `Unlimited Plan (${usageConcurrency} on free-tier models)`
        : 'Unlimited Plan concurrent streams',
    };
  }

  return {
    unlimitedActive: true,
    seats,
    unlimitedSlots,
    tierLabel,
    tierHint,
    concurrencyValue: String(usageConcurrency),
    concurrencyHint: `${unlimitedSlots} on Unlimited Plan · ${usageConcurrency} on Pay-As-You-Go`,
  };
}
