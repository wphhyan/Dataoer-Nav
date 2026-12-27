import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isPlaceholderKvId,
  isValidKvId,
  isValidWorkerName,
  parseWranglerConfig,
  renderLocalWranglerConfig,
} from '../scripts/lib/wranglerConfig.mjs';
import { runDoctor } from '../scripts/doctor.mjs';
import { writeLocalWranglerConfig } from '../scripts/setup.mjs';
import { runDeployCheck } from '../scripts/deploy-check.mjs';
import { runVerify } from '../scripts/verify.mjs';

const REPO_ROOT = process.cwd();
const VALID_KV_ID = '0123456789abcdef0123456789abcdef';

function makeTempWorkspace({ version = '0.6.0', lockVersion = version, withDist = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ynav-scripts-test-'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'dataoer-nav', version }, null, 2));
  fs.writeFileSync(
    path.join(dir, 'package-lock.json'),
    JSON.stringify({ name: 'dataoer-nav', version: lockVersion, packages: { '': { version: lockVersion } } }, null, 2)
  );
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n.dev.vars\nwrangler.local.toml\n');
  fs.copyFileSync(path.join(REPO_ROOT, 'wrangler.toml'), path.join(dir, 'wrangler.toml'));
  if (withDist) {
    fs.mkdirSync(path.join(dir, 'dist', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<script type="module" src="/assets/index-ABC123.js"></script>');
    fs.writeFileSync(path.join(dir, 'dist', 'assets', 'index-ABC123.js'), `console.log("${version}");`);
  }
  return dir;
}

test('wranglerConfig helpers validate worker names, KV IDs, and render custom domains safely', () => {
  assert.equal(isValidWorkerName('my-nav-01'), true);
  assert.equal(isValidWorkerName('Bad_Name'), false);
  assert.equal(isValidKvId(VALID_KV_ID), true);
  assert.equal(isValidKvId('your-kv-namespace-id'), false);
  assert.equal(isPlaceholderKvId('your-kv-namespace-id'), true);
  assert.equal(isPlaceholderKvId(VALID_KV_ID), false);

  const template = fs.readFileSync(path.join(REPO_ROOT, 'wrangler.toml'), 'utf8');
  const rendered = renderLocalWranglerConfig(template, {
    name: 'my-nav',
    kvId: VALID_KV_ID,
    customDomain: 'nav.example.com',
  });
  const parsed = parseWranglerConfig(rendered);
  assert.equal(parsed.name, 'my-nav');
  assert.equal(parsed.kvId, VALID_KV_ID);
  assert.equal(parsed.notFoundHandling, 'none');
  assert.deepEqual(parsed.customDomains, ['nav.example.com']);
});

test('setup script writes wrangler.local.toml safely and refuses to overwrite without force', () => {
  const dir = makeTempWorkspace();
  try {
    const bad = writeLocalWranglerConfig({ cwd: dir, name: 'my-nav', kvId: 'your-kv-namespace-id' });
    assert.equal(bad.ok, false);

    const created = writeLocalWranglerConfig({
      cwd: dir,
      name: 'my-nav',
      kvId: VALID_KV_ID,
      customDomain: 'nav.example.com',
    });
    assert.equal(created.ok, true);
    assert.equal(fs.existsSync(path.join(dir, 'wrangler.local.toml')), true);

    // Refuses overwrite without --force
    const blocked = writeLocalWranglerConfig({ cwd: dir, name: 'other-nav', kvId: VALID_KV_ID });
    assert.equal(blocked.ok, false);
    assert.match(blocked.error, /already exists/i);

    // Overwrites when force is true
    const forced = writeLocalWranglerConfig({ cwd: dir, name: 'other-nav', kvId: VALID_KV_ID, force: true });
    assert.equal(forced.ok, true);
    const parsed = parseWranglerConfig(fs.readFileSync(path.join(dir, 'wrangler.local.toml'), 'utf8'));
    assert.equal(parsed.name, 'other-nav');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('doctor flags placeholder wrangler.local.toml and version mismatches', () => {
  const dir = makeTempWorkspace({ version: '0.6.0', lockVersion: '0.5.7' });
  try {
    fs.copyFileSync(path.join(dir, 'wrangler.toml'), path.join(dir, 'wrangler.local.toml'));
    const report = runDoctor({ cwd: dir });
    assert.equal(report.ok, false);
    assert.equal(report.checks.find(c => c.id === 'versions')?.status, 'error');
    assert.equal(report.checks.find(c => c.id === 'kv-binding')?.status, 'error');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('deploy:check enforces real KV ID, dist presence, and supports template mode', () => {
  const dir = makeTempWorkspace({ withDist: false });
  try {
    const missingDist = runDeployCheck({ cwd: dir, allowTemplate: true, skipDryRun: true });
    assert.equal(missingDist.ok, false);
    assert.equal(missingDist.checks.find(c => c.id === 'dist')?.status, 'error');

    const placeholderBlocked = runDeployCheck({ cwd: dir, allowTemplate: false, skipDryRun: true });
    assert.equal(placeholderBlocked.ok, false);
    assert.equal(placeholderBlocked.checks.find(c => c.id === 'kv-id')?.status, 'error');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const readyDir = makeTempWorkspace({ withDist: true });
  try {
    writeLocalWranglerConfig({ cwd: readyDir, name: 'my-nav', kvId: VALID_KV_ID });
    const ready = runDeployCheck({ cwd: readyDir, skipDryRun: true });
    assert.equal(ready.ok, true);
  } finally {
    fs.rmSync(readyDir, { recursive: true, force: true });
  }
});

test('verify checks homepage, entry hash, version, service worker, whoami, and feed auth', async () => {
  const dir = makeTempWorkspace({ version: '0.6.0', withDist: true });
  try {
    const makeMockFetch = ({ jsFile = 'index-ABC123.js', jsVersion = '0.6.0', feedStatus = 401 } = {}) => async (url) => {
      const u = new URL(url);
      if (u.pathname === '/') {
        return new Response(`<script src="/assets/${jsFile}"></script>`, {
          status: 200,
          headers: { 'content-security-policy': "default-src 'self'" },
        });
      }
      if (u.pathname === `/assets/${jsFile}`) {
        return new Response(`const v="${jsVersion}";`, { status: 200 });
      }
      if (u.pathname === '/sw.js') {
        return new Response('const CACHE_VERSION="dataoer-nav-v2"; const MAX_ASSET_ENTRIES=80; const MAX_RUNTIME_ENTRIES=60;', { status: 200 });
      }
      if (u.pathname === '/api/v1/sync' && u.searchParams.get('action') === 'whoami') {
        return new Response(JSON.stringify({ success: true, passwordRequired: true, viewPasswordRequired: false }), { status: 200 });
      }
      if (u.pathname === '/api/v1/feed') {
        return new Response(JSON.stringify({ success: false }), {
          status: feedStatus,
          headers: { 'cache-control': 'no-store' },
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const pass = await runVerify({ url: 'https://nav.example.com', cwd: dir, fetchImpl: makeMockFetch() });
    assert.equal(pass.ok, true);
    assert.equal(pass.errors, 0);

    const hashMismatch = await runVerify({
      url: 'https://nav.example.com',
      cwd: dir,
      fetchImpl: makeMockFetch({ jsFile: 'index-OLD999.js' }),
    });
    assert.equal(hashMismatch.ok, false);
    assert.equal(hashMismatch.checks.find(c => c.id === 'asset-hash')?.status, 'error');

    const versionMismatch = await runVerify({
      url: 'https://nav.example.com',
      cwd: dir,
      fetchImpl: makeMockFetch({ jsVersion: '0.5.7' }),
    });
    assert.equal(versionMismatch.ok, false);
    assert.equal(versionMismatch.checks.find(c => c.id === 'version')?.status, 'error');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('bilingual README files cross-link each other and project AGENTS.md exists', () => {
  const zhReadme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  const enReadme = fs.readFileSync(path.join(REPO_ROOT, 'README_EN.md'), 'utf8');
  const agentsDoc = fs.readFileSync(path.join(REPO_ROOT, 'AGENTS.md'), 'utf8');

  assert.match(zhReadme, /README_EN\.md/);
  assert.match(zhReadme, /AGENTS\.md/);
  assert.match(enReadme, /README\.md/);
  assert.match(enReadme, /AGENTS\.md/);
  assert.match(agentsDoc, /npm run doctor/);
  assert.match(agentsDoc, /npm run deploy:check/);
  assert.match(agentsDoc, /npm run verify/);
});

test('doctor checks the Node minimum used by the locked Wrangler version', async () => {
  const {supportsNode} = await import('../scripts/doctor.mjs');
  assert.equal(supportsNode('22.18.0'),false);
  assert.equal(supportsNode('22.19.0'),true);
  assert.equal(supportsNode('24.0.0'),true);
});
