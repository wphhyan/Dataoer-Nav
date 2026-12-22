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

export function runDeployCheck({
  cwd = process.cwd(),
  configPath,
  allowTemplate = false,
  buildIfMissing = false,
  skipDryRun = false,
  requireSyncPasswordEnv = false,
} = {}) {
  const checks = [];
  const add = (id, status, message, hint) => checks.push({ id, status, message, ...(hint ? { hint } : {}) });

  // 1. Version alignment
  try {
    const versions = checkPackageVersions(cwd);
    if (versions.ok) {
      add('versions', 'ok', `Version v${versions.pkgVersion} aligned across package.json and package-lock.json`);
    } else {
      add('versions', 'error', `Version mismatch (${versions.pkgVersion} vs ${versions.lockVersion})`, 'Synchronize package.json and package-lock.json before deploying.');
    }
  } catch (error) {
    add('versions', 'error', `Failed to verify package versions: ${error.message}`);
  }

  // 2. Config validation
  const resolvedConfig = resolveWranglerConfigPath(cwd, configPath || (allowTemplate ? 'wrangler.toml' : undefined));
  const relConfig = path.relative(cwd, resolvedConfig) || path.basename(resolvedConfig);
  if (!fs.existsSync(resolvedConfig)) {
    add('config', 'error', `Config file not found: ${relConfig}`, 'Run `npm run setup` to create wrangler.local.toml.');
  } else {
    const parsed = parseWranglerConfig(fs.readFileSync(resolvedConfig, 'utf8'));
    if (!isValidWorkerName(parsed.name)) {
      add('worker-name', 'error', `Invalid Worker name "${parsed.name}" in ${relConfig}`);
    } else {
      add('worker-name', 'ok', `Worker "${parsed.name}" (${relConfig})`);
    }

    if (parsed.notFoundHandling !== 'none') {
      add('assets-routing', 'error', `assets.not_found_handling must be "none" (found "${parsed.notFoundHandling || 'unset'}")`);
    } else {
      add('assets-routing', 'ok', 'assets.not_found_handling = "none" verified');
    }

    if (isValidKvId(parsed.kvId)) {
      add('kv-id', 'ok', `Valid KV namespace ID configured for ${parsed.kvBinding || 'YNAV_WORKER_KV'}`);
    } else if (allowTemplate && isPlaceholderKvId(parsed.kvId)) {
      add('kv-id', 'ok', 'Template placeholder KV ID allowed (--template mode)');
    } else {
      add(
        'kv-id',
        'error',
        `Config ${relConfig} does not have a real 32-char KV namespace ID ("${parsed.kvId}")`,
        'Create a KV namespace (`npm run kv:create`) and run `npm run setup` to generate wrangler.local.toml.'
      );
    }
  }

  // 3. Optional non-interactive password env check (never reads or prints value)
  if (requireSyncPasswordEnv) {
    if ((process.env.SYNC_PASSWORD || '').trim()) {
      add('sync-password-env', 'ok', 'SYNC_PASSWORD environment variable is non-empty');
    } else {
      add('sync-password-env', 'error', 'SYNC_PASSWORD environment variable is empty', 'Provide a non-empty SYNC_PASSWORD before running non-interactive secret put.');
    }
  }

  // 4. Build output existence
  let entryJs = findBuiltEntryAsset(cwd, 'js');
  if ((!entryJs || !fs.existsSync(path.join(cwd, 'dist', 'index.html'))) && buildIfMissing) {
    const buildRes = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], { cwd, encoding: 'utf8' });
    if (buildRes.status === 0) {
      entryJs = findBuiltEntryAsset(cwd, 'js');
    } else {
      add('build', 'error', 'Automatic `npm run build` failed', (buildRes.stderr || buildRes.stdout || '').trim().slice(0, 300));
    }
  }

  if (entryJs && fs.existsSync(path.join(cwd, 'dist', 'index.html'))) {
    add('dist', 'ok', `dist/ ready (entry: assets/${entryJs})`);
  } else {
    add('dist', 'error', 'dist/ production build missing', 'Run `npm run build` (or pass `--build` to deploy:check) before running wrangler deploy --dry-run.');
  }

  // 5. Wrangler dry-run
  const hasBlockingError = checks.some(c => c.status === 'error');
  if (!skipDryRun && !hasBlockingError) {
    const wranglerBin = path.join(cwd, 'node_modules', '.bin', process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler');
    if (!fs.existsSync(wranglerBin)) {
      add('dry-run', 'error', 'Wrangler CLI not found in node_modules', 'Run `npm ci` first.');
    } else {
      const res = spawnSync(wranglerBin, ['deploy', '--dry-run', '-c', resolvedConfig], {
        cwd,
        encoding: 'utf8',
        timeout: 60000,
      });
      if (res.status === 0) {
        add('dry-run', 'ok', `wrangler deploy --dry-run passed (${relConfig})`);
      } else {
        add('dry-run', 'error', `wrangler deploy --dry-run failed (exit ${res.status})`, (res.stderr || res.stdout || '').trim().slice(0, 400));
      }
    }
  }

  const errors = checks.filter(c => c.status === 'error').length;
  return { ok: errors === 0, errors, config: relConfig, checks };
}

function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const allowTemplate = args.includes('--template');
  const buildIfMissing = args.includes('--build');
  const skipDryRun = args.includes('--skip-dry-run');
  const requireSyncPasswordEnv = args.includes('--require-password-env');
  const configIdx = args.indexOf('--config');
  const configPath = configIdx !== -1 ? args[configIdx + 1] : undefined;

  const report = runDeployCheck({
    configPath,
    allowTemplate,
    buildIfMissing,
    skipDryRun,
    requireSyncPasswordEnv,
  });

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('Dataoer Nav Pre-Deploy Check\n');
    for (const item of report.checks) {
      const icon = item.status === 'ok' ? '✅' : item.status === 'warn' ? '⚠️' : '❌';
      console.log(`${icon} [${item.id}] ${item.message}`);
      if (item.hint) console.log(`   → ${item.hint}`);
    }
    console.log(`\nResult: ${report.ok ? 'READY TO DEPLOY' : `BLOCKED (${report.errors} error(s))`}`);
  }
  process.exit(report.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
