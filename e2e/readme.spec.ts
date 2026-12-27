import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';

function readPreviews(file: string, screenshots: string[]) {
  const md = readFileSync(file, 'utf8');
  const images = Array.from(md.matchAll(/!\[[^\]]+\]\[(desktop|mobile)-preview\]/g), match => match[1]);
  expect(images.sort(), file).toEqual(['desktop', 'mobile']);
  const previews = new Map<string, string>();
  for (const [, device, url, path] of md.matchAll(/^\[(desktop|mobile)-preview\]: (https:\/\/\S+\/(docs\/screenshots\/[\w.-]+))$/gm)) {
    expect(md, file).toContain('](' + path + ')');
    expect(screenshots, file).toContain(path);
    previews.set(device, url);
  }
  expect([...previews.keys()].sort(), file).toEqual(images);
  expect(previews.get('desktop')).not.toBe(previews.get('mobile'));
  return previews;
}

test('README previews match in both languages and screenshot files decode', async ({ page }) => {
  const screenshots = readdirSync('docs/screenshots')
    .filter(file => /\.(png|jpe?g)$/i.test(file))
    .map(file => 'docs/screenshots/' + file);
  expect(readPreviews('README_EN.md', screenshots)).toEqual(readPreviews('README.md', screenshots));

  // Use the checked-out files to keep the normal test suite independent of the CDN.
  for (const path of screenshots) {
    const response = await page.goto('/' + path);
    expect(response?.headers()['content-type'], path).toMatch(/^image\//);
    await page.locator('img').evaluate((img: HTMLImageElement) => img.decode());
  }
});
