import fs from 'node:fs';
import path from 'node:path';

export const PLACEHOLDER_KV_IDS = new Set([
  '',
  'your-kv-namespace-id',
  'replace-with-your-kv-namespace-id',
  'replace_with_your_kv_namespace_id',
]);

export function isValidWorkerName(name) {
  return typeof name === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(name.trim());
}

export function isValidKvId(id) {
  if (typeof id !== 'string') return false;
  const trimmed = id.trim();
  if (PLACEHOLDER_KV_IDS.has(trimmed.toLowerCase())) return false;
  return /^[0-9a-f]{32}$/i.test(trimmed);
}

export function isPlaceholderKvId(id) {
  if (typeof id !== 'string') return true;
  const trimmed = id.trim().toLowerCase();
  if (!trimmed || PLACEHOLDER_KV_IDS.has(trimmed)) return true;
  return trimmed.includes('your-kv') || trimmed.includes('replace');
}

export function parseWranglerConfig(content) {
  const cleanLines = content.split(/\r?\n/).map(line => line.replace(/#.*$/, '').trim());
  let name = '';
  let assetsDirectory = '';
  let notFoundHandling = '';
  let kvBinding = '';
  let kvId = '';
  const customDomains = [];

  let section = 'root';
  for (const line of cleanLines) {
    if (!line) continue;
    if (line.startsWith('[[')) {
      section = line;
      continue;
    }
    if (line.startsWith('[')) {
      section = line;
      continue;
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_]+)\s*=\s*"([^"]*)"/);
    if (kvMatch) {
      const [, key, value] = kvMatch;
      if (section === 'root' && key === 'name') name = value;
      if (section === '[assets]' && key === 'directory') assetsDirectory = value;
      if (section === '[assets]' && key === 'not_found_handling') notFoundHandling = value;
      if (section === '[[kv_namespaces]]' && key === 'binding') kvBinding = value;
      if (section === '[[kv_namespaces]]' && key === 'id') kvId = value;
    }

    const domainMatch = line.match(/pattern\s*=\s*"([^"]+)"[^}]*custom_domain\s*=\s*true/);
    if (domainMatch) {
      customDomains.push(domainMatch[1]);
    }
  }

  return { name, assetsDirectory, notFoundHandling, kvBinding, kvId, customDomains };
}

export function renderLocalWranglerConfig(templateContent, { name, kvId, customDomain = '' }) {
  let output = templateContent.replace(/^name\s*=\s*"[^"]*"/m, `name = "${name}"`);
  output = output.replace(
    /(\[\[kv_namespaces\]\][\s\S]*?binding\s*=\s*"YNAV_WORKER_KV"[\s\S]*?id\s*=\s*)"[^"]*"/m,
    `$1"${kvId}"`
  );

  const trimmedDomain = customDomain.trim();
  if (trimmedDomain) {
    const routesBlock = `routes = [\n  { pattern = "${trimmedDomain}", custom_domain = true }\n]`;
    if (/^#\s*routes\s*=\s*\[[\s\S]*?^#\s*\]/m.test(output)) {
      output = output.replace(/^#\s*routes\s*=\s*\[[\s\S]*?^#\s*\]/m, routesBlock);
    } else if (!/^routes\s*=/m.test(output)) {
      output = `${output.trimEnd()}\n\n${routesBlock}\n`;
    }
  }
  return output;
}

export function resolveWranglerConfigPath(cwd, explicitConfig) {
  if (explicitConfig) {
    return path.resolve(cwd, explicitConfig);
  }
  const localPath = path.join(cwd, 'wrangler.local.toml');
  if (fs.existsSync(localPath)) return localPath;
  return path.join(cwd, 'wrangler.toml');
}

export function checkPackageVersions(cwd) {
  const pkgPath = path.join(cwd, 'package.json');
  const lockPath = path.join(cwd, 'package-lock.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const pkgVersion = pkg.version || '';
  if (!fs.existsSync(lockPath)) {
    return { ok: true, pkgVersion, lockVersion: null, lockRootVersion: null };
  }
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  const lockVersion = lock.version || '';
  const lockRootVersion = lock.packages?.['']?.version || '';
  const ok = pkgVersion === lockVersion && (!lockRootVersion || pkgVersion === lockRootVersion);
  return { ok, pkgVersion, lockVersion, lockRootVersion };
}

export function findBuiltEntryAsset(cwd, ext = 'js') {
  const assetsDir = path.join(cwd, 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) return null;
  const files = fs.readdirSync(assetsDir).filter(file => /^index-.*\./.test(file) && file.endsWith(`.${ext}`));
  return files[0] || null;
}
