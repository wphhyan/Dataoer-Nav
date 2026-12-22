#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { findBuiltEntryAsset } from './lib/wranglerConfig.mjs';

export async function runVerify({
  url,
  cwd = process.cwd(),
  expectedVersion,
  skipLocalHash = false,
  fetchImpl = globalThis.fetch,
} = {}) {
  const checks = [];
  const add = (id, status, message) => checks.push({ id, status, message });

  if (!url || !/^https?:\/\//i.test(url)) {
    add('url', 'error', 'Missing or invalid --url (must start with http:// or https://)');
    return { ok: false, errors: 1, checks };
  }

  const baseUrl = url.replace(/\/+$/, '');
  let targetVersion = expectedVersion;
  if (!targetVersion) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'));
      targetVersion = pkg.version || '';
    } catch {
      targetVersion = '';
    }
  }

  // 1. Homepage HTML & security headers
  let liveJs = null;
  try {
    const homeRes = await fetchImpl(`${baseUrl}/`);
    if (homeRes.status !== 200) {
      add('homepage', 'error', `GET / returned HTTP ${homeRes.status}`);
    } else {
      const html = await homeRes.text();
      const jsMatch = html.match(/assets\/(index-[^"]+\.js)/);
      liveJs = jsMatch ? jsMatch[1] : null;
      const csp = homeRes.headers.get('content-security-policy');
      add('homepage', 'ok', `GET / returned 200${csp ? ' with CSP header' : ''}`);
      if (!liveJs) {
        add('entry-asset', 'error', 'Could not locate assets/index-*.js reference in homepage HTML');
      }
    }
  } catch (error) {
    add('homepage', 'error', `Failed to fetch homepage: ${error.message}`);
  }

  // 2. Entry JS hash match & version string
  if (liveJs) {
    if (!skipLocalHash) {
      const localJs = findBuiltEntryAsset(cwd, 'js');
      if (localJs) {
        if (localJs === liveJs) {
          add('asset-hash', 'ok', `Live entry ${liveJs} matches local dist/ build`);
        } else {
          add('asset-hash', 'error', `Entry hash mismatch: live=${liveJs}, local=${localJs}`);
        }
      } else {
        add('asset-hash', 'warn', `Live entry is ${liveJs} (local dist/ not found for hash comparison)`);
      }
    }

    try {
      const jsRes = await fetchImpl(`${baseUrl}/assets/${liveJs}`);
      if (jsRes.status !== 200) {
        add('entry-js', 'error', `GET /assets/${liveJs} returned HTTP ${jsRes.status}`);
      } else {
        const jsBody = await jsRes.text();
        if (targetVersion) {
          if (jsBody.includes(targetVersion)) {
            add('version', 'ok', `Live bundle contains expected version v${targetVersion}`);
          } else {
            add('version', 'error', `Live bundle ${liveJs} does not contain expected version v${targetVersion}`);
          }
        } else {
          add('entry-js', 'ok', `Fetched live bundle ${liveJs}`);
        }
      }
    } catch (error) {
      add('entry-js', 'error', `Failed to fetch /assets/${liveJs}: ${error.message}`);
    }
  }

  // 3. Service Worker check
  try {
    const swRes = await fetchImpl(`${baseUrl}/sw.js`);
    if (swRes.status !== 200) {
      add('service-worker', 'error', `GET /sw.js returned HTTP ${swRes.status}`);
    } else {
      const swBody = await swRes.text();
      const versionMatch = swBody.match(/dataoer-nav-v\d+/);
      const hasLimits = /MAX_ASSET_ENTRIES/.test(swBody) && /MAX_RUNTIME_ENTRIES/.test(swBody);
      if (versionMatch && hasLimits) {
        add('service-worker', 'ok', `Service Worker active (${versionMatch[0]}, bounded caches)`);
      } else {
        add('service-worker', 'warn', 'Service Worker reachable but missing expected cache version/limits');
      }
    }
  } catch (error) {
    add('service-worker', 'error', `Failed to fetch /sw.js: ${error.message}`);
  }

  // 4. Sync auth endpoint check
  let passwordRequired = null;
  try {
    const whoamiRes = await fetchImpl(`${baseUrl}/api/v1/sync?action=whoami`);
    if (whoamiRes.status !== 200) {
      add('sync-whoami', 'error', `GET /api/v1/sync?action=whoami returned HTTP ${whoamiRes.status}`);
    } else {
      const payload = await whoamiRes.json();
      passwordRequired = Boolean(payload?.passwordRequired);
      if (payload?.success) {
        add(
          'sync-whoami',
          passwordRequired ? 'ok' : 'warn',
          `Sync API healthy (passwordRequired=${passwordRequired}, viewPasswordRequired=${Boolean(payload?.viewPasswordRequired)})`
        );
      } else {
        add('sync-whoami', 'error', 'Sync whoami did not return success=true');
      }
    }
  } catch (error) {
    add('sync-whoami', 'error', `Failed to verify /api/v1/sync?action=whoami: ${error.message}`);
  }

  // 5. Feed auth & cache-control check
  try {
    const feedRes = await fetchImpl(`${baseUrl}/api/v1/feed`);
    const cacheControl = (feedRes.headers.get('cache-control') || '').toLowerCase();
    const hasNoStore = cacheControl.includes('no-store');
    if (feedRes.status === 401 && hasNoStore) {
      add('feed-auth', 'ok', 'Unauthenticated /api/v1/feed returns 401 with Cache-Control: no-store');
    } else if (feedRes.status === 200 && hasNoStore) {
      add('feed-auth', 'ok', 'Public /api/v1/feed (webmaster mode) returns 200 with Cache-Control: no-store');
    } else {
      add('feed-auth', 'error', `Unexpected /api/v1/feed response: HTTP ${feedRes.status}, Cache-Control="${cacheControl || 'missing'}"`);
    }
  } catch (error) {
    add('feed-auth', 'error', `Failed to verify /api/v1/feed: ${error.message}`);
  }

  const errors = checks.filter(c => c.status === 'error').length;
  const warnings = checks.filter(c => c.status === 'warn').length;
  return { ok: errors === 0, errors, warnings, url: baseUrl, liveJs, checks };
}

function parseFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--') ? args[idx + 1] : '';
}

async function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const skipLocalHash = args.includes('--skip-local-hash');
  const url = parseFlag(args, '--url') || process.env.SITE_URL || '';
  const expectedVersion = parseFlag(args, '--expected-version') || undefined;

  const report = await runVerify({ url, expectedVersion, skipLocalHash });
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Dataoer Nav Live Verification (${report.url || 'no URL'})\n`);
    for (const item of report.checks) {
      const icon = item.status === 'ok' ? '✅' : item.status === 'warn' ? '⚠️' : '❌';
      console.log(`${icon} [${item.id}] ${item.message}`);
    }
    console.log(`\nResult: ${report.ok ? 'VERIFIED' : `FAILED (${report.errors} error(s))`}`);
  }
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
