import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

function previewUrls(file: string) {
  const md = readFileSync(file, 'utf8');
  return ['desktop', 'mobile'].map(device => {
    const key = device + '-preview';
    const url = md.split('\n').find(line => line.startsWith('[' + key + ']: '))?.split(' ')[1];
    expect(url, file + ' ' + key).toBeTruthy();
    expect(md).toContain('][' + key + ']');
    const path = new URL(url!).pathname.split('/docs/screenshots/')[1];
    expect(md).toContain('](docs/screenshots/' + path + ')');
    return url!;
  });
}

test('both READMEs reference matching, decodable desktop and mobile screenshots', async ({ page }) => {
  const urls = previewUrls('README.md');
  expect(previewUrls('README_EN.md')).toEqual(urls);
  expect(urls[0]).not.toBe(urls[1]);
  const files = readdirSync('docs/screenshots').filter(f => /\.(png|jpe?g)$/i.test(f));
  for (const url of urls) expect(files).toContain(new URL(url).pathname.split('/').pop());
  for (const file of files) {
    const response = await page.goto('/docs/screenshots/' + file);
    expect(response?.headers()['content-type'], file).toMatch(/^image\//);
    await page.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  }
});

// One-off public page check for this draft PR. Remove after diagnosis.
test('inspect GitHub previews with the raw image host unavailable', async ({ page, request }) => {
  test.setTimeout(110_000);
  const repo = 'https://github.com/wphhyan/Dataoer-Nav';
  const urls = previewUrls('README.md');
  for (const url of urls) {
    try {
      const res = await request.get(url, {timeout: 15000});
      const data = await res.body();
      const filename = new URL(url).pathname.split('/').pop();
      console.log('README-DIAG', filename, res.status(), res.headers()['content-type'], data.length,
        'same-bytes', data.equals(readFileSync('docs/screenshots/' + filename)));
    } catch (err) {
      console.log('README-DIAG', url, String(err).split('\n')[0]);
    }
  }
  await page.route('https://raw.githubusercontent.com/**', route => route.abort());
  await page.route(repo + '/raw/**', route => route.abort());
  for (const path of ['/tree/docs/readme-previews', '/blob/docs/readme-previews/README_EN.md']) {
    try {
      const response = await page.goto(repo + path, {waitUntil: 'domcontentloaded', timeout: 15000});
      const previews = page.locator('article img[data-canonical-src*="screenshots/"],article img[src*="screenshots/"]');
      await previews.first().waitFor({state: 'attached', timeout: 6000}).catch(() => {});
      const links = await page.locator('article a[href*="screenshots/"]').evaluateAll(m => m.map(a => a.getAttribute('href')));
      for (const width of [1366,390]) {
        await page.setViewportSize({width, height: 850});
        const results = await previews.evaluateAll(async nodes => Promise.all(nodes.map(async el => {
          const img = el as HTMLImageElement;
          img.scrollIntoView();
          await Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 9500))]);
          const table = img.closest('table');
          return {alt:img.alt, original: [img.naturalWidth, img.naturalHeight], rendered: [img.width,img.height],
            host:new URL(img.src).hostname, href:img.closest('a')?.getAttribute('href'),
            overflow:table ? table.scrollWidth - table.clientWidth : null};
        })));
        console.log('README-DIAG', JSON.stringify({path, status:response?.status(), width, results, links:width===1366?links:undefined}));
      }
    } catch (err) {
      console.log('README-DIAG', path, String(err).split('\n')[0]);
    }
  }
});
