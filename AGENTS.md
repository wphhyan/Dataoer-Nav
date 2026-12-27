# AGENTS.md — Dataoer Nav Project Guide for AI Agents

This file defines architecture boundaries, standard workflows, safety guardrails, and product constraints for any AI coding or deployment Agent working on **Dataoer Nav**.

## 1. Architecture & Directory Map

- `src/`: React 19 + TypeScript + Tailwind CSS 4 SPA (Local-First UI, optimistic updates, coalesced idle `localStorage` persistence, lazy-loaded modals/tabs/shares, on-demand i18n in `src/i18n/`).
- `worker/`: Modular Cloudflare Worker (`index.ts` router + `types.ts`, `http.ts`, `auth.ts`, `sync.ts`, `proxies.ts`, `health.ts`, `shares.ts`, `static.ts`, `siteMeta.ts`) serving `/api/v1/*` (sync, backup/restore, AI proxy, site metadata, icon library proxy, health check, feed, tokens, read-only shares), `/favicon/*`, and HTML-only SPA fallback.
- `scripts/`: Deployment & maintenance CLI helpers (`doctor.mjs`, `setup.mjs`, `deploy-check.mjs`, `verify.mjs`, plus `scripts/lib/wranglerConfig.mjs`).
- `tests/`: Node.js built-in unit & Worker tests (`node --test tests/*.test.mjs`).
- `e2e/`: Playwright browser end-to-end tests (`e2e/app.spec.ts`, `e2e/sync.spec.ts`, `e2e/search.spec.ts`, `e2e/anchor.spec.ts`).
- `public/`: Static PWA files (`sw.js`, `manifest.webmanifest`, `theme-init.js`, `_headers`).
- `extension/`: Optional Chrome/Edge Manifest V3 bookmarking extension.

## 2. Standard Commands

| Command | Purpose |
| :--- | :--- |
| `npm ci` | Install exact locked dependencies (requires Node.js 22.19.0+ LTS) |
| `npm run doctor` | Check Node, dependencies, lockfile version sync, `.gitignore`, Wrangler config, and build status (`--json`, `--auth`) |
| `npm run setup` | Create gitignored `wrangler.local.toml` safely without overwriting existing config (`--name`, `--kv-id`, `--custom-domain`, `--non-interactive`, `--force`) |
| `npm run check` | Run TypeScript typecheck (frontend + Worker), all unit/Worker tests, production Vite build, gzip budgets and benchmark smoke tests |
| `npm run test:e2e` | Run all Playwright browser end-to-end tests |
| `npm run dev:workers` | Build and run local Cloudflare Worker + simulated KV on `http://localhost:8787` (no Cloudflare login required) |
| `npm run deploy:check` | Pre-deploy gate: verify version sync, real KV ID, `dist/` presence, and `wrangler deploy --dry-run` (`--template` for CI, `--build`, `--json`) |
| `npm run deploy:workers:local` | Run `npm run check` and deploy using personal `wrangler.local.toml` |
| `npm run verify -- --url <URL>` | Post-deploy live check: HTTP 200, entry JS hash vs local `dist/`, live version string, `sw.js`, `/api/v1/sync?action=whoami`, `/api/v1/feed` (`--json`) |

## 3. Configuration & Secret Boundaries

- **`wrangler.toml`** is the public template. Never commit a real KV namespace ID, custom domain, or account ID to it.
- **`wrangler.local.toml`** and **`.dev.vars`** are personal local files listed in `.gitignore`. Always use `wrangler.local.toml` for personal deployments.
- **Never** print, log, commit, or pass `SYNC_PASSWORD`, `VIEW_PASSWORD`, `CLOUDFLARE_API_TOKEN`, or OAuth tokens in CLI arguments or chat transcripts. Use `printf '%s' "$SYNC_PASSWORD" | npx wrangler secret put SYNC_PASSWORD -c wrangler.local.toml` for non-interactive secret updates, and verify names only via `wrangler secret list`.
- Keep `[assets] not_found_handling = "none"` in Wrangler config. Switching to `"single-page-application"` will cause missing `/assets/*` files to return cached `200` HTML under `immutable` headers.

## 4. Actions That Require Explicit Human Confirmation

Stop and confirm with the user before performing any of the following:
1. **Cloudflare authentication**: Browser login (`wrangler login` / `--device`) or API Token setup (`CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`). Never attempt to bypass login.
2. **Worker name**: Default template name is `nav`. Confirm a unique name so you do not overwrite an unrelated Worker in the user's account.
3. **KV namespace creation or reuse**: Do not silently reuse an existing KV namespace from another deployment without user approval.
4. **Secrets**: `SYNC_PASSWORD` (required for production writes/sync) and optional `VIEW_PASSWORD`.
5. **Live deployments, route/domain changes, or destructive operations** (deleting Workers, KV namespaces, backups, or overwriting `wrangler.local.toml`).
6. **First browser unlock**: After deployment and `verify`, hand the live URL to the user to unlock in their browser.

## 5. Product Guardrails — Do Not Re-introduce Removed Features

Respect deliberate product decisions already made by the owner:
- **OpenAI-compatible AI only**: Do **not** re-add a native Google Gemini provider option or UI. Legacy Gemini configs must remain safely scrubbed locally and blocked from reaching `api.openai.com`.
- **No background glow ("高光动态")**: Do **not** re-add the removed background glow toggle or animation.
- **Link tags are opt-in (default OFF)**: Keep `showTags` defaulting to `false` (toggleable in Settings -> Appearance). Do not re-enable tags by default.
- **System font stack only**: Do **not** re-add `@fontsource/*` or bundled `.woff2` webfonts.
- **Keep Wrangler stable**: Do not migrate `wrangler.toml` / `wrangler.local.toml` to another CLI or database (e.g. D1 / Durable Objects) unless explicitly requested.

## 6. Verification Checklist Before Finishing Code Changes

1. `npx tsc --noEmit --noUnusedLocals && npx tsc -p worker/tsconfig.json --noEmit --noUnusedLocals` passes with 0 errors.
2. `npm run check` passes. See [performance checks](docs/PERFORMANCE.md) for production asset budgets, Worker boundaries and benchmark interpretation.
3. Push the version branch and run `npm run test:e2e` through draft PR CI. Require success on the latest commit before release (including English UI check with zero untranslated Chinese characters).
4. `npm run deploy:check -- --template` passes (or `npm run deploy:check` when `wrangler.local.toml` is configured).
5. When releasing a new version: keep `package.json`, `package-lock.json` (root + `packages[""]`), and `CHANGELOG.md` synchronized; wait for GitHub Actions CI `success` before deploying live; verify live deployment with `npm run verify -- --url <URL>`.
