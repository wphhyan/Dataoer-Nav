import { expect, Page, Route, test } from '@playwright/test';
import { DEVICE_ID_KEY, LOCAL_STORAGE_KEY, ONBOARDING_DONE_KEY, SITE_SETTINGS_KEY, SYNC_META_KEY, SYNC_OUTBOX_KEY, SYNC_PASSWORD_KEY } from '../src/utils/constants';

const settings = { siteMode: 'personal', language: 'zh', navigationLayout: 'stream', cardStyle: 'simple' };
const initialData = {
  categories: [{ id: 'common', name: '常用推荐', icon: 'Folder' }],
  links: [{ id: 'original', categoryId: 'common', title: 'Original link', url: 'https://example.com/original', createdAt: 1 }],
  siteSettings: settings,
  meta: { updatedAt: 1, deviceId: 'test-device', version: 1 },
};

type SyncPayload = { data: typeof initialData & { meta: typeof initialData.meta & { mutationId?: string } }; expectedVersion: number };
type PostHandler = (route: Route, body: SyncPayload, index: number, commit: () => Promise<void>) => Promise<void>;

async function setupSync(page: Page, onPost?: PostHandler, onPull?: (route: Route, count: number, reply: () => Promise<void>) => Promise<void>, shareWithinContext = false) {
  let cloud = structuredClone(initialData) as SyncPayload['data'];
  const requests: SyncPayload[] = [];
  const requestTimes: number[] = [];
  const backups: SyncPayload['data'][] = [];
  let pulls = 0;
  let writes = 0;
  let active = 0;
  let peak = 0;

  await page.addInitScript(({ data, keys }) => {
    if (!localStorage.getItem(keys.storage)) {
      localStorage.setItem(keys.storage, JSON.stringify({ links: data.links, categories: data.categories }));
      localStorage.setItem(keys.settings, JSON.stringify(data.siteSettings));
      localStorage.setItem(keys.meta, JSON.stringify(data.meta));
      localStorage.setItem(keys.device, data.meta.deviceId);
      localStorage.setItem(keys.password, 'test-password');
      localStorage.setItem(keys.onboarding, '1');
    }
  }, { data: initialData, keys: { storage: LOCAL_STORAGE_KEY, settings: SITE_SETTINGS_KEY, meta: SYNC_META_KEY, device: DEVICE_ID_KEY, password: SYNC_PASSWORD_KEY, onboarding: ONBOARDING_DONE_KEY } });

  await (shareWithinContext ? page.context() : page).route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.endsWith('/sync')) return route.fulfill({ status: 404 });
    if (url.searchParams.get('action') === 'whoami') return route.fulfill({ json: { success: true, passwordRequired: true, canWrite: true, canView: true } });
    if (url.searchParams.get('action') === 'backup') {
      const payload = request.postDataJSON() as { data?: SyncPayload['data'] } | null;
      if (payload?.data) backups.push(payload.data);
      return route.fulfill({ json: { success: true, backupKey: `ynav:backup:v1:test-${backups.length}` } });
    }
    if (request.method() === 'GET') {
      const count = ++pulls;
      const reply = () => route.fulfill({ json: { success: true, data: cloud } });
      return onPull ? onPull(route, count, reply) : reply();
    }
    const body = request.postDataJSON() as SyncPayload;
    requests.push(body);
    requestTimes.push(Date.now());
    active++;
    peak = Math.max(peak, active);
    const commit = async () => {
      if (body.data.meta.mutationId && body.data.meta.mutationId === cloud.meta.mutationId && body.data.meta.deviceId === cloud.meta.deviceId) {
        return route.fulfill({ json: { success: true, data: cloud } });
      }
      if (body.expectedVersion !== cloud.meta.version) return route.fulfill({ status: 409, json: { success: false, conflict: true, data: cloud } });
      cloud = { ...body.data, meta: { ...body.data.meta, version: cloud.meta.version + 1, updatedAt: Date.now() } };
      writes++;
      return route.fulfill({ json: { success: true, data: cloud } });
    };
    try {
      if (onPost) await onPost(route, body, requests.length, commit);
      else await commit();
    } finally { active--; }
  });
  return {
    requests,
    requestTimes,
    backups,
    cloud: () => cloud,
    pulls: () => pulls,
    peak: () => peak,
    writes: () => writes,
    commitWithoutResponse(body: SyncPayload) {
      cloud = { ...body.data, meta: { ...body.data.meta, version: cloud.meta.version + 1, updatedAt: Date.now() } };
      writes++;
    },
    advanceRemote(extraLink?: { id: string; title: string; url: string }) {
      const links = extraLink
        ? [...cloud.links, { ...extraLink, categoryId: 'common', createdAt: Date.now() }]
        : cloud.links;
      cloud = { ...cloud, links, meta: { ...cloud.meta, deviceId: 'other-device', version: cloud.meta.version + 1, mutationId: `other-mutation-${cloud.meta.version + 1}` } };
    },
    restoreRemoteBackup(restoredLinks: typeof initialData.links) {
      cloud = {
        ...cloud,
        links: restoredLinks,
        meta: { ...cloud.meta, deviceId: 'other-device', version: cloud.meta.version + 1, mutationId: undefined, updatedAt: Date.now() },
      };
    },
  };
}

