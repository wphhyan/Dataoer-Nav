import { expect, Page, test } from '@playwright/test';
import {
  ACTIVE_WORKSPACE_KEY,
  AI_CONFIG_KEY,
  LOCAL_STORAGE_KEY,
  ONBOARDING_DONE_KEY,
  SITE_SETTINGS_KEY,
} from '../src/utils/constants';

const seedData = {
  links: [
    {
      id: 'react-docs',
      title: 'React Docs',
      url: 'https://react.dev',
      categoryId: 'dev',
      description: 'UI library documentation',
      tags: ['frontend', 'React'],
      createdAt: 1,
      order: 0,
    },
    {
      id: 'vite-guide',
      title: 'Vite Guide',
      url: 'https://vite.dev',
      categoryId: 'dev',
      description: 'Frontend build tooling',
      tags: ['frontend', 'Vite'],
      createdAt: 2,
      order: 1,
    },
    {
      id: 'reading-list',
      title: 'Reading List',
      url: 'https://example.com/reading',
      categoryId: 'reading',
      description: 'Articles to read later',
      tags: ['reading'],
      createdAt: 3,
      order: 0,
    },
  ],
  categories: [
    { id: 'dev', name: 'Development', icon: 'Code' },
    { id: 'reading', name: 'Reading', icon: 'BookOpen' },
  ],
};

const seedSettings = {
  title: 'Dataoer Test',
  navTitle: 'Test',
  siteMode: 'personal',
  language: 'zh',
  navigationLayout: 'stream',
  cardStyle: 'simple',
  contentMaxWidth: 1200,
  workspaces: [
    { id: 'frontend', name: 'Frontend', categoryIds: ['dev'] },
  ],
  widgets: {
    note: { enabled: true, text: 'A quick test note' },
    countdown: { enabled: false, title: '', targetDate: '' },
    weather: { enabled: false },
  },
};

const mockApi = async (page: Page) => {
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/sync')) {
      if (url.searchParams.get('action') === 'whoami') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            apiVersion: 'v1',
            passwordRequired: false,
            canWrite: false,
            viewPasswordRequired: false,
            canView: false,
          }),
        });
      }
      if (request.method() === 'POST') {
        const payload = request.postDataJSON();
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            apiVersion: 'v1',
            data: {
              ...payload.data,
              meta: {
                ...payload.data.meta,
                updatedAt: Date.now(),
                version: (payload.expectedVersion || 0) + 1,
              },
            },
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, apiVersion: 'v1', data: null }),
      });
    }
    if (url.pathname.endsWith('/shares')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, shares: [] }),
      });
    }
    if (url.pathname.endsWith('/tokens')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, tokens: [] }),
      });
    }
    if (url.pathname.includes('/share/')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          site: { title: 'Shared Nav', language: 'en', accentColor: '99 102 241' },
          categories: [{ id: 'shared', name: 'Shared', icon: 'Folder' }],
          links: [
            {
              id: 'shared-link',
              title: 'Shared React',
              url: 'https://react.dev',
              categoryId: 'shared',
              createdAt: 1,
              tags: ['react'],
            },
          ],
        }),
      });
    }
    return route.fulfill({ status: 404, body: '' });
  });
};

const seedLocalState = async (page: Page, settings = seedSettings, data = seedData) => {
  await page.addInitScript(({ storageKey, settingsKey, workspaceKey, onboardingKey, data, settings }) => {
    localStorage.setItem(storageKey, JSON.stringify(data));
    localStorage.setItem(settingsKey, JSON.stringify(settings));
    localStorage.setItem(workspaceKey, 'all');
    localStorage.setItem(onboardingKey, '1');
    localStorage.setItem('theme', 'light');
  }, {
    storageKey: LOCAL_STORAGE_KEY,
    settingsKey: SITE_SETTINGS_KEY,
    workspaceKey: ACTIVE_WORKSPACE_KEY,
    onboardingKey: ONBOARDING_DONE_KEY,
    data,
    settings,
  });
};

const commandPaletteShortcut = 'Control+K';

