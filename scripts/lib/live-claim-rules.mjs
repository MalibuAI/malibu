/**
 * Shared rules for detecting stale or contradictory claims across Malibu
 * source files (docs/, console/, index.html) and live rendered pages.
 */

export const STALE_LIVE_CLAIM_RULES = [
  {
    id: 'unconditional-every-account-1m',
    pattern: /\bevery account (?:starts with|gets)\s+(?:1,000,000|1m)\s+free tokens\b/i,
    message: 'Do not claim "every account starts with/gets 1M free tokens" — empty new wallets and keyless prepaid keys start in prepaid mode',
  },
  {
    id: 'unconditional-each-api-account-1m',
    pattern: /\beach api account gets\s+(?:1,000,000|1m)\s+free tokens\b/i,
    message: 'Do not claim "each API account gets 1M free tokens" without noting wallet/prepaid eligibility',
  },
  {
    id: 'prepaid-hint-claims-1m',
    pattern: /affiliate & paid base usdc access \(1m free tokens\/day\)/i,
    message: 'Prepaid USDC inferPlan hint must not claim unconditional 1M free tokens/day',
  },
  {
    id: 'buyer-withdrawals',
    pattern: /deposits (?:and|&(?:amp;)?) withdrawals|\(and withdrawable\)|withdraw unused|unused (?:prepaid |buyer )?balances can be withdrawn/i,
    message: 'Do not claim buyers can withdraw balances: unused balances cannot be withdrawn (see /terms/)',
  },
  {
    id: 'wrong-host-stats-404',
    pattern: /404 by design|wrong host|gateway 404 is expected/i,
    message: 'Do not treat buyer-host rate-card/stats 404 as intended — those routes belong on api.malibu.tech',
  },
];

/** Strip inline markdown/HTML emphasis before matching so rendered Mintlify/Vite pages match identically. */
export function normalizeClaimText(raw, { stripHtml = true } = {}) {
  const text = String(raw || '');
  const withoutTags = stripHtml ? text.replace(/<[^>]+>/g, ' ') : text;
  return withoutTags
    .replace(/\*\*|__/g, '')
    .replace(/\s+/g, ' ');
}

export function findStaleClaimViolations(targetLabel, rawText) {
  const isScriptFile = /\.(?:m?js|cjs)$/i.test(String(targetLabel || ''));
  const variants = [normalizeClaimText(rawText, { stripHtml: false })];
  if (!isScriptFile) {
    // Strip HTML outside <script> tags so formatted HTML/MDX matches while inline JS `<`/`>` expressions stay intact.
    const withoutInlineScripts = String(rawText || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ');
    variants.push(normalizeClaimText(withoutInlineScripts, { stripHtml: true }));
  }
  const seenRules = new Set();
  const violations = [];
  for (const text of variants) {
    for (const rule of STALE_LIVE_CLAIM_RULES) {
      if (seenRules.has(rule.id)) continue;
      if (rule.pattern.test(text)) {
        seenRules.add(rule.id);
        violations.push({
          target: targetLabel,
          ruleId: rule.id,
          message: rule.message,
        });
      }
    }
  }
  return violations;
}
