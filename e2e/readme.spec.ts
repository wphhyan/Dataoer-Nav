import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

test('both READMEs reference working screenshots', async ({ page }) => {
  const paths = ['README.md', 'README_EN.md'].map(file => {
    const md = readFileSync(file, 'utf8');
    return [...new Set(Array.from(md.matchAll(/(?:!\[[^\]]*\]\(|<img\s+src=")(docs\/screenshots\/[^")]+)/g), m => m[1]))].sort();
  });
  expect(paths[0].length).toBeGreaterThan(0);
  expect(paths[1]).toEqual(paths[0]);
  const files = readdirSync('docs/screenshots').filter(f => /\.(png|jpe?g)$/i.test(f)).map(f => 'docs/screenshots/' + f);
  expect(files).toEqual(expect.arrayContaining(paths[0]));
  for (const file of files) {
    const response = await page.goto('/' + file);
    expect(response?.headers()['content-type'], file).toMatch(/^image\//);
    await page.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  }
});

// One-off public-page check for this draft PR. Remove after diagnosis.
test('inspect public GitHub previews', async ({ page, request }) => {
  test.setTimeout(140_000);
  const repo = 'https://github.com/wphhyan/Dataoer-Nav';
  const offline: string[] = [];
  page.on('requestfailed', r => {
    if (r.resourceType() === 'image') offline.push([new URL(r.url()).hostname, r.failure()?.errorText].join(' '));
  });
  for (const path of ['', '/blob/main/README_EN.md', '/tree/docs/readme-previews', '/blob/docs/readme-previews/README_EN.md']) {
    try {
      const response = await page.goto(repo + path, { waitUntil: 'domcontentloaded', timeout: 15000 });
      const images = page.locator('article img[src*="screenshots"],article img[data-canonical-src*="shields.io"],article img[src*="shields.io"]');
      await images.first().waitFor({state: 'attached', timeout: 6000}).catch(() => {});
      const hidden = await page.locator('article details:not([open]) img[src*="screenshots"]').count();
      for (const summary of await page.locator('article details:not([open]):has(img[src*="screenshots"]) summary').all()) {
        await summary.click({ timeout: 3000 });
      }
      const results = await images.evaluateAll(async nodes => Promise.all(nodes.map(async el => {
        const img = el as HTMLImageElement;
        img.loading = 'eager';
        await Promise.race([img.decode().catch(() => {}), new Promise(r => setTimeout(r, 9000))]);
        return { alt: img.alt, size: [img.naturalWidth, img.naturalHeight], host: new URL(img.src).hostname,
          src: img.src.includes('screenshots/') ? img.src : null, href: img.closest('a')?.getAttribute('href') };
      })));
      const badges = results.filter(r => !r.src);
      console.log('README-DIAG', JSON.stringify({ path: path || '/', status: response?.status(), hidden, badges: badges.length,
        failedBadges: badges.filter(r => !r.size[0]).map(r => r.alt), previews: results.filter(r => r.src), offline: offline.splice(0,5) }));
    } catch (err) {
      console.log('README-DIAG', path, String(err).split('\n')[0]);
    }
  }
  for (const file of ['v100-home.jpg', 'v100-mobile.jpg']) {
    const path = 'main/docs/screenshots/' + file;
    for (const url of [repo+'/blob/'+path, repo+'/raw/'+path, 'https://raw.githubusercontent.com/wphhyan/Dataoer-Nav/'+path]) {
      try {
        const res = await request.get(url, {timeout: 6000});
        console.log('README-DIAG', url, res.status(), res.headers()['content-type'], (await res.body()).length);
      } catch (err) {
        console.log('README-DIAG', url, String(err).split('\n')[0]);
      }
    }
  }
});
