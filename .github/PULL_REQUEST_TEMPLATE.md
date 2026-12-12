## Summary

<!-- What changed and why. -->

## Verification

- [ ] `npm test`
- [ ] `npm run docs:validate` (when `docs/` or public claims change)
- [ ] `npm run build`

## Post-Merge Live User-Facing Sync Check

<!-- Required for every buyer- or node-operator-facing change before declaring done or announcing. -->

- [ ] **Live browser check:** After merge and Vercel deploy, load affected URLs on `https://www.malibu.tech` (`/verify/`, `/models/`, `/console/*`, `/host/`, `/docs/`) with console logging enabled from start of load (0 console/CSP errors, 0 failed fetches/404s, clean desktop & mobile layout).
- [ ] **Verbatim claim & command proof:** Re-derive any displayed cryptographic hashes/metrics and run copy-pasted CLI/API commands verbatim against live `https://api.malibu.tech`.
- [ ] **Web + Docs + Console sync:** Confirm public pages, `/console/*`, and `/docs/*` (and `Malibu.app` / `/host/` node-operator docs when touched) reflect the same live behavior with zero stale copy.
