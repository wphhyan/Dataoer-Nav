#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { pathToFileURL } from 'node:url';
import {
  isValidKvId,
  isValidWorkerName,
  renderLocalWranglerConfig,
} from './lib/wranglerConfig.mjs';

export function writeLocalWranglerConfig({
  cwd = process.cwd(),
  name = 'nav',
  kvId = '',
  customDomain = '',
  force = false,
} = {}) {
  const templatePath = path.join(cwd, 'wrangler.toml');
  const targetPath = path.join(cwd, 'wrangler.local.toml');

  if (!fs.existsSync(templatePath)) {
    return { ok: false, error: 'Template wrangler.toml not found in current directory.' };
  }
  if (fs.existsSync(targetPath) && !force) {
    return {
      ok: false,
      error: 'wrangler.local.toml already exists. Refusing to overwrite without --force.',
    };
  }
  if (!isValidWorkerName(name)) {
    return {
      ok: false,
      error: `Invalid Worker name "${name}". Use 1-63 lowercase letters, digits, or hyphens.`,
    };
  }
  if (!isValidKvId(kvId)) {
    return {
      ok: false,
      error: 'Invalid KV namespace ID. Provide the 32-character hexadecimal ID from `npm run kv:create` or `npx wrangler kv namespace list`.',
    };
  }
  const trimmedDomain = customDomain.trim();
  if (trimmedDomain && !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(trimmedDomain)) {
    return {
      ok: false,
      error: `Invalid custom domain "${trimmedDomain}". Provide a hostname such as nav.example.com.`,
    };
  }

  const templateContent = fs.readFileSync(templatePath, 'utf8');
  const rendered = renderLocalWranglerConfig(templateContent, {
    name: name.trim(),
    kvId: kvId.trim(),
    customDomain: trimmedDomain,
  });
  fs.writeFileSync(targetPath, rendered, 'utf8');

  return {
    ok: true,
    path: targetPath,
    name: name.trim(),
    kvId: kvId.trim(),
    customDomain: trimmedDomain || null,
  };
}

function parseFlag(args, flag) {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith('--') ? args[idx + 1] : '';
}

async function main() {
  const args = process.argv.slice(2);
  const nonInteractive = args.includes('--non-interactive') || !process.stdin.isTTY;
  const force = args.includes('--force');
  const asJson = args.includes('--json');

  let name = parseFlag(args, '--name');
  let kvId = parseFlag(args, '--kv-id');
  let customDomain = parseFlag(args, '--custom-domain');

  const targetPath = path.join(process.cwd(), 'wrangler.local.toml');
  if (fs.existsSync(targetPath) && !force) {
    const msg = 'wrangler.local.toml already exists. Re-run with --force only if you intentionally want to replace it.';
    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    else console.error(`❌ ${msg}`);
    process.exit(1);
  }

  if (!nonInteractive) {
    const rl = readline.createInterface({ input, output });
    try {
      console.log('Dataoer Nav Local Deployment Setup (writes gitignored wrangler.local.toml)\n');
      if (!name) {
        const answer = await rl.question('Worker name [default: nav — use a unique name if your account already has "nav"]: ');
        name = answer.trim() || 'nav';
      }
      if (!kvId) {
        console.log('Tip: Run `npm run kv:create` first (or `npx wrangler kv namespace list` — do NOT reuse another site\'s KV unless intentional).');
        const answer = await rl.question('YNAV_WORKER_KV Namespace ID (32-char hex): ');
        kvId = answer.trim();
      }
      if (!customDomain) {
        const answer = await rl.question('Custom domain (optional, e.g. nav.example.com, press Enter to skip): ');
        customDomain = answer.trim();
      }
    } finally {
      rl.close();
    }
  } else {
    name = name || 'nav';
  }

  const result = writeLocalWranglerConfig({ name, kvId, customDomain, force });
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.ok) {
    console.log(`\n✅ Created ${path.relative(process.cwd(), result.path)}`);
    console.log(`   Worker name:   ${result.name}`);
    console.log(`   KV binding:    YNAV_WORKER_KV (${result.kvId})`);
    if (result.customDomain) {
      console.log(`   Custom domain: ${result.customDomain}`);
    }
    console.log('\nNext steps:');
    console.log('  1. npm run check');
    console.log('  2. npm run deploy:check');
    console.log('  3. npm run deploy:workers:local');
    console.log('  4. npx wrangler secret put SYNC_PASSWORD -c wrangler.local.toml');
    console.log('  5. npm run verify -- --url https://<your-site-url>');
  } else {
    console.error(`❌ ${result.error}`);
  }
  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
