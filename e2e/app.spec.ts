import { expect, Page, test } from '@playwright/test';
import {
  ACTIVE_WORKSPACE_KEY,
  AI_CONFIG_KEY,
  LOCAL_STORAGE_KEY,
  ONBOARDING_DONE_KEY,
  PRIVATE_VAULT_KEY,
  SESSION_ONLY_CREDENTIALS_KEY,
  SITE_SETTINGS_KEY,
  SYNC_PASSWORD_KEY,
  VIEW_PASSWORD_KEY,
} from '../src/utils/constants';
import { encryptPrivateVault } from '../src/utils/privateVault';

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
  await page.locator('.quick-links').getByRole('button', { name: '排序置顶' }).click();
  await page.getByRole('button', { name: '下移 Legacy link 0', exact: true }).click();
  await expect(page.locator('.quick-rows b').first()).toContainText('Legacy link 1');
  await page.getByRole('button', { name: '完成', exact: true }).click();
  await expect(page.locator('.quick-rows a').first()).toContainText('Legacy link 1');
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
  await seedLocalState(page, { ...seedSettings, language: 'zh', closeOnBackdrop: true });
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
  const custom = page.getByPlaceholder('例如：star、heart、cloud…');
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

test('recent visits persist locally, show more than three entries, clean deleted links, and skip hidden links', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  const categories = [{ id: 'recent-cat', name: 'Recent category', icon: 'Folder' }];
  const links = [
    ...Array.from({ length: 5 }, (_, index) => ({
      id: `recent-${index}`,
      title: `Recent link ${index}`,
      url: `https://recent.example/${index}`,
      categoryId: 'recent-cat',
      description: `Recent item ${index}`,
      createdAt: index + 1,
      order: index,
    })),
    {
      id: 'hidden-recent',
      title: 'Hidden Secret Link',
      url: 'https://recent.example/hidden',
      categoryId: 'recent-cat',
      description: 'Should never be recorded',
      hidden: true,
      createdAt: 99,
      order: 99,
    },
  ];
  await seedLocalState(page, { ...seedSettings, showGreeting: true, showClock: false }, { categories, links });
  await page.addInitScript(({ syncPassword }) => {
    localStorage.setItem(syncPassword, 'reveal-hidden-pass');
    if (!sessionStorage.getItem('seeded_stale_recent')) {
      sessionStorage.setItem('seeded_stale_recent', '1');
      localStorage.setItem('ynav_recent_links', JSON.stringify(['deleted-stale-id', 'hidden-recent']));
    }
  }, { syncPassword: SYNC_PASSWORD_KEY });
  await page.goto('/');

  // Stale deleted ID and hidden link ID are auto-cleaned from local storage
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ynav_recent_links') || '[]'))).toEqual([]);

  // Even an unlocked hidden bookmark must stay out of smart folders and visit counts.
  await page.getByRole('button', { name: '智能导航' }).click();
  const smart = page.getByRole('dialog', { name: '智能导航' });
  await expect(smart.getByRole('link')).toHaveCount(5);
  await expect(smart.getByText('Hidden Secret Link')).toHaveCount(0);
  await smart.getByRole('button', { name: '关闭', exact: true }).click();

  // Clicking a revealed hidden link never records it
  await page.locator('#ynav-main-scroll a[href="https://recent.example/hidden"]').dispatchEvent('click', { button: 0 });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ynav_recent_links') || '[]'))).toEqual([]);

  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('ynav_visit_counts') || '{}'))).toEqual({});
  for (const index of [0, 1, 2, 3, 4]) {
    await page.locator(`#ynav-main-scroll a[data-visit-id="recent-${index}"]`).dispatchEvent('click', { button: 0 });
  }
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ynav_recent_links') || '[]'))).toEqual([
    'recent-4', 'recent-3', 'recent-2', 'recent-1', 'recent-0',
  ]);

  await page.getByRole('button', { name: '最近访问', exact: true }).last().click();
  const recentPanel = page.locator('.quick-rows-recent');
  await expect(recentPanel.locator('a[data-visit-id]')).toHaveCount(5);
  expect(await recentPanel.evaluate(element => element.scrollHeight)).toBeGreaterThan(await recentPanel.evaluate(element => element.clientHeight));

  await page.reload();
  await page.getByRole('button', { name: '最近访问', exact: true }).last().click();
  await expect(page.locator('.quick-rows-recent a[data-visit-id]')).toHaveCount(5);
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('ynav_last_visits') || '{}')).length)).toBe(5);
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('ynav_visit_counts') || '{}')).length)).toBe(5);
  await page.getByRole('button', { name: '清空最近访问' }).click();
  await page.getByRole('button', { name: '清空记录' }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ynav_recent_links'))).toBe('[]');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ynav_last_visits'))).toBeNull();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ynav_visit_counts'))).toBeNull();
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

test('appearance presets preview, restore, cancel and save without changing tags or width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  await seedLocalState(page);
  await page.goto('/');
  const surface = page.locator('main.nav-surface');
  const card = surface.locator('.nav-card').first();
  const dialog = page.getByRole('dialog', { name: '设置' });
  const open = async () => {
    await page.getByRole('button', { name: '系统设置' }).first().click();
    await dialog.getByRole('button', { name: '外观', exact: true }).click();
  };
  await open();
  await dialog.getByRole('group', { name: '布局预设' }).getByRole('button', { name: /^紧凑/ }).click();
  await dialog.getByRole('button', { name: '雾霾蓝' }).click();
  await expect(surface).toHaveAttribute('data-palette', 'mist');
  await expect(card).toHaveAttribute('data-card-style', 'compact');
  await dialog.getByRole('button', { name: '还原布局与配色' }).click();
  await expect(card).toHaveAttribute('data-card-style', 'simple');
  await expect(surface).not.toHaveAttribute('data-palette', 'mist');
  await dialog.getByRole('button', { name: '陶土红' }).click();
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await expect(surface).not.toHaveAttribute('data-palette', 'clay');
  await open();
  await dialog.getByRole('button', { name: /^极简/ }).click();
  await dialog.getByRole('button', { name: '鼠尾草' }).click();
  await dialog.getByRole('button', { name: '保存设置' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(surface).toHaveAttribute('data-palette', 'sage');
  await expect(surface.locator('.nav-hero')).toHaveCount(0);
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '{}'), SITE_SETTINGS_KEY))
    .toMatchObject({ accentColor: '75 105 91', cardStyle: 'simple', showGreeting: false, showClock: false,
      contentMaxWidth: 1200, showTags: false });
  await surface.locator('#ynav-main-scroll a[data-visit-id="react-docs"]').dispatchEvent('click', { button: 0 });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ynav_recent_links') || '[]')))
    .toContain('react-docs');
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