test('legacy saved settings restore the large dashboard header with a bounded pinned list', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await mockApi(page);
  const links = Array.from({ length: 205 }, (_, index) => ({
    ...seedData.links[0], id: 'legacy-' + index, title: 'Legacy link ' + index,
    url: 'https://example.com/' + index, pinned: index < 16, order: index,
  }));
  await seedLocalState(page, { ...seedSettings, showGreeting: false, showClock: false } as typeof seedSettings, { links, categories: seedData.categories });
  await page.goto('/');
  await expect(page.locator('.nav-greeting h1')).toBeVisible();
  await expect(page.locator('.nav-greeting time')).toBeVisible();
  await expect(page.locator('.nav-greeting h1')).toHaveCSS('font-size', '59px');
  await expect(page.locator('.quick-rows a')).toHaveCount(16);
  const bounds = await page.locator('.quick-rows').evaluate(el => ({ visible: el.clientHeight, total: el.scrollHeight }));
  expect(bounds.visible).toBeLessThanOrEqual(183);
  expect(bounds.total).toBeGreaterThan(bounds.visible);
  await expect(page.locator('#stream-section-all')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /置顶网站/ })).toHaveCount(0);
  await page.getByRole('button', { name: '排序置顶' }).click();
  await page.getByRole('button', { name: '下移 Legacy link 0', exact: true }).click();
  await expect(page.locator('.quick-rows a').first()).toContainText('Legacy link 1');
  await page.getByRole('button', { name: '保存排序', exact: true }).click();
});

test('wide card slider, outer gutter scrolling and search clear work together', async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await mockApi(page);
  const links = Array.from({ length: 120 }, (_, index) => ({
    ...seedData.links[0], id: 'wide-' + index, title: 'Wide card ' + index,
    url: 'https://example.com/' + index, order: index,
  }));
  await seedLocalState(page, { ...seedSettings, contentMaxWidth: 1600 }, { links, categories: seedData.categories });
  await page.goto('/');
  const scroll = page.locator('#ynav-main-scroll');
  const card = scroll.locator('.nav-card').first();
  await expect(card).toBeVisible();
  const width = () => card.evaluate(el => el.getBoundingClientRect().width);
  const original = await width();

  await page.getByRole('button', { name: '调节主页面宽度' }).click();
  const slider = page.getByRole('slider', { name: '主页面宽度滑块' });
  await slider.fill('2080');
  const initialSlider = await slider.boundingBox();
  await expect.poll(width).toBe(original);
  expect(await slider.boundingBox()).toEqual(initialSlider);
  await slider.dispatchEvent('pointerup');
  await expect.poll(width).toBeGreaterThan(original * 1.4);
  const intermediate = await width();
  await slider.fill('2440');
  await expect.poll(width).toBe(intermediate);
  await slider.dispatchEvent('pointerup');
  await expect.poll(width).toBeGreaterThan(intermediate * 1.5);
  await page.mouse.click(5, 5);

  await page.mouse.move(1780, 700);
  await page.mouse.wheel(0, 500);
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(scroll).toHaveCSS('scrollbar-width', 'auto');
  const beforeTopGutter = await scroll.evaluate(el => el.scrollTop);
  await page.mouse.move(1780, 90);
  await page.mouse.wheel(0, 350);
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(beforeTopGutter);
  const beforeLeftGutter = await scroll.evaluate(el => el.scrollTop);
  await page.mouse.move(8, 700);
  await page.mouse.wheel(0, 350);
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(beforeLeftGutter);

  await page.getByRole('button', { name: '站内', exact: true }).click();
  const search = page.getByLabel('搜索站内链接或全网内容');
  await search.fill('Wide card 81');
  await expect(scroll.getByText('Wide card 81', { exact: true })).toBeVisible();
  await page.locator('.nav-header').getByRole('button', { name: '清空搜索' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(page.locator('.nav-header').getByRole('button', { name: '清空搜索' })).toHaveCount(0);
});

test('desktop dashboard supports search, workspace switching, command palette and adding a link', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page);
  await page.goto('/');

  await expect(page.getByText('A quick test note')).toBeVisible();
  await expect(page.locator('#ynav-main-scroll').getByText('React Docs')).toBeVisible();
  await expect(page.locator('#ynav-main-scroll').getByText('Reading List')).toBeVisible();

  const search = page.getByLabel('搜索站内链接或全网内容');
  await search.fill('react');
  await expect(page.locator('#ynav-main-scroll').getByText('React Docs')).toBeVisible();
  await expect(page.locator('#ynav-main-scroll').getByText('Reading List')).toHaveCount(0);
  await search.fill('');

  await page.keyboard.press(commandPaletteShortcut);
  await expect(page.getByRole('dialog', { name: '命令面板' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: '命令面板' })).toHaveCount(0);

  await page.locator('#ynav-sidebar-workspace').selectOption('frontend');
  await expect(page.locator('#ynav-main-scroll').getByText('React Docs')).toBeVisible();
  await expect(page.locator('#ynav-main-scroll').getByText('Reading List')).toHaveCount(0);

  await page.locator('body').click({ position: { x: 20, y: 300 } });
  await page.keyboard.press('n');
  const addDialog = page.getByRole('dialog', { name: '添加新链接' });
  await expect(addDialog).toBeVisible();
  await addDialog.getByPlaceholder('https://example.com').fill('https://playwright.dev');
  await addDialog.getByPlaceholder('网站标题').fill('Playwright Guide');
  await addDialog.getByRole('button', { name: '保存链接' }).click();

  await expect(page.locator('#ynav-main-scroll').getByText('Playwright Guide')).toBeVisible();
});