async function addLink(page: Page, title: string, slug: string) {
  await page.getByRole('button', { name: '添加链接', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '添加新链接' });
  await dialog.getByPlaceholder('https://example.com').fill(`https://example.com/${slug}`);
  await dialog.getByPlaceholder('网站标题').fill(title);
  await dialog.getByRole('button', { name: '保存链接' }).click();
  await expect(page.locator('#ynav-main-scroll').getByText(title, { exact: true })).toBeVisible();
}

const pending = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(sessionStorage.getItem(key + ':active') || key) || 'null'), SYNC_OUTBOX_KEY);
const hasCloudLink = (server: Awaited<ReturnType<typeof setupSync>>, title: string) => server.cloud().links.some(link => link.title === title);

test('weak network serializes slow pushes and preserves edits made during an in-flight request', async ({ page }) => {
  test.setTimeout(45_000);
  const server = await setupSync(page, async (_route, _body, index, commit) => {
    if (index === 1) await new Promise(resolve => setTimeout(resolve, 4500));
    await commit();
  });
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll').getByText('Original link')).toBeVisible();
  await addLink(page, 'Slow first link', 'slow-first');
  await expect.poll(() => server.requests.length, { timeout: 8000 }).toBe(1);
  await addLink(page, 'Slow second link', 'slow-second');
  await expect.poll(() => hasCloudLink(server, 'Slow second link'), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => pending(page)).toBeNull();
  expect(hasCloudLink(server, 'Slow first link')).toBe(true);
  expect(server.peak()).toBe(1);
  expect(server.requests.map(request => request.expectedVersion)).toEqual([1, 2]);
  await expect(page.locator('#ynav-main-scroll').getByText('Slow second link')).toBeVisible();
});

test('offline edits stay in the persistent outbox and reconnect pushes the newest snapshot automatically', async ({ page, context }) => {
  const server = await setupSync(page);
  await page.goto('/');
  await expect.poll(() => server.pulls()).toBe(1);
  await page.getByRole('button', { name: '添加链接', exact: true }).click();
  await page.getByRole('dialog', { name: '添加新链接' }).getByRole('button', { name: '关闭' }).click();
  await context.setOffline(true);
  await addLink(page, 'Offline first link', 'offline-first');
  await addLink(page, 'Offline second link', 'offline-second');
  await expect.poll(async () => (await pending(page))?.data.links.some((link: { title: string }) => link.title === 'Offline second link')).toBe(true);
  await page.waitForTimeout(3500);
  expect(server.requests).toHaveLength(0);
  await context.setOffline(false);
  await expect.poll(() => hasCloudLink(server, 'Offline second link'), { timeout: 8000 }).toBe(true);
  await expect.poll(() => pending(page)).toBeNull();
  expect(hasCloudLink(server, 'Offline first link')).toBe(true);
  expect(server.requests).toHaveLength(1);
});