test('opening mobile search preserves the selected internal search mode', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  const unpinnedData = {
    links: seedData.links.map(link => ({ ...link, pinned: false })),
    categories: seedData.categories,
  };
  await seedLocalState(page, { ...seedSettings, dashboardHeaderVersion: 1, showGreeting: false, showClock: false }, unpinnedData);
  await page.goto('/');

  const search = page.getByLabel('搜索站内链接或全网内容').last();
  await expect(search).toBeHidden();
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(search).toBeVisible();
  await page.getByRole('button', { name: '站内', exact: true }).click();
  await expect(search).toHaveAttribute('placeholder', '搜索资源，多词用空格或逗号分隔…');

  // Closing and reopening mobile search keeps internal mode instead of resetting to external
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(search).toBeHidden();
  await page.getByRole('button', { name: '搜索', exact: true }).click();
  await expect(search).toBeVisible();
  await expect(search).toHaveAttribute('placeholder', '搜索资源，多词用空格或逗号分隔…');
});

test('mobile toolbar keeps primary actions visible, switches theme and route under More, and stays intact on short desktop', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await mockApi(page);
  const routeData = {
    links: [{ ...seedData.links[0], routes: [{ id: 'office-route', name: 'Office LAN', url: 'https://office.example/react' }] }],
    categories: seedData.categories,
  };
  await seedLocalState(
    page,
    {
      ...seedSettings,
      navNameText: 'Dataoer Ultra Long Personal Navigation Station',
      showGreeting: false,
      showClock: false,
      routeRules: [{ id: 'office-rule', hostPattern: 'office.example', routeName: 'Office LAN' }],
    },
    routeData,
  );
  await page.goto('/');

  const header = page.locator('.nav-header');
  const brandBox = await header.locator('.nav-brand').boundingBox();
  expect(brandBox?.width ?? 0).toBeGreaterThan(100);
  await expect(header.getByRole('button', { name: '搜索', exact: true })).toBeVisible();
  await expect(header.getByRole('button', { name: '添加链接' })).toBeVisible();
  await expect(header.getByRole('button', { name: '切换主题' })).toBeHidden();
  await expect(header.getByRole('button', { name: '系统设置' })).toBeHidden();

  // Switch theme via More -> Theme -> Dark
  await header.getByRole('button', { name: '更多操作' }).click();
  await expect(page.getByRole('button', { name: '切换主题' })).toBeVisible();
  await page.getByRole('button', { name: '切换主题' }).click();
  await page.getByRole('button', { name: '深色模式' }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(true);

  // Switch route via More -> Route -> Office LAN
  await header.getByRole('button', { name: '更多操作' }).click();
  await page.getByRole('button', { name: '自动' }).click();
  await page.getByRole('button', { name: /Office LAN/ }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ynav_active_route_mode_v1'))).toBe('Office LAN');

  // Open settings via More
  await header.getByRole('button', { name: '更多操作' }).click();
  await page.getByRole('button', { name: '系统设置' }).last().click();
  await expect(page.getByRole('dialog', { name: '设置' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Short desktop window (width >= 768, height <= 650) still shows desktop secondary controls
  await page.setViewportSize({ width: 1280, height: 600 });
  await expect(header.getByRole('button', { name: '切换主题' })).toBeVisible();
  await expect(header.getByRole('button', { name: '系统设置' })).toBeVisible();
  await expect(header.getByRole('button', { name: '更多操作' })).toBeHidden();
});

test('recent visits never record private vault links', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page);
  const privateCipher = await encryptPrivateVault('private-test-password', {
    links: [{ id: 'private-recent', title: 'Private Recent', url: 'https://recent.example/private', categoryId: '__private__', createdAt: 2 }],
  });
  await seedLocalState(page, {
    ...seedSettings,
    showGreeting: true,
    showClock: false,
  }, {
    categories: seedData.categories,
    links: [{ id: 'public-recent', title: 'Public Recent', url: 'https://recent.example/public', categoryId: 'dev', createdAt: 1 }],
  });
  await page.addInitScript(({ privacy, vault, syncPassword, cipher }) => {
    localStorage.setItem(privacy, '1');
    localStorage.setItem(vault, cipher);
    localStorage.setItem(syncPassword, 'private-test-password');
  }, { privacy: 'ynav_privacy_group_enabled', vault: PRIVATE_VAULT_KEY, syncPassword: SYNC_PASSWORD_KEY, cipher: privateCipher });
  await page.goto('/');

  await page.locator('#ynav-main-scroll a[data-visit-id="public-recent"]').dispatchEvent('click', { button: 0 });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ynav_recent_links') || '[]'))).toEqual(['public-recent']);
  await page.locator('aside').getByRole('button', { name: /隐私分组/ }).click();
  await page.getByPlaceholder('请输入密码').fill('private-test-password');
  await page.getByRole('button', { name: '解锁', exact: true }).click();
  const privateCard = page.locator('#ynav-main-scroll a[href="https://recent.example/private"]');
  await expect(privateCard).toBeVisible();
  await privateCard.dispatchEvent('click', { button: 0 });
  await expect.poll(() => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('ynav_last_visits') || '{}')))).toEqual(['public-recent']);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('ynav_recent_links') || '[]'))).toEqual(['public-recent']);
});

test('password unlock screen and icon selector use English translations', async ({ page }) => {
  await page.route('**/api/v1/sync*', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('action') === 'whoami') {
      return route.fulfill({ json: { success: true, passwordRequired: true, canWrite: false, canView: false } });
    }
    return route.fulfill({ status: 401, json: { success: false, error: 'Unauthorized' } });
  });
  await page.addInitScript(({ settings, onboarding }) => {
    localStorage.setItem(settings, JSON.stringify({ language: 'en', siteMode: 'personal' }));
    localStorage.setItem(onboarding, '1');
  }, { settings: SITE_SETTINGS_KEY, onboarding: ONBOARDING_DONE_KEY });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Enter the sync password to unlock' })).toBeVisible();
  await expect(page.getByLabel('Sync password')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show password' })).toBeVisible();
  await expect(page.getByPlaceholder('Enter the sync password')).toBeVisible();
  await page.getByPlaceholder('Enter the sync password').fill('wrong-pass');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('alert')).toContainText(/incorrect|wrong|failed|password/i);

  // Verify IconSelector English translations too
  await page.unroute('**/api/v1/sync*');
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'en' });
  await page.goto('/');
  await page.getByTitle('Manage categories').click();
  await page.getByTitle('选择图标').or(page.locator('button[title*="icon" i], button[title*="图标"]')).first().click();
  await expect(page.getByRole('button', { name: 'Built-in icons (Lucide)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Third-party & custom icons' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Use selected icon' })).toBeVisible();
  await expect(page.getByPlaceholder('Search icons…')).toBeVisible();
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

  await page.getByRole('button', { name: '排序置顶' }).first().click();
  await expect(page.locator('.quick-sort-actions').first()).toBeVisible();
  expect(await mainCards.count()).toBeLessThan(80);
  await expect(page.locator('.nav-header').getByRole('button', { name: '完成' })).toBeVisible();
});

test('system font stack makes zero webfont requests and icon library loads lazily on demand', async ({ page }) => {
  const requestedUrls: string[] = [];
  page.on('request', req => requestedUrls.push(req.url()));
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'zh' });
  await page.goto('/');

  await expect(page.locator('#ynav-main-scroll')).toBeVisible();
  expect(requestedUrls.filter(url => /\.woff2(\?|$)/i.test(url))).toEqual([]);

  await page.getByTitle('管理分类').click();
  await page.getByTitle('选择图标').first().click();
  await expect(page.getByRole('button', { name: '内置图标（Lucide）' })).toBeVisible();
  expect(requestedUrls.some(url => /IconLibraryBrowser/i.test(url))).toBe(false);

  await page.getByRole('button', { name: '第三方与自定义图标' }).click();
  await expect(page.getByRole('button', { name: /上传|自定义/ }).first()).toBeVisible();
  expect(requestedUrls.some(url => /IconLibraryBrowser/i.test(url))).toBe(true);
});

