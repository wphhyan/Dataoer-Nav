// Run on the NAS with Node 22+. No inbound NAS port or Worker change is needed.
import { readFile, mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

export async function backup(env, request = fetch) {
  const { NAV_ORIGIN, NAV_PASSWORD_FILE, NAV_BACKUP_DIR } = env;
  if (!NAV_ORIGIN || !NAV_PASSWORD_FILE || !NAV_BACKUP_DIR) throw Error('Missing NAS settings');
  const url = new URL(NAV_ORIGIN);
  if (url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') {
    throw Error('Expected HTTPS origin');
  }
  const password = (await readFile(NAV_PASSWORD_FILE, 'utf8')).trim();
  if (!password || /[\r\n]/.test(password)) throw Error('Invalid password file');
  async function get(query) {
    const response = await request(url.origin + '/api/v1/sync' + query, {
      headers: { 'X-Sync-Password': password }, redirect: 'error', signal: AbortSignal.timeout(30000)
    });
    if (!response.ok) throw Error('Backup request failed');
    const payload = await response.json();
    if (payload?.success !== true) throw Error('Invalid response');
    return payload;
  }
  // Webmaster mode also serves public, incomplete data to unauthenticated GETs.
  if ((await get('?action=whoami')).canWrite !== true) throw Error('Admin access required');
  const { data } = await get('');
  if (!data?.meta?.deviceId || !Array.isArray(data.links) || !Array.isArray(data.categories) || !data.links.length ||
      !data.categories.length || data.links.some(l => !l?.id || typeof l.url !== 'string') ||
      data.categories.some(c => !c?.id || typeof c.name !== 'string')) throw Error('Invalid or empty data');
  const { links, categories, siteSettings, searchConfig, privateVault, schemaVersion } = data;
  const exportedAt = new Date().toISOString();
  const snapshot = { exportedAt, schemaVersion, links, categories, siteSettings, searchConfig, privateVault };
  const dir = resolve(NAV_BACKUP_DIR);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const name = 'nav-' + exportedAt.replace(/:/g, '-') + '-' + randomUUID() + '.json';
  const temp = join(dir, '.' + name + '.tmp');
  await writeFile(temp, JSON.stringify(snapshot), { mode: 0o600, flag: 'wx' }).catch(async error => {
    if (error.code !== 'EEXIST') await unlink(temp).catch(() => {});
    throw error;
  });
  try {
    await rename(temp, join(dir, name));
  } catch (error) {
    await unlink(temp).catch(() => {});
    throw error;
  }
  return { name, count: links.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { name, count } = await backup(process.env);
    console.log('NAS backup saved:', name, count, 'bookmarks');
  } catch {
    console.error('NAS backup failed. Check the HTTPS origin, password file, nonempty cloud data and output directory.');
    process.exitCode = 1;
  }
}