test('HTTP 503 and a lost success response are retried automatically with a stable mutation ID', async ({ page }) => {
  test.setTimeout(45_000);
  const server = await setupSync(page, async (route, body, index, commit) => {
    if (index === 1) return route.fulfill({ status: 503, headers: { 'Retry-After': '6' }, body: '<h1>Temporary failure</h1>' });
    if (index === 2) {
      server.commitWithoutResponse(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
    }
    await commit();
  });
  await page.goto('/');
  await addLink(page, 'Retry link', 'retry');
  await expect.poll(async () => (await pending(page))?.attempts, { timeout: 8000 }).toBe(1);
  await expect.poll(async () => (await pending(page))?.attempts, { timeout: 9000 }).toBe(2);
  await expect.poll(() => pending(page), { timeout: 15_000 }).toBeNull();
  expect(server.requests).toHaveLength(3);
  expect(server.requestTimes[1] - server.requestTimes[0]).toBeGreaterThanOrEqual(5500);
  expect(server.requestTimes[2] - server.requestTimes[1]).toBeGreaterThanOrEqual(9500);
  expect(new Set(server.requests.map(request => request.data.meta.mutationId)).size).toBe(1);
  expect(server.writes()).toBe(1);
  expect(server.cloud().meta.version).toBe(2);
  expect(hasCloudLink(server, 'Retry link')).toBe(true);
});

test('authentication failure retains changes and does not auto-retry on reconnect', async ({ page, context }) => {
  const server = await setupSync(page, async route => route.fulfill({ status: 401, json: { success: false, error: 'Unauthorized' } }));
  await page.goto('/');
  await addLink(page, 'Auth blocked link', 'auth-blocked');
  await expect.poll(async () => (await pending(page))?.retryBlocked, { timeout: 8000 }).toBe(true);
  await context.setOffline(true);
  await context.setOffline(false);
  await page.waitForTimeout(5500);
  expect(server.requests).toHaveLength(1);
  await expect(page.locator('#ynav-main-scroll').getByText('Auth blocked link')).toBeVisible();
  expect(await pending(page)).not.toBeNull();
});

test('an unresolved version conflict prevents automatic retries after reconnect', async ({ page, context }) => {
  const server = await setupSync(page);
  await page.goto('/');
  await expect.poll(() => server.pulls()).toBe(1);
  server.advanceRemote();
  await addLink(page, 'Conflicting link', 'conflict');
  await expect(page.getByText('检测到数据冲突')).toBeVisible({ timeout: 8000 });
  await context.setOffline(true);
  await context.setOffline(false);
  await page.waitForTimeout(5500);
  expect(server.requests).toHaveLength(1);
  expect(server.writes()).toBe(0);
  expect(await pending(page)).not.toBeNull();
});

test('a stalled push times out and automatically retries the same pending snapshot', async ({ page }) => {
  test.setTimeout(45_000);
  let releaseStall: (() => void) | undefined;
  const server = await setupSync(page, async (route, _body, index, commit) => {
    if (index === 1) {
      await new Promise<void>(resolve => { releaseStall = resolve; });
      await route.abort().catch(() => {});
      return;
    }
    await commit();
  });
  await page.goto('/');
  await addLink(page, 'Timeout link', 'timeout');
  await expect.poll(() => server.requests.length, { timeout: 8000 }).toBe(1);
  try {
    await expect.poll(async () => (await pending(page))?.attempts, { timeout: 20_000 }).toBe(1);
    await expect(page.getByText(/同步请求超时/)).toBeVisible();
  } finally { releaseStall?.(); }
  await expect.poll(() => pending(page), { timeout: 8000 }).toBeNull();
  expect(server.requests).toHaveLength(2);
  expect(server.requests[0].data.meta.mutationId).toBe(server.requests[1].data.meta.mutationId);
  expect(hasCloudLink(server, 'Timeout link')).toBe(true);
});

test('initial pull failure queues edits and retries the pull before any automatic push', async ({ page }) => {
  const server = await setupSync(page, undefined, async (route, count, reply) => {
    if (count === 1) return route.fulfill({ status: 503, body: 'Unavailable' });
    await reply();
  });
  await page.goto('/');
  await addLink(page, 'Startup recovery link', 'startup-recovery');
  await expect.poll(async () => (await pending(page))?.data.links.some((link: { title: string }) => link.title === 'Startup recovery link')).toBe(true);
  expect(server.requests).toHaveLength(0);
  await expect.poll(() => server.pulls(), { timeout: 9000 }).toBe(2);
  await expect.poll(() => pending(page), { timeout: 8000 }).toBeNull();
  expect(server.requests).toHaveLength(1);
  expect(hasCloudLink(server, 'Startup recovery link')).toBe(true);
});

test('reload reconciles a committed mutation whose response was lost without resending it', async ({ page }) => {
  const server = await setupSync(page, async (route, body, index, commit) => {
    if (index === 1) {
      server.commitWithoutResponse(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
    }
    await commit();
  });
  await page.goto('/');
  await addLink(page, 'Reload recovery link', 'reload-recovery');
  await expect.poll(async () => (await pending(page))?.attempts, { timeout: 8000 }).toBe(1);
  await page.reload();
  await expect.poll(() => pending(page), { timeout: 8000 }).toBeNull();
  await expect(page.locator('#ynav-main-scroll').getByText('Reload recovery link', { exact: true })).toBeVisible();
  expect(server.requests).toHaveLength(1);
  expect(server.writes()).toBe(1);
  expect(server.cloud().meta.version).toBe(2);
});

test('new edits after a lost response rebase only against the previous known mutation', async ({ page }) => {
  const server = await setupSync(page, async (route, body, index, commit) => {
    if (index === 1) {
      server.commitWithoutResponse(body);
      return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
    }
    await commit();
  });
  await page.goto('/');
  await addLink(page, 'Earlier lost response', 'earlier-lost');
  await expect.poll(async () => (await pending(page))?.attempts, { timeout: 8000 }).toBe(1);
  await addLink(page, 'Newer local edit', 'newer-edit');
  await expect.poll(() => pending(page), { timeout: 10000 }).toBeNull();
  expect(server.requests.map(request => request.expectedVersion)).toEqual([1, 1, 2]);
  expect(server.requests[1].data.meta.mutationId).toBe(server.requests[2].data.meta.mutationId);
  expect(server.writes()).toBe(2);
  expect(hasCloudLink(server, 'Earlier lost response')).toBe(true);
  expect(hasCloudLink(server, 'Newer local edit')).toBe(true);
});

test('concurrent two-device edits detect conflict, auto-backup overwritten side, and merge both devices cleanly', async ({ page }) => {
  const server = await setupSync(page);
  await page.goto('/');
  await expect.poll(() => server.pulls()).toBe(1);

  // Device B pushes a new link while Device A is still on v1
  server.advanceRemote({ id: 'remote-b', title: 'Remote Device B link', url: 'https://example.com/remote-b' });

  await addLink(page, 'Local Device A link', 'local-a');
  await expect(page.getByText('检测到数据冲突')).toBeVisible({ timeout: 8000 });

  await page.getByRole('button', { name: /合并两版/ }).click();
  await expect.poll(() => pending(page), { timeout: 10000 }).toBeNull();

  expect(server.backups.length).toBeGreaterThanOrEqual(1);
  expect(server.cloud().meta.version).toBe(3);
  expect(hasCloudLink(server, 'Local Device A link')).toBe(true);
  expect(hasCloudLink(server, 'Remote Device B link')).toBe(true);
  await expect(page.locator('#ynav-main-scroll').getByText('Local Device A link', { exact: true })).toBeVisible();
  await expect(page.locator('#ynav-main-scroll').getByText('Remote Device B link', { exact: true })).toBeVisible();
});

test('offline queue recovery intersecting a remote backup restore triggers conflict instead of silently overwriting', async ({ page, context }) => {
  const server = await setupSync(page);
  await page.goto('/');
  await expect.poll(() => server.pulls()).toBe(1);
  // Preload LinkModal chunk while online
  await page.getByRole('button', { name: '添加链接', exact: true }).click();
  await page.getByRole('dialog', { name: '添加新链接' }).getByRole('button', { name: '关闭' }).click();

  await context.setOffline(true);
  await addLink(page, 'Offline queued link', 'offline-queued');
  await expect.poll(async () => (await pending(page))?.data.links.some((l: { title: string }) => l.title === 'Offline queued link')).toBe(true);

  // Meanwhile another device pushes v2 and then restores a backup advancing cloud to v3 with cleared mutationId
  server.advanceRemote({ id: 'transient-v2', title: 'Transient v2', url: 'https://example.com/v2' });
  server.restoreRemoteBackup([
    { id: 'original', categoryId: 'common', title: 'Original link', url: 'https://example.com/original', createdAt: 1 },
    { id: 'restored-b', categoryId: 'common', title: 'Restored backup link', url: 'https://example.com/restored', createdAt: 2 },
  ]);

  await context.setOffline(false);
  await expect(page.getByText('检测到数据冲突')).toBeVisible({ timeout: 10000 });
  await page.getByRole('button', { name: /合并两版/ }).click();
  await expect.poll(() => pending(page), { timeout: 10000 }).toBeNull();

  expect(server.cloud().meta.version).toBe(4);
  expect(hasCloudLink(server, 'Offline queued link')).toBe(true);
  expect(hasCloudLink(server, 'Restored backup link')).toBe(true);
});

test('coalesced local persistence flushes large dataset edits reliably on immediate reload and reports storage usage in Data settings', async ({ page }) => {
  const categories = [{ id: 'common', name: '常用推荐', icon: 'Folder' }];
  const bigLinks = Array.from({ length: 3000 }, (_, i) => ({
    id: `big-${i}`,
    categoryId: 'common',
    title: `Big link ${i}`,
    url: `https://big.example/${i}`,
    createdAt: i + 1,
    order: i,
  }));

  await page.addInitScript(({ data, keys }) => {
    if (!localStorage.getItem(keys.storage)) {
      localStorage.setItem(keys.storage, JSON.stringify({ links: data.links, categories: data.categories }));
      localStorage.setItem(keys.settings, JSON.stringify(data.siteSettings));
      localStorage.setItem(keys.meta, JSON.stringify(data.meta));
      localStorage.setItem(keys.device, data.meta.deviceId);
      localStorage.setItem(keys.password, 'test-password');
      localStorage.setItem(keys.onboarding, '1');
    }
  }, {
    data: { links: bigLinks, categories, siteSettings: settings, meta: { updatedAt: 1, deviceId: 'test-device', version: 1 } },
    keys: { storage: LOCAL_STORAGE_KEY, settings: SITE_SETTINGS_KEY, meta: SYNC_META_KEY, device: DEVICE_ID_KEY, password: SYNC_PASSWORD_KEY, onboarding: ONBOARDING_DONE_KEY },
  });

  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/sync') && url.searchParams.get('action') === 'whoami') {
      return route.fulfill({ json: { success: true, passwordRequired: false, canWrite: true, canView: true } });
    }
    if (url.pathname.endsWith('/sync') && route.request().method() === 'GET') {
      return route.fulfill({ json: { success: true, data: null } });
    }
    return route.fulfill({ json: { success: true } });
  });

  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll')).toBeVisible();

  // Add a link and IMMEDIATELY reload (before the 180ms coalesce timer) to verify beforeunload/pagehide flush
  await page.getByRole('button', { name: '添加链接', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '添加新链接' });
  await dialog.getByPlaceholder('https://example.com').fill('https://big.example/instant-flush');
  await dialog.getByPlaceholder('网站标题').fill('Instant Flush Link');
  await dialog.getByRole('button', { name: '保存链接' }).click();
  await page.reload();

  const persisted = await page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return {
      count: parsed.links?.length ?? 0,
      hasNew: Boolean(parsed.links?.some((l: { title: string }) => l.title === 'Instant Flush Link')),
    };
  }, LOCAL_STORAGE_KEY);
  expect(persisted).toEqual({ count: 3001, hasNew: true });

  // Verify Data settings tab shows the local storage usage indicator
  await page.getByRole('button', { name: '系统设置' }).first().click();
  const settingsDialog = page.getByRole('dialog', { name: '设置' });
  await settingsDialog.getByRole('button', { name: '数据', exact: true }).click();
  await expect(settingsDialog.getByText('浏览器本地存储空间')).toBeVisible();
  await expect(settingsDialog.getByText(/已用 .* \/ 约 5\.00 MB/)).toBeVisible();
});

