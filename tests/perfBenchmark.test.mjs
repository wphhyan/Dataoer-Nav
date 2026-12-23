import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    reorderLinksPreservingHidden,
    moveCategoryLinkToEdge,
    moveCategoryLinkToPosition,
    sortCategoryLinksByPreset,
    captureCategoryOrderSnapshot,
    restoreCategoryOrderSnapshot,
} = await loadTsModule('src/utils/sorting.ts');

function buildLargeDataset(count) {
    const links = new Array(count);
    for (let i = 0; i < count; i++) {
        links[i] = {
            id: `link-${i}`,
            title: `Bookmark ${String(count - i).padStart(5, '0')}`,
            url: `https://site-${i % 200}.example.com/path/${i}`,
            categoryId: i % 5 === 0 ? 'dev' : 'common',
            tags: i % 2 === 0 ? ['alpha'] : ['beta'],
            createdAt: 1700000000000 + i,
            order: i,
        };
    }
    return links;
}

test('sorting and snapshot operations stay fast on 5,000 links', () => {
    const links = buildLargeDataset(5000);
    const devLinks = links.filter((l) => l.categoryId === 'dev');
    const visibleSubset = devLinks.filter((l) => l.tags.includes('alpha')).map((l) => l.id);

    const t0 = performance.now();
    const snap = captureCategoryOrderSnapshot(links, 'dev');
    const reordered = reorderLinksPreservingHidden(links, 'dev', visibleSubset[0], visibleSubset[visibleSubset.length - 1], visibleSubset);
    const movedEdge = moveCategoryLinkToEdge(reordered, 'dev', visibleSubset[1], 'top', visibleSubset);
    const movedPos = moveCategoryLinkToPosition(movedEdge, 'dev', visibleSubset[2], 10, visibleSubset);
    const autoSorted = sortCategoryLinksByPreset(movedPos, 'dev', 'url', [], visibleSubset);
    const restored = restoreCategoryOrderSnapshot(autoSorted, snap);
    const elapsedMs = performance.now() - t0;

    assert.equal(restored.length, 5000);
    assert.ok(elapsedMs < 1500, `Expected 5,000-link sorting pipeline < 1500ms, got ${elapsedMs.toFixed(1)}ms`);
});

test('sorting stays linear and completes within budget on 20,000 links', () => {
    const links = buildLargeDataset(20000);
    const t0 = performance.now();
    const moved = moveCategoryLinkToPosition(links, 'common', 'link-19999', 1);
    const elapsedMs = performance.now() - t0;

    assert.equal(moved.length, 20000);
    assert.ok(elapsedMs < 1500, `Expected 20,000-link position move < 1500ms, got ${elapsedMs.toFixed(1)}ms`);
});
