# Malibu Agent Guide

This file is the canonical instruction surface for coding agents working in the
Malibu web repo. Keep root guidance compact; put page-specific or channel-
specific rules near the files they govern.

## Project Overview

Malibu is the public web, docs, console, provider-host, and blog surface for the
Malibu distributed inference network. It is a Vite/Node static site with custom
build scripts for blog posts, docs, referral/download checks, and generated
assets.

## Project Structure

- `src/` - shared site source.
- `console/` - buyer console pages, auth, dashboard, keys, team, and UI views.
- `host/` - provider host and troubleshooting pages.
- `docs/` - public docs source.
- `docs-internal/` - internal docs that must not leak into public copy.
- `blog/` - generated blog pages plus `blog/posts/*.md` source posts.
- `content/` - Markdown SEO pages (such as `content/uncensored/*.md` with single-line JSON `faq`/`related` frontmatter, `<!--live:...-->` placeholders like `<!--live:uncensored-table-->`, and routes including `/uncensored/#instant-try`) compiled into `dist/` at build time by `scripts/build-seo.mjs` and validated by `npm run seo:lint`.
- `scripts/` - build, blog, docs, referral, and validation scripts.
- `test/` - Node test files.
- `public/` - public static assets.
- `dist/` - generated output; do not edit by hand.

## 2-Surface Product Boundary

Malibu has exactly two user surfaces. Keep each feature on one of them.

- **`malibu.tech/console` (this repo) is the single Buyer & API surface.** It
  owns billing and credits (USDC/USDT, Card, Member Tiers, Unlimited Plan), API keys and budgets,
  activity and spend debugging, the full model catalog, agent snippets and
  migration pills, and cloud chat and the image and video studios.
  Public pricing naming uses **Pricing** as the umbrella (nav/footer/Console `Pricing & Billing`, keeping the `/plans/` URL), **Member Tiers** (`Starter`, `Builder`, `Pro`, `Max`), and **Unlimited Plan**.
- **`Malibu.app` (`MalibuAI/malibu-apple`) owns only native macOS features:**
  menu bar and local Mac node control, 1-click local Connected Apps config
  writing, and optional local offline chat.
- The Mac app does not rebuild Console buyer screens. It deep-links here, so
  these routes are a contract and must keep loading:
  `/console/balance`, `/console/keys`, `/console/activity`, `/console/models`,
  and `/console/?model=<id>` (opens chat with that model).
  `test/console-deep-links.test.mjs` guards them; update it and the app's
  `MalibuConsoleLink` together if a route moves.

## Setup And Commands

```bash
npm install
npm run dev             # Vite dev server on 127.0.0.1
npm run build           # blog build, Vite build, docs build
npm test                # node --test test/*.test.mjs
npm run blog:build      # regenerate blog pages, sitemap, and feed
npm run blog:lint       # validate blog content
npm run blog:stats      # live Malibu network numbers for blog claims
npm run seo:lint        # validate content/uncensored/*.md frontmatter, links, and copy
npm run docs:validate   # validate docs claims
npm run preview         # local preview server on 127.0.0.1
```

Run the narrowest command that proves your change while iterating, then
`npm run build` before opening a PR when generated output or public pages are
affected.

## Generated Files

Do not hand-edit generated files:

- `dist/**`
- `blog/index.html`
- `blog/<slug>/index.html`
- `public/blog/feed.xml`

For blog posts, edit only `blog/posts/<slug>.md`, then run
`npm run blog:build`. For docs, edit source docs and run the docs build or
validation command.

## Code Style

- Keep the site fast, static, and simple; prefer existing scripts and patterns.
- Use plain Node/Vite conventions already present in the repo.
- Do not add dependencies without explicit approval.
- Do not reformat unrelated files.
- Public copy should be specific, sourced, and free of hype.

## Brand And Public-Content Boundaries

- Malibu is the public product name. Public pages should use Malibu-branded
  URLs such as `https://malibu.tech`, `https://api.malibu.tech/v1`, and
  `https://malibu.tech/docs`.