test('a stale tab cannot upload its data using a newer version acknowledged by another tab', async ({ page, context }) => {
  const server = await setupSync(page, undefined, undefined, true);
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll').getByText('Original link', { exact: true })).toBeVisible();

  const secondTab = await context.newPage();
  await secondTab.goto('/');
  await expect(secondTab.locator('#ynav-main-scroll').getByText('Original link', { exact: true })).toBeVisible();
  await expect.poll(server.pulls).toBeGreaterThanOrEqual(2);

  await addLink(page, 'First tab saved', 'first-tab-saved');
  await expect.poll(() => hasCloudLink(server, 'First tab saved')).toBe(true);
  await expect.poll(() => pending(page)).toBeNull();

  await addLink(secondTab, 'Second tab draft', 'second-tab-draft');
  await expect(secondTab.getByRole('dialog', { name: /冲突/ })).toBeVisible();
  expect(server.requests.at(-1)?.expectedVersion).toBe(1);
  expect(hasCloudLink(server, 'First tab saved')).toBe(true);
  expect(hasCloudLink(server, 'Second tab draft')).toBe(false);
  expect((await pending(secondTab)).data.links.some((link: { title: string }) => link.title === 'Second tab draft')).toBe(true);
  expect(await pending(page)).toBeNull();
});

