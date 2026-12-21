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

async function setupSync(page: Page, onPost?: PostHandler, onPull?: (route: Route, count: number, reply: () => Promise<void>) => Promise<void>) {
  let cloud = structuredClone(initialData) as SyncPayload['data'];
  const requests: SyncPayload[] = [];
  const requestTimes: number[] = [];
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

  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.endsWith('/sync')) return route.fulfill({ status: 404 });
    if (url.searchParams.get('action') === 'whoami') return route.fulfill({ json: { success: true, passwordRequired: true, canWrite: true, canView: true } });
    if (url.searchParams.get('action') === 'backup') return route.fulfill({ json: { success: true } });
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
    cloud: () => cloud,
    pulls: () => pulls,
    peak: () => peak,
    writes: () => writes,
    commitWithoutResponse(body: SyncPayload) {
      cloud = { ...body.data, meta: { ...body.data.meta, version: cloud.meta.version + 1, updatedAt: Date.now() } };
      writes++;
    },
    advanceRemote() { cloud = { ...cloud, meta: { ...cloud.meta, deviceId: 'other-device', version: cloud.meta.version + 1, mutationId: 'other-mutation' } }; },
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

const pending = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key) || 'null'), SYNC_OUTBOX_KEY);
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