- Do not expose internal MacProvider, `streamvc`, coordinator, stats, console,
  or operator hostnames in public copy.
- Do not present payouts as investment returns, yield, ROI, dividends,
  interest, guaranteed income, passive income, or projected earnings.
- Source competitor claims and live network numbers. If a fact cannot be
  verified, soften it or remove it.
- Search public copy for `streamvc`, `MacProvider`, and internal hostnames
  before opening a PR that changes marketing, docs, or blog text.

## Blog Work

`blog/CLAUDE.md` contains the detailed blog house style and authoring guide.
Read it before editing `blog/posts/**` or generated blog surfaces. The short
version:

- One post source file lives at `blog/posts/<slug>.md`.
- Clear the thesis, so-what, only-we angle, and depth gate before drafting.
- Use `npm run blog:stats` for live network numbers; never invent stats.
- Run `npm run blog:build`, `npm run blog:lint`, and `npm run build` before a
  blog PR.

## Git Workflow

Use one branch per task, named by scope such as `docs/...`, `fix/...`, or
`feat/...`. Start new work from fresh `origin/main`:

```bash
git fetch origin
git checkout main
git pull origin main
git checkout -b <scope>/<short-name>
```

Before pushing, `git log origin/main..HEAD` must contain only commits for the
current task. If the branch is polluted or already tied to another PR,
cherry-pick the clean commits onto a fresh branch from `origin/main`.

Before push or PR:

```bash
git fetch origin
git status
git branch -vv
gh pr list --head "$(git branch --show-current)" --state all
```

`main` is protected: every commit on `main` needs a `pr-reviewer` success and a
`test-and-build` success for a pull request, so every change lands by PR, and the
rule applies to admins too.

Auto-merge only when:

- the required `pr-reviewer` commit status is `SUCCESS` (the status is the
  gate; the `reviewer: ready` label is informational), and
  `gh pr view <num> --comments` shows no unaddressed bot findings;
- the required `test-and-build` check is `SUCCESS`;
- the 4-lane audit (Code, Security, Architect, Adversarial) is 0 CRITICAL /
  HIGH / MEDIUM. Run all 4 lanes in Round 1; any lane reporting 0 CRITICAL /
  HIGH / MEDIUM is cleared and skipped in subsequent rounds, so follow-up
  rounds re-run only lanes that reported open findings until all 4 lanes clear
  0 C/H/M. This repo is public: keep audit write-ups private and never post
  audit summaries or findings on GitHub;
- there are no unresolved conflicts, and the user has not asked to hold the PR.

After merge, delete the remote branch and sync local `main`.