test('IndexedDB restores a migrated bookmark snapshot and activity history survives reload', async ({ page }) => {
  let rejectPull = false;
  const server = await setupSync(page, undefined, async (route, _count, reply) => {
    if (rejectPull) return route.fulfill({ status: 503, json: { success: false } });
    return reply();
  });
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll').getByText('Original link', { exact: true })).toBeVisible();
  await addLink(page, 'IndexedDB bookmark', 'indexeddb-bookmark');
  await expect.poll(() => hasCloudLink(server, 'IndexedDB bookmark')).toBe(true);

  const savedTitles = () => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
    const open = indexedDB.open('dataoer-nav', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = open.result.transaction('snapshots').objectStore('snapshots').get('bookmarks');
      request.onerror = () => { open.result.close(); reject(request.error); };
      request.onsuccess = () => {
        const titles = request.result?.links.map((link: { title: string }) => link.title) ?? [];
        open.result.close();
        resolve(titles);
      };
    };
  }));
  await expect.poll(savedTitles).toContain('IndexedDB bookmark');
  rejectPull = true;
  await page.evaluate(key => localStorage.removeItem(key), LOCAL_STORAGE_KEY);
  await page.reload();
  await expect(page.locator('#ynav-main-scroll').getByText('IndexedDB bookmark', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '系统设置' }).first().click();
  const settingsDialog = page.getByRole('dialog', { name: '设置' });
  await settingsDialog.getByRole('button', { name: '数据', exact: true }).click();
  await settingsDialog.getByText('操作历史', { exact: true }).click();
  await expect(settingsDialog.getByRole('listitem').filter({ hasText: /添加书签.*1/ })).toBeVisible();
});