test('first-run wizard switches to English and completes without reopening', async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('theme', 'light');
  });
  await page.goto('/');

  const wizard = page.locator('[role="dialog"][aria-modal="true"]');
  await expect(wizard).toBeVisible();
  await expect(wizard.getByText('欢迎使用 Dataoer Nav')).toBeVisible();
  await wizard.getByRole('button', { name: 'English' }).click();
  await expect(wizard.getByText('Welcome to Dataoer Nav')).toBeVisible();
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByRole('button', { name: 'Next' }).click();
  await wizard.getByRole('button', { name: 'Get started' }).click();

  await expect(wizard).toHaveCount(0);
  await expect(page.getByLabel('Search links or the web')).toBeVisible();
  await expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
});

test('English settings tabs have no untranslated Chinese copy', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'en' });
  await page.goto('/');

  await page.getByRole('button', { name: 'Settings' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();

  const tabChecks: Array<[string, string]> = [
    ['Site', 'Page title'],
    ['AI', 'AI provider type'],
    ['Appearance', 'Layout mode'],
    ['Icons', 'Built-in third-party icon libraries'],
    ['Data', 'Data management'],
    ['Extensions', 'Workspaces'],
  ];

  for (const [tab, expectedText] of tabChecks) {
    await dialog.getByRole('button', { name: tab, exact: true }).click();
    await expect(dialog.getByText(expectedText).first()).toBeVisible();
    await expect.poll(async () => {
      const text = await dialog.innerText();
      return text.match(/[\u4e00-\u9fff]/g);
    }).toBeNull();
  }

  await dialog.getByRole('button', { name: 'AI', exact: true }).click();
  await expect(dialog.getByText('Third-party / OpenAI-compatible API', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Google Gemini official / proxy', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: /^AI batch organize/ }).click();
  const batchDialog = page.getByRole('dialog', { name: 'AI batch organize links' });
  await expect(batchDialog).toBeVisible();
  await expect(batchDialog.getByText('AI batch organize', { exact: true })).toBeVisible();
  await expect.poll(async () => {
    const text = await batchDialog.innerText();
    return text.match(/[\u4e00-\u9fff]/g);
  }).toBeNull();
  await batchDialog.getByRole('button', { name: 'Close AI batch organize' }).click();
  await expect(batchDialog).toHaveCount(0);
});

test('mobile sidebar navigation and read-only shared view work', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await page.getByRole('button', { name: '打开侧边栏' }).click();
  await expect(page.locator('aside')).toContainText('分类目录');
  await page.locator('aside').getByRole('button', { name: /Development/ }).click();
  await expect(page.locator('div.fixed.inset-0.z-20')).toHaveCount(0);

  await page.goto('/?share=share-token-123456');
  await expect(page.getByRole('heading', { name: 'Shared Nav' })).toBeVisible();
  await expect(page.getByText('Shared React')).toBeVisible();
  await expect(page.getByText('Read-only share', { exact: true })).toBeVisible();
});

for (const mobile of [false, true]) {
  test.describe(`card interaction mobile=${mobile}`, () => {
    test.use({ hasTouch: mobile, viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
    test('padding opens the link and edit stays independent', async ({ page }) => {
      await mockApi(page);
      await seedLocalState(page);
      await page.goto('/');
      const link = page.locator('#ynav-main-scroll a[href^="https://react.dev"]').first();
      await expect(link).toBeVisible();
      const hits = await link.evaluate(anchor => {
        const rect = anchor.parentElement!.getBoundingClientRect();
        return [0.25, 0.5, 0.75].filter(y =>
          document.elementFromPoint(rect.left + 5, rect.top + rect.height * y)?.closest('a') === anchor
        ).length;
      });
      console.log('padding hits', hits);
      expect.soft(hits).toBe(3);
      const edit = page.getByRole('button', { name: '编辑 React Docs' }).first();
      if (mobile) await edit.tap();
      else await edit.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      expect(page.context().pages()).toHaveLength(1);
    });
  });
}

for (const undo of [false, true]) {
  test(`category interaction undo=${undo}`, async ({ page }) => {
    await mockApi(page);
    await seedLocalState(page);
    await page.goto('/');
    await page.getByTitle('管理分类').click();
    const dialogs = page.getByRole('dialog');
    const remove = dialogs.getByRole('button', { name: '删除分类 Reading' });
    await remove.click();
    await expect(dialogs).toHaveCount(2);
    if (!undo) {
      await page.keyboard.press('Escape');
      await expect(dialogs).toHaveCount(1);
      await expect(remove).toBeFocused();
      return;
    }
    await page.getByRole('button', { name: '删除', exact: true }).click();
    await expect(dialogs.getByText('Reading', { exact: true }).first()).toHaveCount(0);
    await page.getByRole('button', { name: '撤销' }).click({ timeout: 3000 });
    await expect(dialogs.getByText('Reading', { exact: true }).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#stream-section-reading a[href*="/reading"]')).toBeVisible();
  });
}

test('category icon selector resolves uncommon names and aliases and blocks invalid input', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, closeOnBackdrop: true });
  await page.goto('/');

  await page.getByTitle('管理分类').click();
  await page.getByTitle('选择图标').first().click();
  await expect(page.getByRole('dialog')).toHaveCount(2);

  // Esc only closes the top icon picker and restores focus to its trigger.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: '分类管理' })).toBeVisible();
  await expect(page.getByTitle('选择图标').first()).toBeFocused();

  await page.getByTitle('选择图标').first().click();
  const custom = page.getByPlaceholder('例如: star, heart, cloud...');
  const confirm = page.getByRole('button', { name: '确定选择' });

  await custom.fill('aperture');
  await expect(confirm).toBeEnabled();
  await expect(page.getByTitle('Aperture', { exact: true })).toBeVisible();

  await custom.fill('LucideAperture');
  await expect(confirm).toBeEnabled();
  await expect(page.getByTitle('LucideAperture', { exact: true })).toBeVisible();

  await custom.fill('not-a-real-lucide-icon');
  await expect(page.getByText('无效图标')).toBeVisible();
  await expect(confirm).toBeDisabled();

  // Clicking the nested backdrop also closes only the icon picker.
  await page.mouse.click(5, 5);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(page.getByRole('dialog', { name: '分类管理' })).toBeVisible();
});

test('large card collections mount progressively and preserve category navigation and search', async ({ page }) => {
  await mockApi(page);
  const categories = Array.from({ length: 8 }, (_, index) => ({ id: `large-${index}`, name: `Large category ${index}`, icon: 'Folder' }));
  const links = Array.from({ length: 400 }, (_, index) => ({
    id: `large-link-${index}`,
    title: `Large link ${index}`,
    url: `https://large.example/${index}`,
    categoryId: categories[Math.floor(index / 50)].id,
    createdAt: index + 1,
    order: index,
  }));
  await page.addInitScript(({ data, storage, settings, onboarding }) => {
    localStorage.setItem(storage, JSON.stringify(data));
    localStorage.setItem(settings, JSON.stringify({ navigationLayout: 'stream', cardStyle: 'detailed' }));
    localStorage.setItem(onboarding, '1');
  }, { data: { categories, links }, storage: LOCAL_STORAGE_KEY, settings: SITE_SETTINGS_KEY, onboarding: ONBOARDING_DONE_KEY });
  await page.goto('/');

  const cards = page.locator('#ynav-main-scroll a[href^="https://large.example/"]');
  await expect(page.locator('#ynav-main-scroll a[href="https://large.example/0"]')).toBeVisible();
  expect(await cards.count()).toBeLessThan(80);

  await page.locator('aside').getByRole('button', { name: /^Large category 6/ }).click();
  const target = page.locator('#ynav-main-scroll a[href="https://large.example/300"]');
  await expect(target).toBeInViewport();

  await page.setViewportSize({ width: 900, height: 780 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('aside').getByRole('button', { name: /^Large category 6/ }).click();
  await expect(target).toBeInViewport();

  await page.getByLabel('搜索站内链接或全网内容').fill('Large link 399');
  await expect(page.locator('#ynav-main-scroll a[href="https://large.example/399"]')).toBeVisible();
  await expect(cards).toHaveCount(1);
});

test('link tags are hidden by default and can be enabled from appearance settings', async ({ page }) => {
  await mockApi(page);
  const tagOnlyData = {
    links: [{
      id: 'tag-only',
      title: 'Tag Only Link',
      url: 'https://tag-only.example',
      categoryId: 'dev',
      description: 'Clean card',
      tags: ['uniquetag'],
      createdAt: 1,
      order: 0,
    }],
    categories: seedData.categories,
  };
  await seedLocalState(page, seedSettings, tagOnlyData);
  await page.goto('/');

  const scroll = page.locator('#ynav-main-scroll');
  const card = scroll.locator('a[href="https://tag-only.example"]').first();
  await expect(card).toBeVisible();
  await expect(card.getByText('#uniquetag')).toHaveCount(0);
  await expect(page.getByRole('group', { name: '按标签筛选' })).toHaveCount(0);

  const search = page.getByLabel('搜索站内链接或全网内容');
  await search.fill('uniquetag');
  await expect(scroll.locator('a[href="https://tag-only.example"]')).toHaveCount(0);
  await search.fill('');

  await page.getByRole('button', { name: '系统设置' }).first().click();
  const dialog = page.getByRole('dialog', { name: '设置' });
  await dialog.getByRole('button', { name: '外观', exact: true }).click();
  await expect(dialog.getByText('高光动态')).toHaveCount(0);
  const tagToggle = dialog.getByRole('button', { name: '显示链接标签' });
  await expect(tagToggle).toHaveAttribute('aria-pressed', 'false');
  await tagToggle.click();
  await expect(tagToggle).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: '保存设置' }).click();
  await expect(dialog).toHaveCount(0);

  await expect(card.getByText('#uniquetag')).toBeVisible();
  await expect(page.getByRole('group', { name: '按标签筛选' })).toBeVisible();
  await search.fill('uniquetag');
  await expect(scroll.locator('a[href="https://tag-only.example"]')).toHaveCount(1);
});

test('legacy Gemini AI settings are scrubbed locally without sending requests', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page);
  await page.addInitScript(({ aiKey }) => {
    localStorage.setItem(aiKey, JSON.stringify({
      provider: 'gemini',
      apiKey: 'AIzaSyLegacyMigrationTest000001',
      baseUrl: 'https://generativelanguage.googleapis.com',
      model: 'gemini-2.5-flash',
    }));
  }, { aiKey: AI_CONFIG_KEY });

  const aiRequests: string[] = [];
  page.on('request', request => {
    const url = request.url();
    if (url.includes('/api/v1/ai-proxy') || url.includes('api.openai.com') || url.includes('generativelanguage.googleapis.com')) {
      aiRequests.push(url);
    }
  });

  await page.goto('/');
  await expect.poll(async () => page.evaluate((key) => {
    try {
      return JSON.parse(localStorage.getItem(key) || '{}').apiKey;
    } catch {
      return null;
    }
  }, AI_CONFIG_KEY)).toBe('');

  await page.getByRole('button', { name: '系统设置' }).first().click();
  const dialog = page.getByRole('dialog', { name: '设置' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'AI 助手', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('旧版 Gemini 配置已停用');
  await expect(dialog.locator('input[type="password"]')).toHaveValue('');
  await dialog.getByRole('button', { name: '测试连接' }).click();
  await expect(dialog.getByText('请先填写 Base URL 和 API Key')).toBeVisible();
  expect(aiRequests).toEqual([]);
});

test('sorting pinned links keeps large main grids progressively mounted', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await mockApi(page);
  const categories = [{ id: 'pinned-cat', name: 'Pinned category', icon: 'Folder' }];
  const links = Array.from({ length: 600 }, (_, index) => ({
    id: `pinned-sort-${index}`,
    title: `Pinned sort link ${index}`,
    url: `https://pinned-sort.example/${index}`,
    categoryId: 'pinned-cat',
    description: index % 2 === 0 ? 'Performance check description' : undefined,
    createdAt: index + 1,
    order: index,
    pinned: index < 16,
    pinnedOrder: index < 16 ? index : undefined,
  }));
  await seedLocalState(page, {
    ...seedSettings,
    navigationLayout: 'single',
    cardStyle: 'detailed',
    contentMaxWidth: 1600,
  }, { categories, links });
  await page.goto('/');

  const mainCards = page.locator('#ynav-main-scroll a[href^="https://pinned-sort.example/"]');
  await expect(mainCards.first()).toBeVisible();
  const initialCount = await mainCards.count();
  expect(initialCount).toBeLessThan(80);

  await page.getByRole('button', { name: '排序置顶' }).click();
  await expect(page.locator('.quick-sort-actions').first()).toBeVisible();
  expect(await mainCards.count()).toBeLessThan(80);
  await expect(page.locator('.nav-header').getByRole('button', { name: '取消' })).toBeVisible();
});
