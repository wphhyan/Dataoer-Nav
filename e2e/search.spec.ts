import { expect, Page, test } from '@playwright/test';
import { LOCAL_STORAGE_KEY, ONBOARDING_DONE_KEY, SITE_SETTINGS_KEY, SYNC_META_KEY, PRIVATE_VAULT_KEY, PRIVACY_GROUP_ENABLED_KEY, PRIVATE_CATEGORY_ID, SYNC_PASSWORD_KEY } from '../src/utils/constants';
import { encryptPrivateVault } from '../src/utils/privateVault';

const settings = { siteMode: 'personal', language: 'zh', navigationLayout: 'stream', cardStyle: 'detailed', showHitokoto: false, showTags: true };
const categories = [{ id: 'dev', name: '开发工具', icon: 'Folder' }];
const link = (id: string, title: string, extra = {}) => ({ id, title, categoryId: 'dev', url: `https://search.example/${id}`, createdAt: 1, ...extra });
const links = [
  link('react', 'React Docs', { tags: ['前端'], description: 'Framework reference and examples' }),
  link('react-loose', 'React Reference Docs', { tags: ['前端'] }),
  link('vue', 'Vue UI Kit', { tags: ['设计'], description: 'Component collection' }),
  link('wechat', '微信工具', { tags: ['社交'], note: '企业内部服务', routes: [{ name: '办公室线路', url: 'https://office.example/wechat' }] }),
  link('url-only', '资源入口', { url: 'https://special.example/dashboard' }),
];

async function seedSearch(page: Page, privateLinks = false) {
  const meta = { version: 1, deviceId: 'search-device', updatedAt: 1 };
  const cipher = privateLinks ? await encryptPrivateVault('search-test-password', {
    links: [link('private', '私密微信资料', { categoryId: PRIVATE_CATEGORY_ID, tags: ['保密'], note: '企业档案' })],
  }) : null;
  const data = { links, categories };
  await page.addInitScript(({ data, settings, meta, cipher, keys }) => {
    localStorage.setItem(keys.data, JSON.stringify(data));
    localStorage.setItem(keys.config, JSON.stringify(settings));
    localStorage.setItem(keys.meta, JSON.stringify(meta));
    localStorage.setItem(keys.onboarding, '1');
    if (cipher) {
      localStorage.setItem(keys.vault, cipher);
      localStorage.setItem(keys.privacy, '1');
      localStorage.setItem(keys.password, 'search-test-password');
    }
  }, { data, settings, meta, cipher, keys: { data: LOCAL_STORAGE_KEY, config: SITE_SETTINGS_KEY, meta: SYNC_META_KEY, onboarding: ONBOARDING_DONE_KEY, vault: PRIVATE_VAULT_KEY, privacy: PRIVACY_GROUP_ENABLED_KEY, password: SYNC_PASSWORD_KEY } });
  await page.route('https://**', route => route.abort());
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith('/sync')) return route.fulfill({ status: 404 });
    if (url.searchParams.get('action') === 'whoami') return route.fulfill({ json: { success: true, canWrite: true, canView: true, passwordRequired: false } });
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON();
      return route.fulfill({ json: { success: true, data: { ...payload.data, meta: { ...payload.data.meta, version: 2 } } } });
    }
    return route.fulfill({ json: { success: true, data: { ...data, siteSettings: settings, meta, ...(cipher ? { privateVault: cipher } : {}) } } });
  });
  await page.goto('/');
  await expect(page.locator('#ynav-main-scroll').getByText('React Docs', { exact: true })).toBeVisible();
}

test('search supports AND, quoted phrases and OR groups with matched text highlighted', async ({ page }) => {
  await seedSearch(page);
  const input = page.getByLabel('搜索站内链接或全网内容');
  const cards = page.locator('#ynav-main-scroll a[href^="https://search.example/"]');
  const react = cards.filter({ has: page.locator('h3', { hasText: 'React Docs' }) });
  await input.fill('React，前端');
  await expect(cards).toHaveCount(2);
  await expect(react.locator('h3 mark')).toHaveText('React');
  await expect(react.locator('mark', { hasText: '前端' })).toBeVisible();

  await input.fill('"React Docs" 前端 | Vue “UI Kit”');
  await expect(cards).toHaveCount(2);
  await expect(react.locator('h3 mark')).toHaveText('React Docs');
  await expect(cards.filter({ has: page.locator('h3', { hasText: 'Vue UI Kit' }) }).locator('h3 mark')).toHaveText(['Vue', 'UI Kit']);
  await expect(page.locator('#ynav-main-scroll').getByText('React Reference Docs')).toHaveCount(0);

  await input.fill('framework');
  await expect(cards).toHaveCount(1);
  await expect(react.locator('p mark')).toHaveText('Framework');

  await input.fill('special.example');
  const urlMatch = page.locator('#ynav-main-scroll a[href="https://special.example/dashboard"]');
  await expect(urlMatch.locator('mark')).toHaveText('special.example');
  await expect(urlMatch.getByText('网址 ·')).toBeVisible();

  await input.fill('wx、社交');
  const wechat = cards.filter({ has: page.locator('h3', { hasText: '微信工具' }) });
  await expect(wechat.locator('h3 mark')).toHaveText('微信');
  await expect(wechat.locator('mark', { hasText: '社交' })).toBeVisible();
  await input.fill('wx 企业内部');
  await expect(wechat.locator('mark', { hasText: '企业内部' })).toBeVisible();
  await expect(wechat.getByText('备注 ·')).toBeVisible();

  await page.getByRole('button', { name: '小图标宫格' }).click();
  await input.fill('wx 社交');
  await expect(wechat.locator('h3 mark')).toHaveText('微信');
  await expect(wechat.locator('mark', { hasText: '社交' })).toBeVisible();
  await input.fill('');
  await expect(page.locator('#ynav-main-scroll mark')).toHaveCount(0);
});

test('private vault searches use the same combination matching only after unlocking', async ({ page }) => {
  await seedSearch(page, true);
  const input = page.getByLabel('搜索站内链接或全网内容');
  await input.fill('私密');
  await expect(page.locator('a[href="https://search.example/private"]')).toHaveCount(0);
  await page.locator('aside').getByRole('button', { name: /隐私分组/ }).click();
  await page.getByPlaceholder('请输入密码').fill('search-test-password');
  await page.getByRole('button', { name: '解锁', exact: true }).click();
  await input.fill('wx、保密');
  const privateCard = page.locator('a[href="https://search.example/private"]');
  await expect(privateCard.locator('h3 mark')).toHaveText('微信');
  await expect(privateCard.locator('mark', { hasText: '保密' })).toBeVisible();
  await page.locator('aside').getByRole('button', { name: /开发工具/ }).click();
  await input.fill('私密');
  await expect(privateCard).toHaveCount(0);
});