test('keeping AI API key local strips it from cloud sync payloads while preserving it locally', async ({ page }) => {
  const syncedPayloads: any[] = [];
  await mockApi(page);
  await page.route('**/api/v1/sync*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.searchParams.get('action') === 'whoami') {
      return route.fulfill({ json: { success: true, apiVersion: 'v1', passwordRequired: true, canWrite: true, canView: true } });
    }
    if (request.method() === 'POST') {
      const payload = request.postDataJSON();
      syncedPayloads.push(payload);
      return route.fulfill({
        json: {
          success: true,
          apiVersion: 'v1',
          data: { ...payload.data, meta: { ...payload.data.meta, updatedAt: Date.now(), version: (payload.expectedVersion || 0) + 1 } },
        },
      });
    }
    return route.fulfill({ json: { success: true, apiVersion: 'v1', data: null } });
  });

  await seedLocalState(page, { ...seedSettings, language: 'zh' });
  await page.addInitScript(({ syncPassword }) => {
    localStorage.setItem(syncPassword, 'test-sync-pass');
  }, { syncPassword: SYNC_PASSWORD_KEY });
  await page.goto('/');

  await page.getByRole('button', { name: '系统设置' }).first().click();
  const dialog = page.getByRole('dialog', { name: '设置' });
  await dialog.getByRole('button', { name: 'AI 助手', exact: true }).click();
  await dialog.getByPlaceholder(/https:\/\/api\.openai\.com\/v1/).fill('https://api.example.com/v1');
  await dialog.locator('input[type="password"]').fill('sk-local-only-secret');
  await dialog.getByPlaceholder(/gpt-4o-mini|模型/).fill('gpt-4o-mini');
  await dialog.getByRole('checkbox', { name: /仅本机保存 API Key/ }).check();
  await dialog.getByRole('button', { name: '保存设置' }).click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(() => syncedPayloads.length, { timeout: 8000 }).toBeGreaterThanOrEqual(1);
  const lastSyncedAi = syncedPayloads[syncedPayloads.length - 1].data.aiConfig;
  expect(lastSyncedAi.keepApiKeyLocal).toBe(true);
  expect(lastSyncedAi.apiKey).toBe('');
  expect(lastSyncedAi.baseUrl).toBe('https://api.example.com/v1');
  expect(lastSyncedAi.model).toBe('gpt-4o-mini');

  const localAi = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), AI_CONFIG_KEY);
  expect(localAi.apiKey).toBe('sk-local-only-secret');
  expect(localAi.keepApiKeyLocal).toBe(true);
});

test('default zh load skips en and SharedView chunks; switching to English lazy-loads en dictionary across core modals', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'zh' });
  const isEnModule = (url: string) => /(\/assets\/en-[^/]+\.js|\/src\/i18n\/en\.ts)/i.test(url);
  const isSharedModule = (url: string) => /(\/assets\/SharedView-[^/]+\.js|\/src\/components\/SharedView\.tsx)/i.test(url);
  const requestedUrls: string[] = [];
  page.on('request', request => requestedUrls.push(request.url()));
  await page.goto('/');

  await expect(page.locator('#ynav-main-scroll')).toBeVisible();
  expect(requestedUrls.some(isEnModule)).toBe(false);
  expect(requestedUrls.some(isSharedModule)).toBe(false);

  // Switch language to English in Settings and save
  await page.getByRole('button', { name: '系统设置' }).first().click();
  const settingsDialog = page.getByRole('dialog', { name: '设置' });
  await settingsDialog.getByRole('button', { name: 'English' }).click();
  await settingsDialog.getByRole('button', { name: '保存设置' }).click();
  await expect.poll(() => requestedUrls.some(isEnModule)).toBe(true);
  await expect(page.getByRole('button', { name: 'Settings' }).first()).toBeVisible();

  // Verify LinkModal renders in English
  await page.getByRole('button', { name: 'Add link' }).first().click();
  const linkDialog = page.getByRole('dialog', { name: 'Add link' });
  await expect(linkDialog).toBeVisible();
  await expect(linkDialog.getByRole('button', { name: 'Save link' })).toBeVisible();
  await linkDialog.getByRole('button', { name: 'Icons' }).click();
  await expect(linkDialog.getByRole('button', { name: 'Icon libraries' })).toBeVisible();
  await expect(linkDialog.getByRole('button', { name: 'Text icon' })).toBeVisible();
  await linkDialog.getByRole('button', { name: 'Close' }).click();

  // Verify CategoryManagerModal renders in English
  await page.getByTitle('Manage categories').click();
  const catDialog = page.getByRole('dialog', { name: 'Manage categories' });
  await expect(catDialog).toBeVisible();
  await expect(catDialog.getByPlaceholder('Category name')).toBeVisible();
  await catDialog.getByRole('button', { name: 'Close category manager' }).click();

  // Verify CommandPalette commands render in English
  await page.keyboard.press('ControlOrMeta+k');
  const paletteDialog = page.getByRole('dialog', { name: 'Command palette' });
  await expect(paletteDialog).toBeVisible();
  await expect(paletteDialog.getByText('Open settings')).toBeVisible();
  await page.keyboard.press('Escape');

  // Verify ContextMenu renders in English
  await page.locator('.nav-card').first().click({ button: 'right' });
  await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit link' })).toBeVisible();
  await page.keyboard.press('Escape');
});

test('English shared view lazy-loads SharedView and renders localized English labels', async ({ page }) => {
  await page.route('**/api/v1/share/*', async route => {
    await route.fulfill({
      json: {
        success: true,
        site: { title: 'Team Links', language: 'en', showTags: false },
        categories: [{ id: 'common', name: 'Tools', icon: 'Folder' }],
        links: [{ id: 's1', title: 'Example', url: 'https://example.com', categoryId: 'common', createdAt: 1 }]
      }
    });
  });

  const isEnModule = (url: string) => /(\/assets\/en-[^/]+\.js|\/src\/i18n\/en\.ts)/i.test(url);
  const isSharedModule = (url: string) => /(\/assets\/SharedView-[^/]+\.js|\/src\/components\/SharedView\.tsx)/i.test(url);
  const requestedUrls: string[] = [];
  page.on('request', request => requestedUrls.push(request.url()));
  await page.goto('/?share=demo-token');

  await expect(page.getByRole('heading', { name: 'Team Links' })).toBeVisible();
  await expect(page.getByText('Read-only share', { exact: true })).toBeVisible();
  expect(requestedUrls.some(isSharedModule)).toBe(true);
  expect(requestedUrls.some(isEnModule)).toBe(true);
});

