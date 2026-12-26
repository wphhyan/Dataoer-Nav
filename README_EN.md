# Dataoer Nav

<p align="left">
  <a href="./README.md">简体中文</a> · <strong>English</strong>
</p>

[![CI](https://img.shields.io/github/actions/workflow/status/wphhyan/Dataoer-Nav/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white)](https://github.com/wphhyan/Dataoer-Nav/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/wphhyan/Dataoer-Nav?label=Release&logo=github&logoColor=white)](https://github.com/wphhyan/Dataoer-Nav/releases)
[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)
[![Last Commit](https://img.shields.io/github/last-commit/wphhyan/Dataoer-Nav?label=Last%20Commit&logo=git&logoColor=white)](https://github.com/wphhyan/Dataoer-Nav/commits/main)
[![Repo Size](https://img.shields.io/github/repo-size/wphhyan/Dataoer-Nav?label=Repo%20Size)](https://github.com/wphhyan/Dataoer-Nav)
[![Issues](https://img.shields.io/github/issues/wphhyan/Dataoer-Nav?label=Issues)](https://github.com/wphhyan/Dataoer-Nav/issues)
[![Stars](https://img.shields.io/github/stars/wphhyan/Dataoer-Nav?style=flat&logo=github&logoColor=white&label=Stars)](https://github.com/wphhyan/Dataoer-Nav/stargazers)

![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?logo=cloudflareworkers&logoColor=white)
![Cloudflare KV](https://img.shields.io/badge/Cloudflare-KV-F38020?logo=cloudflare&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript 5.8](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![Tailwind CSS 4](https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white)
![Playwright E2E](https://img.shields.io/badge/Playwright-E2E-2EAD33)
![PWA Ready](https://img.shields.io/badge/PWA-Ready-5A0FC8?logo=pwa&logoColor=white)
[![Extension Manifest V3](https://img.shields.io/badge/Extension-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)](extension/README.md)
![i18n 中文 / EN](https://img.shields.io/badge/i18n-%E4%B8%AD%E6%96%87%20%2F%20EN-0969DA)

Dataoer Nav is a personal navigation workspace running on **Cloudflare Workers Static Assets** and **Cloudflare KV**. Built with a Local-First architecture and zero external databases, it delivers instant local responsiveness, multi-device conflict-aware sync, and optional public read-only sharing.

See [CHANGELOG.md](CHANGELOG.md) and [GitHub Releases](https://github.com/wphhyan/Dataoer-Nav/releases) for release history, and [AGENTS.md](AGENTS.md) for AI coding and deployment agent instructions.

**Contents**: [Preview](#preview) · [Architecture](#architecture) · [Core Design](#core-design) · [🚀 Quick Start & Deployment](#-quick-start--deployment) · [Project Structure](#project-structure) · [License](#license)

See [performance checks](docs/PERFORMANCE.md#english) for benchmark and initial asset budgets.

## Preview

Screenshots captured from a live local build with public sample links and mocked sync data.

### Home Dashboard

![Dataoer Nav light home](docs/screenshots/v052-home.png)

Greeting, live clock, site/web search, pinned quick links, and locally persisted recent visits sit at the top. Sidebar categories jump cleanly to exact headings, and the main grid supports detailed cards, simple rows, and compact icon tiles.

| Dark Mode | Multi-Keyword Search & Highlight |
| :---: | :---: |
| [![Dark mode home](docs/screenshots/v052-dark.png)](docs/screenshots/v052-dark.png) | [![Search results and one-click clear](docs/screenshots/v052-search.png)](docs/screenshots/v052-search.png) |

### Custom Content Width

![Width slider and wide cards](docs/screenshots/v052-wide.png)

Adjust page width live from compact grids to wide cards without layout jitter while dragging; mouse wheel scrolling works across both outer gutters.

### Link & Category Management

| Edit Link | Category Manager |
| :---: | :---: |
| [![Link editing, pinning, alternate routes, and AI descriptions](docs/screenshots/v052-edit.png)](docs/screenshots/v052-edit.png) | [![Category sorting, batch selection, hiding, and subcategories](docs/screenshots/v052-categories.png)](docs/screenshots/v052-categories.png) |

### Settings Center

| Site Settings | Appearance & Layout |
| :---: | :---: |
| [![Site settings](docs/screenshots/v052-settings.png)](docs/screenshots/v052-settings.png) | [![Layout, cards, and width settings](docs/screenshots/v052-appearance.png)](docs/screenshots/v052-appearance.png) |
| **AI Assistant** | **Cloud Sync & Data** |
| [![OpenAI-compatible API and local models](docs/screenshots/v052-ai.png)](docs/screenshots/v052-ai.png) | [![Sync status and passwords](docs/screenshots/v052-data.png)](docs/screenshots/v052-data.png) |

### Mobile

<p align="center">
  <img src="docs/screenshots/v052-mobile.png" alt="Mobile navigation home" width="300" />
  <img src="docs/screenshots/v052-mobile-sidebar.png" alt="Mobile category drawer" width="300" />
</p>

## Architecture

```mermaid
flowchart LR
  Browser["Browser Client (React 19 + localStorage)"] -->|Static assets / SPA nav| WorkerAssets["Cloudflare Static Assets (ASSETS)"]
  Browser -->|/api/v1/* (sync/feed/share/tokens...)| WorkerAPI["Cloudflare Worker (worker/index.ts)"]
  Browser -->|GET /favicon/host| FaviconProxy["Same-Origin Favicon Proxy (CSP sandbox + 30d Cache)"]
  WorkerAPI -->|Main data, 30d snapshots, tokens & shares| KV[("Cloudflare KV (YNAV_WORKER_KV)")]
  FaviconProxy -->|5s timeout + MIME check| Upstream["Upstream Favicon Sources"]
```

## Core Design

* **Local-First Persistence & Conflict-Safe Sync**
  * Links, categories, search settings, and theme state live locally for instant interaction. Rapid local edits coalesce into an idle-time write (`requestIdleCallback`) with synchronous flushes on `pagehide`, `beforeunload`, `visibilitychange`, and unmount to prevent data loss. Settings → Data displays a live browser storage meter with warning/critical thresholds.
  * Cloud sync debounces writes by 3 seconds, reuses a single serialization pass across change detection and outbox deduplication, and sends monotonic version numbers with device fingerprints. Concurrent multi-device conflicts trigger an arbitration modal (Local / Cloud / Merge) and automatically back up the overwritten side before resolving.
* **Layered Authentication & Privacy Isolation**
  * Supports **Personal mode** (full password-gated access) and **Webmaster mode** (public read-only showcase with optional edit unlock). `SYNC_PASSWORD` (`X-Sync-Password`) and optional `VIEW_PASSWORD` (`X-View-Password`) are verified server-side using constant-time SHA-256 digest comparison.
  * Write authentication is **fail-closed**: without `SYNC_PASSWORD`, all production write/sync endpoints reject requests (only `localhost` development allows passwordless local writes).
  * Public read-only responses strip `aiConfig`, `privateVault`, device metadata, and hidden categories (including all descendants). The Private Group encrypts links client-side using PBKDF2-SHA256 (100,000 iterations) + AES-256-GCM before syncing.
* **On-Demand Splitting & Security Boundaries**
  * Uses the native system font stack with **zero webfont requests**. Default icons load inline, uncommon Lucide icons load lazily by group, and all 6 Settings tabs, the third-party icon library browser, `@dnd-kit`, and management modals load on demand.
  * Collections over 200 links mount progressively by viewport batch (including while sorting pinned links), with instant category heading alignment in stream mode.
  * Uploaded custom icons auto-resize to max 128px (WebP/PNG). All URLs, bookmark imports, and proxy redirects enforce safe `http/https` protocols and block SSRF/private targets; `/favicon/<host>` enforces `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`.
* **Adaptive Navigation & Mobile Polish**
  * Adjustable page/card width, dark mode, pinned quick links, and locally persisted recent visits (up to 20 items, scrollable, clearable, never synced, and excluding hidden/private links).
  * Compact mobile header (`Menu · Title · Search · Add · More`) preserves room for long site names and moves theme, route switcher, sort, and settings into the overflow menu; toggling mobile search preserves the selected internal/external mode.
* **Self-hosted services**. Open the toolbar or mobile More menu to manage workspace services and check default public URLs. Service selections and expiry dates stay on this device with 30 days of notice. See [scheduled NAS backups](docs/NAS.md#english).
* **Search, Command Palette & AI Helpers**
  * Smart navigation saves dynamic rules per workspace, e.g. `@Development domain:github.com added:7d`, `is:duplicate` and `is:inactive`. Enable tags for `#AI` and `is:untagged`. Local counts start with this version and reset with recent visits. Opening a result saves up to ten recent queries locally. Clear them separately. Click ✨ to send query text to the configured AI service.
  * 🏷️ **Link tags are off by default** and can be enabled anytime under **Settings → Appearance → Show link tags** (up to 20 tags/link, AND/OR filters; existing tags are preserved when hidden).
  * In-memory search index supports multi-term AND (space/comma), OR (`|`), exact phrase (`"..."`), pinyin/initials matching, and highlighted snippets for both public links and unlocked private vault links.
  * `⌘K` / `Ctrl+K` command palette plus `/`, `N`, `1–9`, `?`, `Esc` shortcuts.
  * Native `fetch` AI integration for **OpenAI-compatible APIs** (including Ollama / LM Studio local presets) with preview-before-apply batch organization.
* **Workspaces, Optional Widgets, i18n & Open API**
  * Up to 12 sidebar workspaces, optional note/countdown/weather widgets, full Chinese / English UI, first-run wizard, read-only share links (7/30/90 days or permanent), scoped API tokens (`GET /api/v1/feed`), [MV3 browser extension](extension/README.md) with multi-site capture, keyboard shortcut and Markdown copy, 30-day recycle bin, link health checker, and resilient PWA + persistent sync outbox.

## 🚀 Quick Start & Deployment

> **🤖 You can hand this repository directly to your AI Agent to deploy instead of configuring every parameter manually. However, Cloudflare login/token authorization, confirming the Worker name, supplying your sync password, and the first browser unlock still require your personal confirmation or action.** (See [AGENTS.md](AGENTS.md) for the Agent playbook.)

### 🧰 Built-in Automation Commands

| Command | Purpose |
| :--- | :--- |
| `npm run doctor` | Check Node version, dependencies, lockfile sync, `.gitignore`, Wrangler config, and `dist/` build (`--json`, `--auth`) |
| `npm run setup` | Safely generate gitignored `wrangler.local.toml` without overwriting existing config (`--name`, `--kv-id`, `--custom-domain`, `--non-interactive`, `--force`) |
| `npm run deploy:check` | Pre-deploy gate: check version sync, real KV ID, `dist/` output, and run `wrangler deploy --dry-run` (`--build`, `--json`) |
| `npm run verify -- --url https://your-domain.example` | Post-deploy live check: HTTP 200, entry JS hash vs local build, version string, `sw.js`, `whoami`, and `/api/v1/feed` auth (`--json`) |

### 💻 Local Development

> Prerequisite: **Node.js 22+ LTS** and npm. Frontend dev and local Worker simulation require **no Cloudflare login**; you only need a Cloudflare account to create KV, set secrets, and deploy.

```bash
git clone https://github.com/wphhyan/Dataoer-Nav.git
cd Dataoer-Nav
npm ci

# 1. Check local environment
npm run doctor

# 2. Frontend dev server (http://localhost:3000)
npm run dev

# 3. Full verification (typecheck + unit/Worker tests + production build)
npm run check

# 4. Local Cloudflare Worker + simulated KV (http://localhost:8787, no login needed)
npm run dev:workers

# 5. Playwright end-to-end tests
npm run test:e2e
```

To simulate password protection locally, create a gitignored `.dev.vars` in the repo root and restart `npm run dev:workers`:

```dotenv
SYNC_PASSWORD=your-local-test-password
VIEW_PASSWORD=your-hidden-content-test-password
```

### ☁️ Deploy to Cloudflare Workers

Flow: **Login → Create KV → Setup `wrangler.local.toml` → Pre-deploy check & Deploy → Set `SYNC_PASSWORD` → Verify & Unlock** (→ Optional Custom Domain).

> **Confirm before starting (Agents: ask the user instead of guessing)**
>
> - Active Cloudflare account (and zone hosted in the same account if binding a custom domain).
> - `node -v` is **v22+**.
> - Unique Worker name (default template name is `nav` — confirm it will not overwrite an existing Worker).
> - How `SYNC_PASSWORD` (and optional `VIEW_PASSWORD`) will be supplied without putting secrets in chat, Git, or command arguments.

#### 1. 🔑 Authenticate with Cloudflare

Interactive browser (recommended on local machines):

```bash
npx wrangler login
npx wrangler whoami
```

Headless / remote terminals can use `npx wrangler login --device`.

For Agents / CI (non-interactive): create an API Token in **Cloudflare Dashboard → My Profile → API Tokens** using the **Edit Cloudflare Workers** template (`Workers Scripts: Write`, `Workers KV Storage: Write`, `Account Settings: Read`, `User Details: Read`; add Workers Routes write if binding a custom domain via config), then verify:

```bash
export CLOUDFLARE_API_TOKEN="..."   # never commit or echo
export CLOUDFLARE_ACCOUNT_ID="..."
npx wrangler whoami
```

#### 2. 🗂️ Create KV Namespace & Local Config

```bash
npm run kv:create
```

Copy the 32-character `id` from the output (if `YNAV_WORKER_KV` already exists, inspect with `npx wrangler kv namespace list` and confirm with the user before reusing it so two unrelated sites never share data), then generate `wrangler.local.toml`:

```bash
# Interactive wizard
npm run setup

# Or non-interactive (Agents / scripts)
npm run setup -- --non-interactive --name nav --kv-id <32-char-kv-id>
# Optional custom domain: add --custom-domain nav.example.com
```

`wrangler.local.toml` is ignored by `.gitignore` and `npm run setup` refuses to overwrite an existing file unless `--force` is passed.

#### 3. 🚀 Pre-Deploy Check & Deploy

```bash
npm run deploy:check -- --build
npm run deploy:workers:local
```

`deploy:workers:local` runs `npm run check` (typecheck, unit/Worker tests, Vite build) and deploys `worker/index.ts`, `dist/`, and the KV binding. Look for `Uploaded ...` and `Current Version ID:`.

#### 4. 🔐 Set Sync Password (Required in Production)

Interactive terminal:

```bash
npx wrangler secret put SYNC_PASSWORD -c wrangler.local.toml
# Optional: read-only unlock password for hidden categories in webmaster mode
npx wrangler secret put VIEW_PASSWORD -c wrangler.local.toml
```

Non-interactive / Agent (via stdin — never put passwords in CLI flags):

```bash
printf '%s' "$SYNC_PASSWORD" | npx wrangler secret put SYNC_PASSWORD -c wrangler.local.toml
npx wrangler secret list -c wrangler.local.toml
```

#### 5. ✅ Verify & First Unlock

Run automated post-deploy verification:

```bash
npm run verify -- --url "$SITE_URL"
```

Then open `$SITE_URL` in your browser and enter `SYNC_PASSWORD` on the unlock screen to complete initial setup.

#### 6. 🌐 Bind a Custom Domain (Optional)

Bind via **Cloudflare Dashboard → Workers & Pages → your Worker → Settings → Domains & Routes → Add → Custom Domain**, or pass `--custom-domain nav.example.com` to `npm run setup` / uncomment `routes` in `wrangler.local.toml` and re-run `npm run deploy:workers:local`.

### 🔄 Upgrading to New Versions

You **do not need to re-initialize** when upgrading an existing deployment. Your untracked `wrangler.local.toml`, live `YNAV_WORKER_KV` bookmarks/backups, `SYNC_PASSWORD` / `VIEW_PASSWORD` secrets, and custom domain bindings are all **preserved untouched**.

> Check [CHANGELOG.md](CHANGELOG.md) or [GitHub Releases](https://github.com/wphhyan/Dataoer-Nav/releases) before upgrading to review what changed.

- **Option 1 (Recommended): Automatic deploys via Cloudflare Workers Builds**
  - This is the primary workflow for everyday self-hosters: **fork** this repository and connect your fork under **Cloudflare Dashboard → Workers & Pages → your Worker → Settings → Build**.
  - Whenever a new version is released upstream, simply click **Sync fork → Update branch** on GitHub and Cloudflare will automatically build and deploy the update with no local commands needed.
  - Note: Clicking **Sync fork** on GitHub alone will **not** update your live site unless Git auto-builds are connected in Cloudflare.

- **Option 2 (Developers / Local debugging): Local CLI upgrade**
  - Intended for local development and manual testing. If you forked the repo, click **Sync fork → Update branch** on GitHub first, then run locally:

  ```bash
  git pull
  npm ci
  npm run deploy:workers:local
  ```

  Optionally run `npm run verify -- --url https://your-domain.example` to confirm the live bundle and version.

- **Browser update**: Once deployed, the built-in update detector prompts for a one-click reload to switch to the new version without losing local or cloud data.

#### 🤖 Agent Deployment Checklist

1. Read [AGENTS.md](AGENTS.md), then run `npm ci`, `npm run doctor -- --json`, and `npm run check`.
2. Verify Cloudflare auth via `npx wrangler whoami`; if unauthenticated, ask the user to authorize or set API token env vars.
3. Confirm Worker name, KV namespace creation/reuse, password handling, and optional custom domain with the user.
4. Generate `wrangler.local.toml` via `npm run setup -- --non-interactive --name <name> --kv-id <id>`.
5. Run `npm run deploy:check -- --build --json`, then `npm run deploy:workers:local`.
6. Confirm `SYNC_PASSWORD` is non-empty and set it via stdin; verify secret names only with `npx wrangler secret list -c wrangler.local.toml`.
7. Run `npm run verify -- --url "$SITE_URL" --json`, then hand `$SITE_URL` to the user for browser unlock.
8. Never write tokens, passwords, real KV IDs, or personal domains into tracked files, chat messages, or logs.

### 📋 Bindings & Secrets

| Name | Type | Description |
| :--- | :--- | :--- |
| `YNAV_WORKER_KV` | KV Namespace | Required. Stores main data (`ynav:data:v1`), 30-day backup snapshots, hashed API tokens (`ynav:api-tokens:v1`), and read-only shares (`ynav:share:v1:*`) |
| `SYNC_PASSWORD` | Secret Text | Required in production. Protects sync writes, backups, token/share management, and webmaster edit unlock (fail-closed when unset) |
| `VIEW_PASSWORD` | Secret Text | Optional. Allows visitors in webmaster mode to view hidden categories/links read-only |

## Project Structure

```text
Dataoer-Nav/
├── .github/                    # Issue templates, Dependabot config & GitHub Actions CI
├── AGENTS.md                   # Project playbook for AI coding & deployment agents
├── CONTRIBUTING.md             # Contribution guide & PR checklist
├── SECURITY.md                 # Security policy & private vulnerability reporting
├── README.md                   # Simplified Chinese documentation (default)
├── README_EN.md                # English documentation
├── CHANGELOG.md                # Release changelog
├── scripts/                    # doctor / setup / deploy:check / verify automation scripts
├── public/                     # theme-init.js, PWA manifest, sw.js, _headers (CSP / HSTS)
├── extension/                  # Manifest V3 browser extension
├── tests/                      # Unit & Worker test suites (19 .test.mjs files)
├── e2e/                        # Playwright end-to-end tests (4 spec suites)
├── docs/                       # Roadmap (ROADMAP.md) & README screenshots
├── worker/                     # Modular Cloudflare Worker (index.ts router + 9 domain modules)
├── src/                        # React 19 SPA (components, hooks, on-demand i18n, services, utils)
├── playwright.config.ts        # Playwright configuration
├── vite.config.ts              # Vite build & chunking strategy
└── wrangler.toml               # Cloudflare Workers & Static Assets template config
```

## Caching & Routing Conventions

* **No Stale HTML for Missing Assets**: `wrangler.toml` keeps `not_found_handling = "none"` so the Worker only falls back to `index.html` for browser navigations accepting `text/html`. Missing `/assets/*`, `/favicon/*`, and `/api/*` paths return `404` with `Cache-Control: no-store`.
* **Security & Cache Headers**: `public/_headers` serves hashed `/assets/*` with 1-year `immutable` caching, `/sw.js` with `no-cache`, and sets CSP, HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, and `Cross-Origin-Opener-Policy`.
* **API Routes**: Worker handles 9 exact `/api/v1/*` route groups (`sync`, `ai-proxy`, `meta`, `icon-library`, `health-check`, `feed`, `tokens`, `shares`, `share`) with `Cache-Control: no-store`.

## Contributing, Security & License

- See [CONTRIBUTING.md](CONTRIBUTING.md) for development guidelines, [SECURITY.md](SECURITY.md) for private vulnerability reporting, and [docs/ROADMAP.md](docs/ROADMAP.md) for the evolution roadmap.
- Licensed under [MITNC-1.0](LICENSE) (MIT + No Claude).

Originally forked from [yml2213/Y-Nav](https://github.com/yml2213/Y-Nav).
