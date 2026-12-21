# Member tiers rollback (site side)

Internal runbook. Not linked from public pages. It covers what to switch off
and what malibu.tech does afterwards. This repo is public, so keep hostnames,
access steps and credentials out of this file; they live in the operator's
private notes.

**Last updated:** 21 December 2026

## 1. Switch member tiers off (coordinator)

1. In the operator config overlay, set `member_tiers.enabled: false`. Leave the
   discounts and models in place so turning tiers back on is a one-line change.
2. Reload the coordinator with `SIGHUP`. `member_tiers` is SIGHUP-reloadable
   (malibu-core `SPEC-005-billing.md` §5.6.3), so no restart is needed.
3. Check the public catalog: `GET https://malibu.tech/api/mp/v1/plans/catalog`
   must return **no** `member_tiers` key and **must still list** `plans`.
   The site reads "member tiers off" only from that combination (see §3).

What changes in billing: new requests bill at plain pay-as-you-go, deposit
plans can be bought again (`POST /internal/plans/subscribe` stops answering
`410 plans_replaced_by_member_tiers`), and `GET /v1/plans/me` drops `member`.
Requests already admitted keep the rate they were admitted at.

## 2. What the site does on its own

No deploy is needed for these. Each page reads the live catalog on load.

| Surface | With member tiers off |
| --- | --- |
| Console Plans & Billing (`/console/balance/`) | Signed out: re-renders with the legacy plans from the catalog. Signed in: member status disappears and the legacy plan cards come back. |
| `/plans/` | Switches to a neutral state (`applyMemberTiersOff` in `src/plans-page.mjs`): it hides the tier cards and every "Deposit $X for Tier" button, the savings calculator, the member rate card and the member FAQ, replaces the "Up to 12% off" heading and the page title, and shows a notice that usage bills at standard pay-as-you-go and that deposits stay as non-expiring credits, linking to Console Plans & Billing. |
| Model prices on `/plans/`, `/models/` and in the Console | Unchanged: they come from the live rate card, which member tiers never alter. |

`/plans/` keeps the member-tier page (no neutral state) when the catalog request
fails, returns `unavailable`, or returns an empty or malformed body: an outage
is not a rollback. If the catalog stays down during a rollback, ship the
static change in §3.

## 3. What still needs a site change

These parts are server-rendered or static, so they keep the member-tier copy
until a deploy:

- **News banner and feeds:** `public/news.json` (banner text "up to 12% off",
  title and price pill). Retire or replace the entry, then run
  `npm run news:sync`, which rewrites the prerendered banner on every page,
  `public/announcements.json`, `public/whats-new.json` and
  `src/generated/news-fallback.mjs`.
- **`/plans/` head and first paint:** `<title>`, meta description, Open Graph
  and Twitter tags, and the JSON-LD in `plans/index.html` still describe 5% to
  12% off. Crawlers and link previews see these, and so do visitors until the
  script runs. To make the neutral state the server-rendered default, remove
  the `hidden` attribute from the `[data-member-tiers-off]` block and add
  `hidden` to each `[data-member-tiers-only]` block.
- **Other pages that quote member rates:** search the source with
  `rg -n "12% off|member tier|Member Tier" --glob '!dist/**' --glob '!node_modules/**'`
  (`index.html`, `models/`, `vs/`, `content/uncensored/`, `docs/`, `terms/`).
  `test/member-tiers.test.mjs` lists the pages that quote member rates.

## 4. Turning member tiers back on

Set `member_tiers.enabled: true` in the overlay and send `SIGHUP`. `/plans/` and
the Console pick the tiers up on the next page load. Revert any static changes
from §3.