test('stale chunk preload error reloads once and blocks immediate reload loops', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'zh' });
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll')).toBeVisible();

  let mainFrameNavigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) mainFrameNavigations += 1;
  });

  const firstPrevented = await Promise.all([
    page.waitForEvent('load'),
    page.evaluate(() => {
      const event = new Event('vite:preloadError', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }),
  ]).then(([, prevented]) => prevented);

  expect(firstPrevented).toBe(true);
  await expect(page.locator('#ynav-main-scroll')).toBeVisible();
  const navigationsAfterFirst = mainFrameNavigations;
  expect(navigationsAfterFirst).toBe(1);

  const reloadMarker = await page.evaluate(() => sessionStorage.getItem('ynav_chunk_reload_at'));
  expect(reloadMarker).toBeTruthy();

  const secondPrevented = await page.evaluate(() => {
    const event = new Event('vite:preloadError', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(secondPrevented).toBe(false);
  await page.waitForTimeout(400);
  expect(mainFrameNavigations).toBe(navigationsAfterFirst);
});

test('app update banner displays in zh/en, dismisses, and reloads on click', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'zh' });
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll')).toBeVisible();

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('ynav:app-update-available', { detail: { source: 'entry' } }));
  });
  const banner = page.getByRole('status').filter({ hasText: '发现新版本，点击刷新' });
  await expect(banner).toBeVisible();

  await banner.getByRole('button', { name: '关闭新版本提示' }).click();
  await expect(banner).toHaveCount(0);

  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('ynav:app-update-available', { detail: { source: 'sw' } }));
  });
  await expect(banner).toBeVisible();
  await Promise.all([
    page.waitForEvent('load'),
    banner.getByRole('button', { name: '刷新', exact: true }).click(),
  ]);
  await expect(page.locator('#ynav-main-scroll')).toBeVisible();

  await page.getByRole('button', { name: '系统设置' }).first().click();
  const settingsDialog = page.getByRole('dialog', { name: '设置' });
  await settingsDialog.getByRole('button', { name: 'English' }).click();
  await settingsDialog.getByRole('button', { name: '保存设置' }).click();
  await expect(page.getByRole('button', { name: 'Settings' }).first()).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent('ynav:app-update-available', { detail: { source: 'entry' } }));
  });
  const enBanner = page.getByRole('status').filter({ hasText: 'New version available' });
  await expect(enBanner).toBeVisible();
  await expect(enBanner.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible();
});

test('unlocking legacy v1 private vault transparently upgrades cipher to v2', async ({ page }) => {
  await mockApi(page);
  const v1Cipher = await encryptPrivateVault('upgrade-pass', {
    links: [{ id: 'v1-link', title: 'Legacy Vault Link', url: 'https://vault.example/v1', categoryId: '__private__', createdAt: 1 }],
  }, 'v1');
  expect(v1Cipher.startsWith('v1.')).toBe(true);

  await seedLocalState(page, { ...seedSettings, language: 'zh' });
  await page.addInitScript(({ vaultKey, syncKey, cipher }) => {
    localStorage.setItem('ynav_privacy_group_enabled', '1');
    localStorage.setItem(vaultKey, cipher);
    localStorage.setItem(syncKey, 'upgrade-pass');
  }, { vaultKey: PRIVATE_VAULT_KEY, syncKey: SYNC_PASSWORD_KEY, cipher: v1Cipher });

  await page.goto('/');
  await page.locator('aside').getByRole('button', { name: /隐私分组/ }).click();
  await page.getByPlaceholder('请输入密码').fill('upgrade-pass');
  await page.getByRole('button', { name: '解锁', exact: true }).click();
  await expect(page.locator('#ynav-main-scroll').getByText('Legacy Vault Link', { exact: true })).toBeVisible();

  await expect.poll(async () => {
    const stored = await page.evaluate((key) => localStorage.getItem(key) || '', PRIVATE_VAULT_KEY);
    return stored.startsWith('v2.');
  }).toBe(true);
});

test('session-only credentials toggle migrates sync and view passwords to sessionStorage', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'zh' });
  await page.addInitScript(({ syncKey, viewKey }) => {
    localStorage.setItem(syncKey, 'persisted-sync');
    localStorage.setItem(viewKey, 'persisted-view');
  }, { syncKey: SYNC_PASSWORD_KEY, viewKey: VIEW_PASSWORD_KEY });

  await page.goto('/');
  await page.getByRole('button', { name: '系统设置' }).first().click();
  const dialog = page.getByRole('dialog', { name: '设置' });
  await dialog.getByRole('button', { name: /数据管理|数据/ }).click();
  const checkbox = dialog.getByRole('checkbox', { name: /仅本次会话记住同步密码与访问密码/ });
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();

  const afterToggle = await page.evaluate(({ syncKey, viewKey, flagKey }) => ({
    flag: localStorage.getItem(flagKey),
    localSync: localStorage.getItem(syncKey),
    localView: localStorage.getItem(viewKey),
    sessionSync: sessionStorage.getItem(syncKey),
    sessionView: sessionStorage.getItem(viewKey),
  }), { syncKey: SYNC_PASSWORD_KEY, viewKey: VIEW_PASSWORD_KEY, flagKey: SESSION_ONLY_CREDENTIALS_KEY });

  expect(afterToggle).toEqual({
    flag: '1',
    localSync: null,
    localView: null,
    sessionSync: 'persisted-sync',
    sessionView: 'persisted-view',
  });
});

test('category drag sorting auto-saves, supports undo, auto-sort, and touch-action none', async ({ page }) => {
  await mockApi(page);
  const categories = [{ id: 'sort-cat', name: 'Sort Cat', icon: 'Folder' }];
  const links = [
    { id: 's1', title: 'Zeta', url: 'https://z.example', categoryId: 'sort-cat', createdAt: 1, order: 0 },
    { id: 's2', title: 'Beta', url: 'https://b.example', categoryId: 'sort-cat', createdAt: 2, order: 1 },
    { id: 's3', title: 'Alpha', url: 'https://a.example', categoryId: 'sort-cat', createdAt: 3, order: 2 },
  ];
  await page.addInitScript(({ settingsKey, dataKey, onboardingKey, settings, data }) => {
    if (sessionStorage.getItem('__sort_e2e_seeded')) return;
    sessionStorage.setItem('__sort_e2e_seeded', '1');
    localStorage.setItem(onboardingKey, '1');
    localStorage.setItem(settingsKey, JSON.stringify(settings));
    localStorage.setItem(dataKey, JSON.stringify(data));
  }, {
    settingsKey: SITE_SETTINGS_KEY,
    dataKey: LOCAL_STORAGE_KEY,
    onboardingKey: ONBOARDING_DONE_KEY,
    settings: { ...seedSettings, navigationLayout: 'stream' },
    data: { categories, links },
  });

  await page.goto('/');
  const sec = page.locator('#stream-section-sort-cat');
  await expect(sec.locator('h3')).toHaveText(['Zeta', 'Beta', 'Alpha']);

  await sec.getByRole('button', { name: '排序', exact: true }).click();
  const cards = sec.locator('[role="button"]');
  await expect(cards).toHaveCount(3);
  const touchAction = await cards.first().evaluate((el) => getComputedStyle(el).touchAction);
  expect(touchAction).toBe('none');

  // Drag first card onto third card
  const from = await cards.nth(0).boundingBox();
  const to = await cards.nth(2).boundingBox();
  expect(from && to).toBeTruthy();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(from!.x + from!.width / 2 + 12, from!.y + from!.height / 2, { steps: 3 });
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 10 });
  await page.mouse.up();
  // @dnd-kit PointerSensor keeps a 50ms document click-capture guard after drag end
  await page.waitForTimeout(80);

  await expect(sec.locator('h3')).toHaveText(['Beta', 'Alpha', 'Zeta']);
  // Undo rolls back to snapshot before entering sort mode
  await sec.getByRole('button', { name: '撤销' }).click();
  await expect(sec.locator('h3')).toHaveText(['Zeta', 'Beta', 'Alpha']);

  // Enter sort again, run auto-sort by title, then reload immediately without clicking save
  await sec.getByRole('button', { name: '排序', exact: true }).click();
  await sec.getByRole('button', { name: '自动排序' }).click();
  await page.getByRole('menuitem', { name: '按标题 A-Z' }).click();
  await expect(sec.locator('h3')).toHaveText(['Alpha', 'Beta', 'Zeta']);

  await page.reload();
  await expect(page.locator('#stream-section-sort-cat h3')).toHaveText(['Alpha', 'Beta', 'Zeta']);
});

