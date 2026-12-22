// Lightweight demand-rank helpers shared by /plans/ and the full model catalog.
// Imports only network-router.mjs so /plans/ never pulls in models-data.mjs.
import { normalizeRouterModels } from './network-router.mjs';

export function positiveIntOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

export function minPositiveRank(a, b) {
  const na = positiveIntOrNull(a);
  const nb = positiveIntOrNull(b);
  if (na != null && nb != null) return Math.min(na, nb);
  return na ?? nb ?? null;
}

export function isTeeModelId(id) {
  return /-tee$/i.test(String(id || '').trim());
}

export function normalizeDemandKey(id) {
  let s = String(id || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[^/]+\//, '');
  s = s.replace(/abliterated/g, 'uncensored');
  s = s.replace(/\bv4-1\b/g, 'v4.1');
  s = s.replace(/\bv2-6\b/g, 'v2.6');
  s = s.replace(/\bk3-1\b/g, 'k3.1');
  s = s.replace(/\bglm-5-3\b/g, 'glm-5.3');
  s = s.replace(/\bglm-5-2\b/g, 'glm-5.2');
  s = s.replace(/\bgpt-6-2\b/g, 'gpt-6.2');
  s = s.replace(/\bgpt-6-1\b/g, 'gpt-6.1');
  s = s.replace(/\bgpt-6-3\b/g, 'gpt-6.3');
  s = s.replace(/\bgpt-5-6\b/g, 'gpt-5.6');
  s = s.replace(/\bsonnet-5-5\b/g, 'sonnet-5.5');
  s = s.replace(/\bopus-5-5\b/g, 'opus-5.5');
  s = s.replace(/\bfable-5-2\b/g, 'fable-5.2');
  s = s.replace(/\bfable-5-1\b/g, 'fable-5.1');
  s = s.replace(/\bgrok-4-7\b/g, 'grok-4.7');
  s = s.replace(/\bqwen-?4-35b-a3b-/g, 'qwen-4-35b-');
  return s;
}

export function buildDemandRankMap(routerStats, { canonicalize = null, aliases = null } = {}) {
  const map = new Map();
  const routerModels = normalizeRouterModels(routerStats?.models);
  for (const rm of routerModels) {
    const rank = positiveIntOrNull(rm?.demand_rank);
    if (rank == null) continue;
    const rawKey = String(rm.id || '').trim().toLowerCase();
    if (!rawKey) continue;
    const rawIsTee = Boolean(rm.tee) || isTeeModelId(rm.id);
    map.set(rawKey, minPositiveRank(map.get(rawKey), rank));

    const normKey = normalizeDemandKey(rm.id);
    if (normKey && isTeeModelId(normKey) === rawIsTee) {
      map.set(normKey, minPositiveRank(map.get(normKey), rank));
    }

    if (aliases || canonicalize) {
      const alias = aliases ? aliases[rawKey] : null;
      const canonicalSlug = alias ? alias.canonicalSlug : (canonicalize ? canonicalize(rm.id) : rm.id);
      const canonKey = String(canonicalSlug || '').trim().toLowerCase();
      if (canonKey && isTeeModelId(canonKey) === rawIsTee) {
        map.set(canonKey, minPositiveRank(map.get(canonKey), rank));
      }
    }
  }
  return map;
}