test('selective merge keeps local title and chooses the cloud URL after backing up both versions', async ({ page }) => {
  const server = await setupSync(page);
  await page.goto('/');
  await expect.poll(() => server.pulls()).toBe(1);
  const url = 'https://example.com/updated';
  server.restoreRemoteBackup([{ ...initialData.links[0], title: 'Cloud title', url }]);
  await addLink(page, 'Local addition', 'local-only');
  const dialog = page.getByRole('dialog', { name: /冲突/ });
  await dialog.getByText(/查看逐项差异/).click({ timeout: 10000 });
  await dialog.getByRole('checkbox', { name: 'Original link 的网址采用云端值' }).check();
  await dialog.getByRole('button', { name: /合并两版，采用 1 个云端字段/ }).click();
  await expect.poll(() => server.writes()).toBe(1);
  expect(server.backups).toHaveLength(2);
  expect(server.cloud().links.find(link => link.id === 'original')).toMatchObject({ title: 'Original link', url });
  expect(hasCloudLink(server, 'Local addition')).toBe(true);
});

test('restore a single backup bookmark as a copy without replacing the cloud collection', async ({ page }) => {
  const server = await setupSync(page);
  const old = { ...initialData.links[0], title: 'Archive copy', url: 'https://example.com/archive' };
  await page.route('**/sync?action=backups', route => route.fulfill({ json: {
    success: true, backups: [{ key: 'ynav:backup:v1:example', name: 'Snapshot A', note: 'Before cleanup' }]
  } }));
  await page.route('**/sync?action=backupLinks*', route => route.fulfill({ json: { success: true, items: [old] } }));
  await page.goto('/');
  await expect.poll(() => server.pulls()).toBe(1);
  await page.getByRole('button', { name: '系统设置' }).first().click();
  const dialog = page.getByRole('dialog', { name: '设置' });
  await dialog.getByRole('button', { name: '数据', exact: true }).click();
  await expect(dialog.getByText('Before cleanup')).toBeVisible();
  await dialog.getByRole('button', { name: '查找并恢复单条书签' }).click();
  await dialog.getByRole('button', { name: '恢复为副本' }).click();
  await expect.poll(() => hasCloudLink(server, 'Archive copy'), { timeout: 10000 }).toBe(true);
  expect(hasCloudLink(server, 'Original link')).toBe(true);
  expect(server.cloud().links.find(link => link.title === 'Archive copy')?.id).not.toBe('original');
});