test('single-category parent with children exposes inline sort controls and common category move persists', async ({ page }) => {
  await mockApi(page);
  const categories = [
    { id: 'common', name: '常用推荐', icon: 'Star' },
    { id: 'parent', name: '开发工具', icon: 'Code' },
    { id: 'child', name: '前端框架', icon: 'Layout', parentId: 'parent' },
  ];
  const links = [
    { id: 'p1', title: 'ParentOne', url: 'https://p1.example', categoryId: 'parent', createdAt: 1, order: 0 },
    { id: 'p2', title: 'ParentTwo', url: 'https://p2.example', categoryId: 'parent', createdAt: 2, order: 1 },
    { id: 'c1', title: 'React', url: 'https://react.example', categoryId: 'child', createdAt: 3, order: 0 },
    { id: 'c2', title: 'Vue', url: 'https://vue.example', categoryId: 'child', createdAt: 4, order: 1 },
  ];
  await page.addInitScript(({ settingsKey, dataKey, onboardingKey, settings, data }) => {
    if (sessionStorage.getItem('__cat_sort_e2e_seeded')) return;
    sessionStorage.setItem('__cat_sort_e2e_seeded', '1');
    localStorage.setItem(onboardingKey, '1');
    localStorage.setItem(settingsKey, JSON.stringify(settings));
    localStorage.setItem(dataKey, JSON.stringify(data));
  }, {
    settingsKey: SITE_SETTINGS_KEY,
    dataKey: LOCAL_STORAGE_KEY,
    onboardingKey: ONBOARDING_DONE_KEY,
    settings: { ...seedSettings, navigationLayout: 'single' },
    data: { categories, links },
  });

  await page.goto('/');
  await page.locator('aside').getByText('开发工具').click();
  // Both own links group and child subgroup should expose sort buttons
  const sortButtons = page.locator('#ynav-main-scroll').getByRole('button', { name: '排序', exact: true });
  await expect(sortButtons).toHaveCount(2);

  // Move 'common' down in CategoryManagerModal and confirm it stays moved after reload
  await page.locator('aside').getByRole('button', { name: /管理分类|分类管理/ }).first().click();
  const modal = page.getByRole('dialog');
  await expect(modal.locator('button[title="拖动同级排序"]').first()).toBeVisible();
  await modal.locator('button[title="下移（同级内）"]').first().click();
  await page.waitForTimeout(250);
  await page.reload();
  await page.locator('aside').getByRole('button', { name: /管理分类|分类管理/ }).first().click();
  const firstCatText = await page.getByRole('dialog').locator('span.font-medium.truncate').first().innerText();
  expect(firstCatText).toContain('开发工具');
});

test('organizer reviews one exact group, keeps the chosen bookmark and supports undo', async ({ page }) => {
  await mockApi(page);
  const links = ['First', 'Second', 'Third', 'Fourth', 'Anchor'].map((title, order) => ({
    ...seedData.links[0], id: 'review-' + order, title, order,
    url: 'https://example.org/' + (order === 4 ? 'a#part' : order < 2 ? 'a' : 'b')
  }));
  await seedLocalState(page, { ...seedSettings, navigationLayout: 'stream' }, { ...seedData, links });
  await page.goto('/');
  await page.getByRole('button', { name: '书签整理中心' }).click();
  const dialog = page.getByRole('dialog', { name: '书签整理中心' });
  await dialog.getByLabel('筛选条件').selectOption('exact');
  const rows = dialog.locator('[data-organizer-row]');
  await expect(rows).toHaveCount(4);
  await dialog.getByRole('button', { name: /逐组检查重复/ }).click();
  await dialog.getByRole('radio', { name: /Second/ }).check();
  await expect(dialog.getByText(/合并预览 · Second/)).toBeVisible();
  await dialog.getByRole('button', { name: '确认合并本组' }).click();
  await dialog.getByRole('button', { name: '返回列表' }).click();
  await expect(rows).toHaveCount(2);
  await dialog.getByLabel('筛选条件').selectOption('all');
  await expect(rows).toHaveCount(4);
  await expect(dialog.locator('[data-organizer-row="review-0"]')).toHaveCount(0);
  await expect(dialog.locator('[data-organizer-row="review-1"]')).toBeVisible();
  await dialog.getByRole('button', { name: /撤销/ }).click();
  await expect(rows).toHaveCount(5);
});

