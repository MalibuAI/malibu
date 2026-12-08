# Mintlify docs (malibu.tech/docs)

Source for [malibu.tech/docs](https://malibu.tech/docs). Docs are **exported at Vercel build time** and served as static files from `dist/docs/` — no Mintlify GitHub org connection required.

## Local preview

```bash
npm run docs:dev
```

Mintlify dev server for editing. Open the URL printed by the CLI.

## Production build

```bash
npm run docs:build   # export → dist/docs with /docs path prefix
npm run build        # vite site + docs export
```

Vercel runs `npm run build` on deploy. `docs/docs.json` redirects `/` to `/getting-started/introduction`.

## Repository layout

```
docs/
  docs.json                           # Mintlify navigation + branding
  getting-started/introduction.mdx    # Default opening page (/docs)
  status.mdx                          # Live vs planned ledger
  litepaper.mdx                       # Original compute-supply vision (archive)
  ...
scripts/build-docs.mjs
```

## Why not Mintlify GitHub deploy?

MalibuAI org repos may not appear in Mintlify's GitHub picker (private org + app install). Self-hosting the Mintlify **export** on Vercel avoids that dependency while keeping MDX source and `docs.json` in this repo.

Optional: a maintainer can still use Mintlify dashboard editing on a personal account; production on malibu.tech comes from this repo's build.

## Editing rules

- **Getting started** (`getting-started/introduction.mdx`) is the primary entry point for Malibu's uncensored and private AI router.
- **Network status** (`status.mdx`) is the shipped-features ledger.
- Reference pages (API, privacy/security, guides) are the source of truth for integrators.
- **Compute Supply & Legacy Mac Nodes** groups the optional Mac host app, CLI, and original Litepaper vision separately from buyer router docs.
- Run `npm run docs:validate` before merging doc changes to verify links and live-API guardrails.
