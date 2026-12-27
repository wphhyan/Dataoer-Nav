#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  checkPackageVersions,
  findBuiltEntryAsset,
  isPlaceholderKvId,
  isValidKvId,
  isValidWorkerName,
  parseWranglerConfig,
  resolveWranglerConfigPath,
} from './lib/wranglerConfig.mjs';

export function supportsNode(version) {
  const [major, minor] = version.split('.').map(Number);
  return major > 22 || (major === 22 && minor >= 19);
}

export function runDoctor({ cwd = process.cwd(), checkAuth = false, configPath } = {}) {
  const checks = [];
  const add = (id, status, message, hint) => checks.push({ id, status, message, ...(hint ? { hint } : {}) });

  // 1. Node.js version
  if (supportsNode(process.versions.node)) {
    add('node', 'ok', `Node.js v${process.versions.node}`);
  } else {
    add('node', 'error', `Node.js v${process.versions.node} is too old`, 'Upgrade to Node.js 22.19.0 or later for Wrangler.');
  }

  // 2. Dependencies & Wrangler binary
  const wranglerBin = path.join(cwd, 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
  if (fs.existsSync(wranglerBin)) {
    add('dependencies', 'ok', 'Local dependencies and Wrangler CLI are installed');
  } else {
    add('dependencies', 'error', 'Dependencies or Wrangler CLI missing', 'Run `npm ci` (or `npm install`).');
  }

  // 3. Package & lockfile version consistency
  try {
    const versions = checkPackageVersions(cwd);
    if (versions.ok) {
      add('versions', 'ok', `package.json and package-lock.json aligned at v${versions.pkgVersion}`);
    } else {
      add(
        'versions',
        'error',
        `Version mismatch: package.json=${versions.pkgVersion}, lockfile=${versions.lockVersion} / ${versions.lockRootVersion}`,
        'Keep package.json and package-lock.json versions synchronized.'
      );
    }
  } catch (error) {
    add('versions', 'error', `Failed to read package version metadata: ${error.message}`);
  }

  // 4. .gitignore safety check
  const gitignorePath = path.join(cwd, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    const gitignore = fs.readFileSync(gitignorePath, 'utf8');
    const ignoresLocal = /^\s*wrangler\.local\.toml\s*$/m.test(gitignore);
    const ignoresDevVars = /^\s*\.dev\.vars\s*$/m.test(gitignore);
    if (ignoresLocal && ignoresDevVars) {
      add('gitignore', 'ok', 'wrangler.local.toml and .dev.vars are ignored by Git');
    } else {
      add('gitignore', 'warn', 'Personal config or .dev.vars missing from .gitignore', 'Ensure wrangler.local.toml and .dev.vars are listed in .gitignore.');
    }
  }

  // 5. Wrangler config inspection
  const resolvedConfig = resolveWranglerConfigPath(cwd, configPath);
  const relConfig = path.relative(cwd, resolvedConfig) || path.basename(resolvedConfig);
  const isLocalConfig = path.basename(resolvedConfig) === 'wrangler.local.toml';
  if (!fs.existsSync(resolvedConfig)) {
    add('config', 'error', `Wrangler config not found: ${relConfig}`, 'Run `npm run setup` to create wrangler.local.toml.');
  } else {
    const parsed = parseWranglerConfig(fs.readFileSync(resolvedConfig, 'utf8'));
    if (!isValidWorkerName(parsed.name)) {
      add('worker-name', 'error', `Invalid Worker name "${parsed.name}" in ${relConfig}`, 'Use lowercase letters, digits, and hyphens.');
    } else if (parsed.name === 'nav' && isLocalConfig) {
      add('worker-name', 'ok', `Worker name "${parsed.name}" in ${relConfig} (verify it does not collide with another Worker in your account)`);
    } else {
      add('worker-name', 'ok', `Worker name "${parsed.name}" (${relConfig})`);
    }

    if (parsed.notFoundHandling !== 'none') {
      add('assets-routing', 'error', `assets.not_found_handling is "${parsed.notFoundHandling || 'unset'}" in ${relConfig}`, 'Keep not_found_handling = "none" so missing /assets/* return 404 instead of cached HTML.');
    } else {
      add('assets-routing', 'ok', 'Static asset routing uses not_found_handling = "none"');
    }

    if (isValidKvId(parsed.kvId)) {
      add('kv-binding', 'ok', `KV binding ${parsed.kvBinding || 'YNAV_WORKER_KV'} configured in ${relConfig}`);
    } else if (isPlaceholderKvId(parsed.kvId)) {
      add(
        'kv-binding',
        isLocalConfig ? 'error' : 'warn',
        isLocalConfig
          ? `${relConfig} still has a placeholder KV ID ("${parsed.kvId}")`
          : `Using template ${relConfig} (wrangler.local.toml not created yet)`,
        'Create or locate your YNAV_WORKER_KV namespace (`npm run kv:create`), then run `npm run setup`.'
      );
    } else {
      add('kv-binding', 'error', `Invalid KV namespace ID format in ${relConfig}`, 'Expected a 32-character hexadecimal Cloudflare KV namespace ID.');
    }
  }

  // 6. Build output status
  const entryJs = findBuiltEntryAsset(cwd, 'js');
  if (entryJs && fs.existsSync(path.join(cwd, 'dist', 'index.html'))) {
    add('build', 'ok', `Production build ready (dist/assets/${entryJs})`);
  } else {
    add('build', 'warn', 'dist/ build output not found yet', 'Run `npm run build` (or `npm run check`) before `npm run deploy:check`.');
  }

  // 7. Non-interactive env credential presence (never prints values)
  const hasApiToken = Boolean((process.env.CLOUDFLARE_API_TOKEN || '').trim());
  const hasAccountId = Boolean((process.env.CLOUDFLARE_ACCOUNT_ID || '').trim());
  if (hasApiToken && hasAccountId) {
    add('env-auth', 'ok', 'CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are set');
  } else if (hasApiToken || hasAccountId) {
    add('env-auth', 'warn', 'Only one of CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID is set', 'Set both for non-interactive deploys, or use `npx wrangler login`.');
  } else {
    add('env-auth', 'ok', 'Using interactive Wrangler OAuth session (no API token env vars set)');
  }

  if (checkAuth && fs.existsSync(wranglerBin)) {
    const res = spawnSync(wranglerBin, ['whoami'], { cwd, encoding: 'utf8', timeout: 15000 });
    if (res.status === 0) {
      add('wrangler-auth', 'ok', 'Cloudflare Wrangler authentication verified');
    } else {
      add('wrangler-auth', 'warn', 'Wrangler whoami did not return an active session', 'Run `npx wrangler login` or set CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID.');
    }
  }

  const errors = checks.filter(c => c.status === 'error').length;
  const warnings = checks.filter(c => c.status === 'warn').length;
  return { ok: errors === 0, errors, warnings, checks };
}

function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const checkAuth = args.includes('--auth');
  const configIdx = args.indexOf('--config');
  const configPath = configIdx !== -1 ? args[configIdx + 1] : undefined;

  const report = runDoctor({ checkAuth, configPath });
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('Dataoer Nav Environment Doctor\n');
    for (const item of report.checks) {
      const icon = item.status === 'ok' ? '✅' : item.status === 'warn' ? '⚠️' : '❌';
      console.log(`${icon} [${item.id}] ${item.message}`);
      if (item.hint) console.log(`   → ${item.hint}`);
    }
    console.log(`\nSummary: ${report.errors} error(s), ${report.warnings} warning(s).`);
  }
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