test('bookmark organizer supports position jump, multi-step undo/redo, and batch category move', async ({ page }) => {
  const categories = [
    { id: 'dev', name: '开发工具', icon: 'Code' },
    { id: 'news', name: '资讯阅读', icon: 'Newspaper' },
  ];
  const links = [
    { id: 'l1', title: 'Alpha', url: 'https://alpha.example', categoryId: 'dev', createdAt: 1, order: 0 },
    { id: 'l2', title: 'Beta', url: 'https://beta.example', categoryId: 'dev', createdAt: 2, order: 1 },
    { id: 'l3', title: 'Gamma', url: 'https://gamma.example', categoryId: 'dev', createdAt: 3, order: 2 },
  ];

  await page.addInitScript(({ settingsKey, dataKey, onboardingKey, settings, data }) => {
    localStorage.setItem(onboardingKey, '1');
    if (!localStorage.getItem(settingsKey)) {
      localStorage.setItem(settingsKey, JSON.stringify(settings));
    }
    if (!localStorage.getItem(dataKey)) {
      localStorage.setItem(dataKey, JSON.stringify(data));
    }
  }, {
    settingsKey: SITE_SETTINGS_KEY,
    dataKey: LOCAL_STORAGE_KEY,
    onboardingKey: ONBOARDING_DONE_KEY,
    settings: { ...seedSettings, navigationLayout: 'stream' },
    data: { categories, links },
  });

  await page.goto('/');
  await page.getByRole('button', { name: '书签整理中心' }).click();
  const dialog = page.getByRole('dialog', { name: '书签整理中心' });
  await expect(dialog).toBeVisible();

  const rowIds = async () =>
    dialog.locator('[data-organizer-row]').evaluateAll((els) => els.map((el) => el.getAttribute('data-organizer-row')));

  expect(await rowIds()).toEqual(['l1', 'l2', 'l3']);

  // Jump l3 to position 1
  await dialog.locator('[data-organizer-row="l3"] button[title="点击输入目标序号"]').click();
  const posInput = dialog.locator('[data-organizer-row="l3"] input[type="number"]');
  await posInput.fill('1');
  await posInput.press('Enter');
  expect(await rowIds()).toEqual(['l3', 'l1', 'l2']);

  // Move l2 to top
  await dialog.locator('[data-organizer-row="l2"] button[title="移到最前"]').click();
  expect(await rowIds()).toEqual(['l2', 'l3', 'l1']);

  // Multi-step undo (2 steps back to original) and redo (1 step forward)
  await dialog.getByRole('button', { name: /撤销/ }).click();
  expect(await rowIds()).toEqual(['l3', 'l1', 'l2']);
  await dialog.getByRole('button', { name: /撤销/ }).click();
  expect(await rowIds()).toEqual(['l1', 'l2', 'l3']);
  await dialog.getByRole('button', { name: /重做/ }).click();
  expect(await rowIds()).toEqual(['l3', 'l1', 'l2']);

  // Add tags in one action to all selected links.
  await dialog.locator('[data-organizer-row="l1"] input[type="checkbox"]').check();
  await dialog.locator('[data-organizer-row="l2"] input[type="checkbox"]').check();
  await dialog.getByRole('textbox', { name: '添加标签（逗号分隔）' }).fill('work, priority');
  await dialog.getByRole('button', { name: '添加标签', exact: true }).click();
  const readStoredTags = () => page.evaluate(key => {
    const saved = JSON.parse(localStorage.getItem(key) || '{}');
    return Object.fromEntries(saved.links.map((link: { id: string; tags?: string[] }) => [link.id, link.tags]));
  }, LOCAL_STORAGE_KEY);
  await expect.poll(readStoredTags).toMatchObject({
    l1: ['work', 'priority'],
    l2: ['work', 'priority']
  });
  expect(await rowIds()).toEqual(['l3', 'l1', 'l2']);

  for (const id of ['l1', 'l2']) {
    await dialog.locator(`[data-organizer-row="${id}"] input[type="checkbox"]`).check();
  }
  await dialog.getByLabel('标签操作').selectOption('rename');
  await dialog.getByLabel('原标签，用逗号分隔').fill('work, priority');
  await dialog.getByLabel('目标标签').fill('important');
  await expect(dialog.getByText('修改 2 条，未变化 0 条，超限跳过 0 条')).toBeVisible();
  await dialog.getByRole('button', { name: '应用', exact: true }).click();
  await expect.poll(readStoredTags).toMatchObject({ l1: ['important'], l2: ['important'] });
  await dialog.getByRole('button', { name: /撤销/ }).click();
  await expect.poll(readStoredTags).toMatchObject({ l1: ['work', 'priority'], l2: ['work', 'priority'] });

  // Move l1 to 'news'
  await dialog.locator('[data-organizer-row="l2"] input[type="checkbox"]').uncheck();
  await dialog.locator('[data-organizer-row="l1"] input[type="checkbox"]').check();
  await dialog.locator('select[aria-label="批量移动目标分类"]').selectOption('news');
  await expect(dialog.getByText(/将移动 1 条至「资讯阅读」/)).toBeVisible();
  await dialog.getByRole('button', { name: '移动到分类' }).click();
  expect(await rowIds()).toEqual(['l3', 'l2']);

  // Verify persistence after reload
  await dialog.getByRole('button', { name: '完成' }).click();
  await page.reload();
  await page.getByRole('button', { name: '书签整理中心' }).click();
  await expect(dialog).toBeVisible();
  expect(await rowIds()).toEqual(['l3', 'l2']);

  // Changing the search clears a selection that would otherwise be hidden.
  await dialog.locator('[data-organizer-row="l3"] input[type="checkbox"]').check();
  const filter = dialog.getByPlaceholder('搜索标题、网址或标签…');
  await filter.fill('Beta');
  await expect(dialog.getByRole('button', { name: '删除', exact: true })).toHaveCount(0);
  await filter.clear();

  const recycleIds = () => page.evaluate(() => {
    const entries = JSON.parse(localStorage.getItem('ynav_recycle_bin') || '[]');
    return entries.map((entry: { link: { id: string } }) => entry.link.id);
  });
  await dialog.locator('[data-organizer-row="l3"] input[type="checkbox"]').check();
  await dialog.getByRole('button', { name: '删除', exact: true }).click();
  await expect.poll(rowIds).toEqual(['l2']);
  await expect.poll(recycleIds).toEqual(['l3']);

  await dialog.getByRole('button', { name: /撤销/ }).click();
  await expect.poll(rowIds).toEqual(['l3', 'l2']);
  await expect.poll(recycleIds).toEqual([]);

  await dialog.getByRole('button', { name: /重做/ }).click();
  await dialog.getByRole('button', { name: '完成' }).click();
  await page.reload();
  await expect.poll(recycleIds).toEqual(['l3']);
});

test('mobile dock, workspace switching, phone columns and full-screen settings', async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, mobileColumns: 1 } as typeof seedSettings);
  await page.goto('/');
  const dock = page.locator('.mobile-dock');
  await expect(dock).toBeVisible();
  await expect(page.locator('main.nav-surface')).toHaveAttribute('data-mobile-columns','1');
  await dock.getByRole('combobox').selectOption('frontend');
  await expect(page.locator('#ynav-main-scroll').getByText('Reading List')).toHaveCount(0);
  await dock.getByRole('button',{name:'快速添加书签'}).click();
  const editor = page.getByRole('dialog',{name:'添加新链接'});
  await expect(editor).toBeVisible();
  await editor.getByRole('button',{name:'取消',exact:true}).click();
  await page.getByRole('button',{name:'更多操作'}).click();
  await page.getByRole('button',{name:'系统设置'}).last().click();
  const dialog=page.getByRole('dialog',{name:'设置'});
  await dialog.getByRole('button',{name:'外观',exact:true}).click();
  await dialog.getByRole('combobox',{name:'手机每行卡片数'}).selectOption('3');
  await expect(page.locator('main.nav-surface')).toHaveAttribute('data-mobile-columns','3');
  await expect(dialog).toHaveCSS('width','390px');
  await dialog.getByRole('button',{name:'取消',exact:true}).click();
  await expect(page.locator('main.nav-surface')).toHaveAttribute('data-mobile-columns','1');
});

test('extension prefill clears address bar and remembers only confirmed public category', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page);
  const capture = '/#nav_capture=1&add_url=https%3A%2F%2Fexample.org%2Farticle&add_title=NewArticle';
  await page.goto(capture);
  const dialog = page.getByRole('dialog', { name:'添加新链接' });
  await expect(dialog.getByPlaceholder('网站标题')).toHaveValue('NewArticle');
  expect(new URL(page.url()).hash).toBe('');
  await dialog.locator('select').filter({has:page.locator('option[value="reading"]')}).selectOption('reading');
  await dialog.getByRole('button',{name:'保存链接'}).click();
  await expect.poll(() => page.evaluate(()=>localStorage.getItem('ynav_last_capture_category'))).toBe('reading');
  await page.goto('about:blank');
  await page.goto(capture);
  await expect(dialog.locator('select').filter({has:page.locator('option[value="reading"]')})).toHaveValue('reading');
});

