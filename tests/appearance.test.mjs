import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { layouts, layoutIds, currentLayout, palettes, paletteFor } = await loadTsModule('src/utils/appearance.ts');
const { normalizeSiteSettings } = await loadTsModule('src/hooks/useConfig.ts');

test('layout presets survive normalization and preserve unrelated preferences', () => {
  const previous = normalizeSiteSettings({
    showTags: true, navigationLayout: 'single', contentMaxWidth: 1200,
    backgroundImage: 'https://example.org/wall.jpg', backgroundImageEnabled: true, accentColor: '1 2 3'
  });
  assert.equal(layoutIds.length, 3);
  for (const id of layoutIds) {
    const next = normalizeSiteSettings({ ...previous, ...layouts[id] });
    assert.equal(currentLayout(next), id);
    for (const key of ['showTags', 'navigationLayout', 'contentMaxWidth', 'backgroundImage', 'backgroundImageEnabled', 'accentColor']) {
      assert.equal(next[key], previous[key]);
    }
  }
  assert.equal(currentLayout({ ...layouts.classic, showGreeting: false }), undefined);
  assert.equal(currentLayout({ ...layouts.minimal, showClockSeconds: true }), 'minimal');
});

test('muted palettes round-trip and contrast with white button labels', () => {
  assert.equal(palettes.length, 5);
  assert.equal(paletteFor('99 102 241'), undefined);
  assert.equal(paletteFor('42 42 42'), undefined);
  for (const { id, rgb } of palettes) {
    assert.equal(paletteFor(normalizeSiteSettings({ accentColor: rgb }).accentColor), id);
    const [r, g, b] = rgb.split(' ').map(v => Number(v) / 255)
      .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    assert.ok(1.05 / (luminance + 0.05) >= 4.5, id);
  }
});
