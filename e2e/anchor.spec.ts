import { expect, Page, test } from '@playwright/test';
import { LOCAL_STORAGE_KEY, ONBOARDING_DONE_KEY, SITE_SETTINGS_KEY, SUBCATEGORY_COLLAPSED_GROUPS_KEY, SYNC_META_KEY } from '../src/utils/constants';

const SCROLL_ROOT = '#ynav-main-scroll';
const TARGET_GAP = 16;

async function seedAnchors(page: Page, large: boolean, collapsed = false) {
  const parentCount = large ? 24 : 15;
  const linksPerCategory = large ? 80 : 9;
  const categories = Array.from({ length: parentCount }, (_, index) => ({ id: `anchor-${index}`, name: `Anchor category ${index}`, icon: 'Folder' }));
  const parent = categories[parentCount - 2];
  const child = { id: 'anchor-child', name: 'Anchor nested child', icon: 'Folder', parentId: parent.id };
  const allCategories = [...categories.slice(0, -1), child, categories[parentCount - 1]];
  const links = allCategories.flatMap(category => {
    const count = category.id === categories[parentCount - 1].id || category.id === child.id ? 2 : linksPerCategory;
    return Array.from({ length: count }, (_, index) => ({
      id: `${category.id}-link-${index}`, categoryId: category.id, title: `${category.name} link ${index}`,
      url: `https://anchor.example/${category.id}/${index}`, createdAt: index + 1,
      description: index % 2 ? 'A longer sample description for a variable-height card' : undefined,
      tags: index % 3 === 0 ? ['example', 'test'] : [], order: index,
    }));
  });
  const settings = { siteMode: 'personal', language: 'zh', navigationLayout: 'stream', cardStyle: 'detailed', dashboardHeaderVersion: 1, showGreeting: false, showClock: false, showHitokoto: false };
  const meta = { version: 1, updatedAt: 1, deviceId: 'anchor-test' };
  const data = { links, categories: allCategories };
  await page.addInitScript(({ data, settings, meta, collapsed, parentId, keys }) => {
    localStorage.setItem(keys.data, JSON.stringify(data));
    localStorage.setItem(keys.settings, JSON.stringify(settings));
    localStorage.setItem(keys.meta, JSON.stringify(meta));
    localStorage.setItem(keys.onboarding, '1');
    localStorage.setItem(keys.collapse, JSON.stringify(collapsed ? [`__stream__::${parentId}`, '__stream__::anchor-child'] : []));
  }, { data, settings, meta, collapsed, parentId: parent.id, keys: { data: LOCAL_STORAGE_KEY, settings: SITE_SETTINGS_KEY, meta: SYNC_META_KEY, onboarding: ONBOARDING_DONE_KEY, collapse: SUBCATEGORY_COLLAPSED_GROUPS_KEY } });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith('/sync')) return route.fulfill({ status: 404 });
    if (url.searchParams.get('action') === 'whoami') return route.fulfill({ json: { success: true, canWrite: true, canView: true, passwordRequired: false } });
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON();
      return route.fulfill({ json: { success: true, data: { ...payload.data, meta: { ...payload.data.meta, version: 2 } } } });
    }
    return route.fulfill({ json: { success: true, data: { ...data, siteSettings: settings, meta } } });
  });
  await page.goto('/');
  await expect(page.locator('#stream-section-anchor-0')).toBeVisible();
  return { parent, child, last: categories[parentCount - 1], far: categories[parentCount - 3] };
}

async function clickCategory(page: Page, category: { name: string }) {
  await page.locator('aside').getByRole('button', { name: new RegExp(`^${category.name}(?:\\s|$)`) }).click();
}

async function anchorGap(page: Page, categoryId: string) {
  return page.evaluate(({ root, id }) => {
    const container = document.querySelector(root)!;
    const section = document.getElementById(`stream-section-${id}`)!;
    if (!section) return null;
    const heading = section.firstElementChild!;
    return Math.round((heading.getBoundingClientRect().top - container.getBoundingClientRect().top) * 10) / 10;
  }, { root: SCROLL_ROOT, id: categoryId });
}

async function expectAligned(page: Page, id: string) {
  await expect.poll(async () => Math.abs((await anchorGap(page, id) ?? Infinity) - TARGET_GAP), { timeout: 3000 }).toBeLessThanOrEqual(2);
  await page.waitForTimeout(1600);
  expect(Math.abs((await anchorGap(page, id) ?? Infinity) - TARGET_GAP)).toBeLessThanOrEqual(2);
}

for (const large of [false, true]) {
  for (const kind of ['far', 'last'] as const) {
    test(`${kind} category aligns on ${large ? 'large' : 'small'} collection`, async ({ page }) => {
      const categories = await seedAnchors(page, large);
      const category = categories[kind];
      await clickCategory(page, category);
      await expect(page.locator(`#stream-section-${category.id} a`).first()).toBeInViewport();
      console.log(kind, large, await anchorGap(page, category.id));
      await expectAligned(page, category.id);
    });
  }
}