`pr-reviewer` runbook:

  - **No status, `error`, or a `pending` older than 35 minutes:** first check that no review is still running
    (`gh run list --workflow pr-reviewer.yml --status in_progress` and `--status queued`). Then read the head commit
    and run `gh workflow run pr-reviewer.yml -f pr=<num> -f sha=<full head sha>` (add `-f force=true` for a stale
    `pending`; that does not count as the forced re-review below). The review runs only if `sha` is still the head.
    PRs from forks, bots (Dependabot, automation, PRs opened with `GITHUB_TOKEN`), or authors without write access
    are never reviewed automatically and always need this dispatch; drafts are skipped until ready. A head shared
    with another open PR needs the other PR closed first. Editing the description does not re-run the review.
    Two "review did not finish" or "did not confirm its verdict" `error` results in a row on the same head count as
    a reviewer outage (break-glass); so does downtime of the model API the reviewer uses. Write invisible or
    bidirectional characters in code and fixtures as escapes (`\u200b`), never as literal characters: added literal
    ones fail the review. Never use "Re-run jobs" on these workflows (re-runs are refused); dispatch.
    If someone without write access opens a PR from your branch (before or after you), close it, then dispatch.
  - **A `failure` you believe is wrong:** fix it in a new commit, or add public-safe evidence to the description and
    dispatch once with `-f force=true`. At most one forced re-review per head; if the finding comes back or you
    still disagree, it goes to break-glass with a hand review. Never re-roll the reviewer until it passes. A finding
    counts as addressed only when a later head fixes it or the forced re-review no longer reports it.
  - **Evidence for the bot** goes in the PR description (it does not read comments) and must be public-safe facts
    only: test commands and results, spec references. Never paste audit content, security analysis, or internal
    details; if a rebuttal needs those, use break-glass. For PRs from forks, bots, or authors without write access
    the bot never sees the description, so their false positives go to break-glass.
  - **Break-glass** (admin only; reviewer outage, diff too large or refused, unreviewable binary file,
    hidden-Unicode false alarm, or a false positive that survives a forced re-review): confirm
    `test-and-build` is `SUCCESS` on the head commit, review that commit by hand, save the current list of required
    checks, disable auto-merge on every other open PR (`gh pr list --json number,autoMergeRequest`, then
    `gh pr merge <n> --disable-auto`), remove only the `pr-reviewer` check, merge with
    `gh pr merge <num> --squash --match-head-commit <reviewed sha>`, and restore it immediately even if the
    merge fails; record the event privately. Fixes for live vulnerabilities also use this path rather than waiting
    for a public bot review.
    `gh api -X PATCH repos/MalibuAI/malibu/branches/main/protection/required_status_checks --input - <<< '{"strict":false,"checks":[{"context":"test-and-build","app_id":15368}]}'`
    then after the merge
    `gh api -X PATCH repos/MalibuAI/malibu/branches/main/protection/required_status_checks --input - <<< '{"strict":false,"checks":[{"context":"pr-reviewer","app_id":15368},{"context":"test-and-build","app_id":15368}]}'`
    and confirm that `gh api repos/MalibuAI/malibu/branches/main/protection/required_status_checks` lists both checks and
    matches the saved list. If the saved list had other checks, include them in both commands.
  - **`test-and-build` missing or red:** on fork and bot PRs, GitHub can hold the `Referral landing` run for approval
    (`action_required`), and dispatching `pr-reviewer` does not start it: read the commit, including any
    `.github/workflows` change, then approve the run on GitHub. Fix a real failure in a new commit and re-run a
    temporary one; never bypass either. Only when GitHub Actions itself is down and a live vulnerability fix cannot
    wait, an admin may run that job's steps (`npm ci`, `npm run test:referral`, `npm run build`) locally on the
    reviewed commit, use break-glass with `"checks":[]` in the first command, and restore both checks immediately after.
  - Never cancel `PR Review Request` or `PR Reviewer` runs.

## Verification

- Public site/page change: `npm run build`.
- Blog change: `npm run blog:build`, `npm run blog:lint`, then `npm run build`.
- Docs change: `npm run docs:validate` and `npm run build` when public docs are
  affected.
- Script or test change: `npm test` plus the targeted script command.

Do not claim a skipped, interrupted, or timed-out command passed. Report the
exact command and result.

### Post-Merge Live User-Facing Verification & Surface Sync Gate

Every user-facing change (both **buyer** and **node operator** flows: public
pages, `/verify/`, `/models/`, `/plans/`, `/console/*`, `/host/`, `/docs/`, or
blog) is **not complete at merge**. After merge and deployment, run a live
adversarial check against production (`https://www.malibu.tech`, `/console/`,
`/docs/`, and `https://api.malibu.tech`):

1. **Live browser check:** Load every touched route with console logging from
   start of load. Confirm zero console/CSP errors, zero failed fetches or 404s,
   and clean desktop and mobile layouts.
2. **End-to-end claim & command verification:** Re-derive any displayed
   cryptographic hashes or live metrics and run every copy-pasted CLI or API
   command verbatim against `https://api.malibu.tech`. Never rely solely on unit
   tests or PR summaries.
3. **Cross-surface sync check:** Confirm public web pages, `/console/*`, and
   `/docs/*` (plus `Malibu.app` deep links and node-operator `/host/` docs when
   touched) match live production behavior with no stale copy, broken commands,
   or conflicting specs.
4. **No public announcement before live verification:** Never publish or
   recommend an announcement (X, Discord, Telegram, blog) until the live
   post-deploy check passes cleanly.