test('click outside a dialog only closes it after explicit opt-in', async ({page}) => {
  await mockApi(page);
  await seedLocalState(page);
  await page.goto('/');
  const open = () => page.getByRole('button',{name:'系统设置'}).first().click();
  const dialog = page.getByRole('dialog',{name:'设置'});
  await open();
  await expect(dialog).toBeVisible();
  await page.mouse.click(3,3);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button',{name:'点击弹窗外部关闭'}).click();
  await dialog.getByRole('button',{name:'保存设置'}).click();
  await open();
  await expect(dialog).toBeVisible();
  await page.mouse.click(3,3);
  await expect(dialog).toHaveCount(0);
});

test('mobile long press opens copy menu and horizontal swipe switches workspace', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page);
  await page.setViewportSize({ width:390, height:844 });
  await page.goto('/');
  const link = page.locator('#ynav-main-scroll a[data-visit-id="react-docs"]');
  await expect(link).toBeVisible();
  const touch = (type: string, x: number) => link.evaluate((a, args) => {
    const point = new Touch({ identifier:1, target:a, clientX:args.x, clientY:360 });
    a.dispatchEvent(new TouchEvent(args.type, { bubbles:true, cancelable:true,
      changedTouches:[point], touches:args.type === 'touchend' ? [] : [point] }));
  }, { type, x });
  await touch('touchstart',240);
  await expect(page.getByRole('button',{name:'复制链接', exact:true})).toBeVisible();
  await touch('touchend',240);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'复制链接',exact:true})).toHaveCount(0);
  await touch('touchstart',260);
  await touch('touchmove',130);
  await touch('touchend',110);
  await expect(page.getByRole('combobox',{name:'手机工作区'})).toHaveValue('frontend');
  await expect(page.locator('#ynav-main-scroll').getByText('Reading List')).toHaveCount(0);
});

test('smart navigation saves rules, moves keyboard selection and clears history', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'en' });
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Smart navigation' });
  await open.click();
  const panel = page.getByRole('dialog', { name: 'Smart navigation' });
  const input = panel.getByRole('searchbox');
  await input.fill('@Development');
  await expect(panel.getByRole('link')).toHaveCount(2);
  await input.press('ArrowDown');
  await expect(panel.locator('a[aria-current=true]')).toContainText('Vite Guide');
  await panel.getByRole('button', { name: 'Save smart folder' }).click();
  await input.press('Escape');
  await expect(panel).toBeHidden();
  await open.click();
  await panel.getByRole('button', { name: '@Development', exact: true }).click();
  await expect(input).toHaveValue('@Development');
  await input.fill('domain:react.dev');
  await expect(panel.getByRole('link')).toHaveCount(1);
  await page.context().route('https://react.dev/**', route => route.fulfill({ body: 'test' }));
  const popup = page.waitForEvent('popup');
  await input.press('Enter');
  await (await popup).close();
  await input.fill('');
  await expect(panel.getByText('History', { exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Clear', exact: true }).click();
  await panel.getByRole('button', { name: 'Most visited' }).click();
  await expect(panel.getByRole('link')).toHaveCount(1);
  await expect(panel.getByRole('link')).toContainText('React Docs');
  await expect(panel.getByText('×1')).toBeVisible();
});

test('smart folders stay inside the active workspace on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await mockApi(page);
  await seedLocalState(page);
  await page.goto('/');
  const workspace = page.locator('.mobile-dock').getByRole('combobox');
  await workspace.selectOption('frontend');
  const open = async () => {
    await page.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('button', { name: '智能导航' }).click();
  };
  await open();
  const panel = page.getByRole('dialog', { name: '智能导航' });
  await expect(panel.getByRole('link')).toHaveCount(2);
  await expect(panel.getByText('Reading List')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: '待整理' })).toHaveCount(0);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await panel.getByRole('searchbox').fill('domain:vite.dev');
  await panel.getByRole('button', { name: '保存为智能收藏夹' }).click();
  await expect(panel.getByRole('button', { name: 'domain:vite.dev', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: '关闭', exact: true }).click();
  await workspace.selectOption('all');
  await open();
  await expect(panel.getByRole('link')).toHaveCount(3);
  await expect(panel.getByRole('button', { name: 'domain:vite.dev', exact: true })).toHaveCount(0);
});

test('service dashboard checks only the chosen default URL and remembers local expiry dates', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, { ...seedSettings, language: 'en' });
  const checks: unknown[] = [];
  await page.route('**/api/v1/health-check', route => {
    checks.push(route.request().postDataJSON());
    return route.fulfill({ json: { ok: true, results: [
      { id: 'react-docs', state: 'ok', httpStatus: 200, latencyMs: 42 }
    ] } });
  });
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Self-hosted services' });
  const panel = page.getByRole('dialog', { name: 'Self-hosted services' });
  await open.click();
  await panel.getByRole('combobox').selectOption('react-docs');
  await panel.getByRole('button', { name: 'Add', exact: true }).click();
  await panel.getByLabel('Expiry date').fill('2020-01-01');
  await expect(panel.getByText(/Expired .* days ago/)).toBeVisible();
  expect(checks).toEqual([]);
  await panel.getByRole('button', { name: 'Check default URL' }).click();
  await expect(panel.getByText(/200 .*42 ms/)).toBeVisible();
  expect(checks).toEqual([{items:[{id:'react-docs',url:'https://react.dev'}]}]);
  await page.reload();
  await expect(open).toContainText('1');
  await open.click();
  await panel.getByRole('button', { name: 'Due or overdue 1' }).click();
  await expect(panel.getByLabel('Expiry date')).toHaveValue('2020-01-01');
  await panel.getByRole('button', { name: 'Remove from services' }).click();
  await expect(panel.getByRole('link')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.locator('#ynav-main-scroll a[data-visit-id="react-docs"]').first()).toBeVisible();
});

