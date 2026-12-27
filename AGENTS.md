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

## Translated Pages

`/`, `/plans/`, `/unlimited/` and `/uncensored/` also exist in the languages
listed in `LANGUAGES` (`scripts/build-languages.mjs`). The English pages are the
only source; the build writes the others into `dist/`.

- Changing English text on these pages needs a new entry in every
  `src/<language>/text.json`, or `npm test` fails and names the missing text.
- To add a language: create `src/<language>/` with `locale.mjs`, `runtime.mjs`
  and `text.json`, then register it in `LANGUAGES`, `src/nav.js` and
  `scripts/build-sitemaps.mjs`. Tests catch a missed step.
- `mascot` in `locale.mjs` is that language's sea lion on the home page: 712x756,
  framed like `sea-lion-hero-neutral.webp`. It replaces the Santa-hat one too.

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

`main` is protected: every commit on `main` needs a `test-and-build` success for a
pull request, so every change lands by PR, and the rule applies to admins too.
`pr-reviewer` is advisory: it is not a required check and never blocks a merge.

Auto-merge only when:

- the required `test-and-build` check is `SUCCESS`;
- you have read any bot findings (`gh pr view <num> --comments`) and fixed the ones
  that are real. If `pr-reviewer` is still running, give it up to 5 minutes. The bot
  can be noisy: a finding you judge wrong needs no fix, re-review or approval, and a
  missing, `error` or `failure` status does not hold the merge. If it says content
  was not reviewed (diff too large, binary file, hidden Unicode), check that content
  by hand in the audit;
- the 4-lane audit (Code, Security, Architect, Adversarial) is 0 CRITICAL /
  HIGH / MEDIUM. Run all 4 lanes in Round 1; any lane reporting 0 CRITICAL /
  HIGH / MEDIUM is cleared and skipped in subsequent rounds, so follow-up
  rounds re-run only lanes that reported open findings until all 4 lanes clear
  0 C/H/M. This repo is public: keep audit write-ups private and never post
  audit summaries or findings on GitHub;
- there are no unresolved conflicts, and the user has not asked to hold the PR.

After merge, delete the remote branch and sync local `main`.

`test-and-build` missing or red:

  - On fork and bot PRs, GitHub can hold the `Referral landing` run for approval (`action_required`): read the
    commit, including any `.github/workflows` change, then approve the run on GitHub. If no run exists, resolve
    conflicts with `main` or push a new commit.
  - Fix a real failure in a new commit and re-run a temporary one; never bypass either.
  - Only when GitHub Actions itself is down and a live vulnerability fix cannot wait, an admin may review the head
    commit by hand and run that job's steps (`npm ci`, `npm test`, `npm run build`) on it in a clean
    checkout without GitHub credentials. Then save the current list of required checks, disable auto-merge on every
    other open PR (`gh pr list --json number,autoMergeRequest`, then `gh pr merge <n> --disable-auto`), remove the
    check, merge with `gh pr merge <num> --squash --match-head-commit <reviewed sha>`, and restore the check
    immediately even if the merge fails; record the event privately. The commands below assume `test-and-build` is the
    only required check: keep any other saved check in both.
    `gh api -X PATCH repos/MalibuAI/malibu/branches/main/protection/required_status_checks --input - <<< '{"strict":false,"checks":[]}'`
    then after the merge
    `gh api -X PATCH repos/MalibuAI/malibu/branches/main/protection/required_status_checks --input - <<< '{"strict":false,"checks":[{"context":"test-and-build","app_id":15368}]}'`
    and confirm that `gh api repos/MalibuAI/malibu/branches/main/protection/required_status_checks` lists
    `test-and-build` and every other saved check.

`pr-reviewer` notes (advisory):

  - It reviews PRs automatically, except drafts and PRs from forks, bots, or authors without write access. To ask for
    a review, mark a draft ready first; otherwise read the head commit, then run
    `gh workflow run pr-reviewer.yml -f pr=<num> -f sha=<full head sha>` (add `-f force=true` to review the same head
    again). Never use "Re-run jobs" on these workflows (re-runs are refused), and never cancel
    `PR Review Request` or `PR Reviewer` runs.
  - It reads the PR description, not comments. Keep the description to public-safe facts: test commands and results,
    spec references. Never paste audit content, security analysis, or internal details.
  - Write invisible or bidirectional characters in code and fixtures as escapes (`\u200b`), never as literal characters.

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