test('a collapsed parent and child expand and align the requested child after a distant jump', async ({ page }) => {
  const { parent, child } = await seedAnchors(page, true, true);
  await expect(page.locator(`#stream-section-${parent.id} button[aria-expanded="false"]`).first()).toBeVisible();
  await expect(page.locator(`#stream-section-${child.id}`)).toHaveCount(0);
  await clickCategory(page, child);
  await expect(page.locator(`#stream-section-${parent.id} > div button[aria-expanded="true"]`).first()).toBeVisible();
  await expect(page.locator(`#stream-section-${child.id} button[aria-expanded="true"]`).first()).toBeVisible();
  await expect(page.locator(`#stream-section-${child.id} a`).first()).toBeInViewport();
  console.log('collapsed child', await anchorGap(page, child.id));
  await expectAligned(page, child.id);
});

test('category clicks align in the next animation frame and rapid clicks keep the latest target', async ({ page }) => {
  const { far, parent, child } = await seedAnchors(page, true, true);
  const sample = async (category: { id: string; name: string }) => page.locator('aside')
    .getByRole('button', { name: new RegExp(`^${category.name}(?:\\s|$)`) })
    .evaluate((button, { id, root }) => new Promise<number | null>(resolve => {
      button.click();
      requestAnimationFrame(() => {
        const container = document.querySelector(root)!;
        const heading = document.getElementById(`stream-section-${id}`)?.firstElementChild;
        resolve(heading ? heading.getBoundingClientRect().top - container.getBoundingClientRect().top : null);
      });
    }), { id: category.id, root: SCROLL_ROOT });

  const farGap = await sample(far);
  expect(Math.abs((farGap ?? Infinity) - TARGET_GAP)).toBeLessThanOrEqual(2);
  const parentGap = await sample(parent);
  expect(Math.abs((parentGap ?? Infinity) - TARGET_GAP)).toBeLessThanOrEqual(2);
  await expect(page.locator(`#stream-section-${child.id} button[aria-expanded="false"]`).first()).toBeVisible();
  const childGap = await sample(child);
  expect(Math.abs((childGap ?? Infinity) - TARGET_GAP)).toBeLessThanOrEqual(2);
  await expectAligned(page, child.id);
});

test('manual scrolling cancels jump correction, and responsive layout still aligns the last category', async ({ page }) => {
  const { far, last } = await seedAnchors(page, true);
  await clickCategory(page, far);
  await expect.poll(async () => Math.abs((await anchorGap(page, far.id) ?? Infinity) - TARGET_GAP)).toBeLessThanOrEqual(2);
  const scrollRoot = page.locator(SCROLL_ROOT);
  const position = await scrollRoot.evaluate(element => element.scrollTop);
  await scrollRoot.hover();
  await page.mouse.wheel(0, -500);
  await expect.poll(() => scrollRoot.evaluate(element => element.scrollTop)).toBeLessThan(position - 100);
  await page.waitForTimeout(650);
  expect(await scrollRoot.evaluate(element => element.scrollTop)).toBeLessThan(position - 100);

  await page.setViewportSize({ width: 1100, height: 760 });
  const search = page.getByLabel('搜索站内链接或全网内容');
  await search.fill(`${last.name} link 0`);
  await expect(page.locator(`a[href="https://anchor.example/${last.id}/0"]`)).toBeVisible();
  await clickCategory(page, last);
  await expect(search).toHaveValue('');
  await expectAligned(page, last.id);
});

test('category interaction restores batch deletion including child links', async ({ page }) => {
  const { parent, child, last } = await seedAnchors(page, false);
  await page.getByTitle('管理分类').click();
  const manager = page.getByRole('dialog', { name: '分类管理' });
  await manager.getByText('多选', { exact: true }).click();
  for (const category of [parent, last]) {
    await manager.getByRole('button', { name: `选择分类 ${category.name}`, exact: true }).click();
  }
  await manager.getByText('删除选中').click();
  await page.getByRole('button', { name: '删除', exact: true }).click();
  await expect(manager.getByText(child.name, { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '撤销' }).click();
  await expect(manager.getByText(child.name, { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(async () => {
    const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), LOCAL_STORAGE_KEY);
    return saved.categories;
  }).toContainEqual(expect.objectContaining({ id: child.id, parentId: parent.id }));
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), LOCAL_STORAGE_KEY);
  for (const category of [parent, child, last]) {
    expect(saved.links).toContainEqual(expect.objectContaining({ id: `${category.id}-link-0`, categoryId: category.id }));
  }
});

test('searching from a distant category returns to the top of broad results', async ({ page }) => {
  const { far } = await seedAnchors(page, true);
  await clickCategory(page, far);
  const scrollRoot = page.locator(SCROLL_ROOT);
  await expect.poll(() => scrollRoot.evaluate(element => element.scrollTop)).toBeGreaterThan(1000);
  await page.getByLabel('搜索站内链接或全网内容').fill('anchor link');
  await expect(scrollRoot.locator('h3 mark').first()).toBeInViewport();
  await expect.poll(() => scrollRoot.evaluate(element => element.scrollTop)).toBeLessThanOrEqual(1);
});