test('recycle batch selection applies only to the visible results', async ({ page }) => {
  const server = await setupSync(page);
  await page.addInitScript(() => {
    localStorage.setItem('ynav_recycle_bin', JSON.stringify(['Jazz A', 'Jazz B', 'Pop'].map(title => ({
      id: title, deletedAt: Date.now(),
      link: { id: title, title, url: 'https://example.com/' + encodeURIComponent(title), categoryId: 'common', createdAt: 1 }
    }))));
  });
  await page.goto('/');
  await expect.poll(() => server.pulls()).toBe(1);
  await page.getByRole('button', { name: '系统设置' }).first().click();
  const dialog = page.getByRole('dialog', { name: '设置' });
  await dialog.getByRole('button', { name: '数据', exact: true }).click();
  await dialog.getByRole('checkbox', { name: '选择「Pop」' }).check();
  await dialog.getByRole('searchbox', { name: '搜索标题、网址或标签' }).fill('jazz');
  await dialog.getByRole('checkbox', { name: /全选结果（2）/ }).check();
  await dialog.getByRole('button', { name: '恢复选中（2）' }).click();
  await expect.poll(() => hasCloudLink(server, 'Jazz B'), { timeout: 10000 }).toBe(true);
  expect(hasCloudLink(server, 'Jazz A')).toBe(true);
  expect(hasCloudLink(server, 'Pop')).toBe(false);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ynav_recycle_bin') || '[]').map((entry: {id: string}) => entry.id))).toEqual(['Pop']);
});