test('mobile service dashboard keeps LAN bookmarks manual and scoped to workspace', async ({ page }) => {
  await page.setViewportSize({width:320,height:640});
  await mockApi(page);
  const links = seedData.links.map(l => ({ ...l, url: 'http://nas.lan:5000/' + l.id }));
  await seedLocalState(page, seedSettings, { ...seedData, links });
  await page.goto('/');
  await page.locator('.mobile-dock').getByRole('combobox').selectOption('frontend');
  await page.getByRole('button', { name: '更多操作' }).click();
  await page.getByRole('button', { name: '自建服务' }).click();
  const panel = page.getByRole('dialog', { name: '自建服务' });
  await expect(panel.getByRole('link')).toHaveCount(2);
  await expect(panel.getByRole('button', {name:'巡检默认地址'})).toHaveCount(0);
  await expect(panel.getByText('Reading List')).toHaveCount(0);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('large library worker keeps the latest search and detects duplicates in the organizer', async ({page}) => {
  await mockApi(page);
  const links = Array.from({ length: 1200 }, (_, order) => ({
    ...seedData.links[0], order, id: 'sample-' + order, title: 'Item' + order,
    url: 'https://collection.example/' + (order === 1199 ? 0 : order)
  }));
  await seedLocalState(page, seedSettings, { ...seedData, links });
  const workers: string[] = [];
  page.on('worker', w => workers.push(w.url()));
  await page.goto('/');
  const search = page.getByLabel('搜索站内链接或全网内容');
  await search.fill('Item1198');
  await search.fill('Item1197');
  await expect(page.locator('#ynav-main-scroll a[data-visit-id="sample-1197"]')).toBeVisible();
  await expect(page.locator('#ynav-main-scroll a[data-visit-id="sample-1198"]')).toHaveCount(0);
  await search.fill('');
  await page.getByRole('button', { name: '书签整理中心' }).click();
  const modal = page.getByRole('dialog', { name: '书签整理中心' });
  await expect(modal.getByRole('button', { name: /逐组检查重复/ })).toBeVisible();
  expect(workers.filter(url => url.includes('bookmarks.worker')).length).toBeGreaterThanOrEqual(2);
});

test('large JSON imports use a background worker and stop at preview', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page);
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll').getByText('React Docs')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('dialog', { name: '命令面板' }).getByText('导入书签或 JSON', {exact:true}).click();
  const modal = page.getByRole('dialog', {name:'导入书签'});
  const worker = page.waitForEvent('worker', w => w.url().includes('bookmarks.worker'));
  const json = JSON.stringify({categories:seedData.categories,links:[{...seedData.links[0],id:'new',url:'https://fresh.example/'}]});
  await modal.locator('input[type=file][accept*="json"]').setInputFiles({
    name:'backup.json', mimeType:'application/json', buffer:Buffer.from(json.padEnd(270000))
  });
  await worker;
  await expect(modal.getByText('新增链接', {exact:true})).toBeVisible();
  await expect(page.locator('#ynav-main-scroll a[href^="https://fresh.example"]')).toHaveCount(0);
});

test('batch AI excludes unlocked hidden bookmarks and hidden descendants', async ({page}) => {
  await mockApi(page);
  const data = {
    categories: [...seedData.categories, {id:'hidden',name:'Hidden',icon:'Lock',hidden:true},
      {id:'child',parentId:'hidden',name:'Child',icon:'Folder'}],
    links: [...seedData.links, {...seedData.links[0],id:'secret',title:'Sensitive entry',hidden:true,url:'https://secret.example'},
      {...seedData.links[1],id:'nested',categoryId:'child',title:'Nested entry',url:'https://nested.example'}]
  };
  await seedLocalState(page, seedSettings, data);
  await page.addInitScript(key => localStorage.setItem(key,'fixture-only'), SYNC_PASSWORD_KEY);
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll').getByText('Sensitive entry')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('dialog',{name:'命令面板'}).getByText('AI 批量整理链接',{exact:true}).click();
  const modal = page.getByRole('dialog',{name:'AI 批量整理链接'});
  await modal.getByLabel('整理范围').selectOption('all');
  await expect(modal.getByText(/共匹配 3 条/)).toBeVisible();
});

test('smart and service dialogs fit short and narrow screens', async ({ page }) => {
  await mockApi(page);
  await seedLocalState(page, {...seedSettings,language:'en'});
  await page.goto('/');
  for (const [width,height] of [[320,640],[844,390]]) {
    await page.setViewportSize({width,height});
    for (const name of ['Smart navigation','Self-hosted services']) {
      const more = page.getByRole('button',{name:'More options'});
      await expect(page.locator('.nav-tools').first()).toBeVisible();
      if (await more.isVisible()) await more.click();
      await page.getByRole('button',{name}).click();
      const panel = page.getByRole('dialog',{name});
      await expect(panel).toBeVisible();
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight)).toBeTruthy();
      await panel.getByRole('button',{name:'Close',exact:true}).click();
    }
  }
});

test('public demo data renders desktop and mobile navigation', async ({page}) => {
  await mockApi(page);
  await page.setViewportSize({width:1280,height:800});
  const categories = ['Engineering','Music library','Home lab'].map((name,i)=>({id:'group'+i,name,icon:['Code','Music','Server'][i]}));
  const titles = ['React','Vite','TypeScript','Tailwind CSS','MDN Web Docs','GitHub','Cloudflare','Figma',
    'Concert archive','Listening notes','Jazz collection','Symphony guide','Score library','Radio','Recordings','Album covers',
    'Media server','Storage','Dashboard','Router','Backups','Network monitor','Photos','Documentation'];
  const links = titles.map((title,order)=>({...seedData.links[0],title,id:'link'+order,categoryId:'group'+Math.floor(order/8),order,
    url:'https://'+title.toLowerCase().replaceAll(' ','-')+'.example/',description:'',tags:[],pinned:order<4}));
  await seedLocalState(page,{...seedSettings,navTitle:'Dataoer',language:'en',showClock:false,showGreeting:false,showHitokoto:false,
    workspaces:[],widgets:{}} as typeof seedSettings,{categories,links});
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll a[data-visit-id="link6"]').first()).toBeVisible();
  async function capture(name:string) {
    if (process.env.NAV_CAPTURE_PREVIEWS === '1') {
      await page.screenshot({ path:'test-results/preview-'+name+'.jpg', quality:84, animations:'disabled' });
    }
  }
  await capture('home');
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'More options'}).click();
  await page.getByRole('button',{name:'Smart navigation'}).click();
  await expect(page.getByRole('dialog').getByText('TypeScript',{exact:true})).toBeVisible();
  await capture('mobile');
});

for (const showClockSeconds of [true, false]) {
  test('clock highlights only the digit 1 ' + (showClockSeconds ? 'with seconds' : 'without seconds'), async ({ page }) => {
    await mockApi(page);
    await seedLocalState(page, { ...seedSettings, dashboardHeaderVersion: 1, showClock: true, showClockSeconds });
    await page.clock.setFixedTime(new Date(2026, 0, 11, 11, 1, 21));
    await page.goto('/');
    const clock = page.locator('.nav-greeting time');
    const digits = clock.locator('.clock-digit');
    await expect(clock).toHaveAttribute('datetime', showClockSeconds ? '11:01:21' : '11:01');
    await expect(digits).toHaveCount(showClockSeconds ? 6 : 4);
    for (const dark of [false, true]) {
      await page.evaluate(value => document.documentElement.classList.toggle('dark', value), dark);
      const normal = await clock.evaluate(el => getComputedStyle(el).color);
      const red = 'rgb(245, 1, 12)';
      expect(normal).not.toBe(red);
      const expected = [red, red, normal, red, normal, red].slice(0, showClockSeconds ? 6 : 4);
      await expect.poll(() => digits.evaluateAll(nodes => nodes.map(el => getComputedStyle(el).color))).toEqual(expected);
    }
    if (showClockSeconds) {
      await page.clock.setFixedTime(new Date(2026, 0, 11, 12, 10, 10));
      await expect(clock).toHaveAttribute('datetime', '12:10:10');
      await expect(digits.nth(1)).not.toHaveCSS('color', 'rgb(245, 1, 12)');
      await expect(digits.nth(4)).toHaveCSS('color', 'rgb(245, 1, 12)');
    }
  });
}
