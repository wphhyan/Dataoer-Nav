import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    reorderLinksPreservingHidden,
    reorderPinnedLinksList,
    moveCategoryLinkToEdge,
    moveCategoryLinkToPosition,
    movePinnedLinkItemToEdge,
    sortCategoryLinksByPreset,
    captureCategoryOrderSnapshot,
    restoreCategoryOrderSnapshot,
    capturePinnedOrderSnapshot,
    restorePinnedOrderSnapshot,
    reorderCategoriesWithinSiblings,
    moveCategoryToEdgeWithinSiblings,
} = await loadTsModule('src/utils/sorting.ts');

test('reorderLinksPreservingHidden reorders full category cleanly', () => {
    const links = [
        { id: 'a', title: 'Alpha', url: 'https://a.example', categoryId: 'dev', createdAt: 1, order: 0 },
        { id: 'b', title: 'Beta', url: 'https://b.example', categoryId: 'dev', createdAt: 2, order: 1 },
        { id: 'c', title: 'Gamma', url: 'https://c.example', categoryId: 'dev', createdAt: 3, order: 2 },
        { id: 'other', title: 'Other', url: 'https://o.example', categoryId: 'news', createdAt: 4, order: 0 },
    ];

    const next = reorderLinksPreservingHidden(links, 'dev', 'a', 'c');
    const devOrder = next.filter((l) => l.categoryId === 'dev').map((l) => `${l.id}:${l.order}`);
    assert.deepEqual(devOrder, ['b:0', 'c:1', 'a:2']);
    assert.equal(next.find((l) => l.id === 'other')?.order, 0);
});

test('reorderLinksPreservingHidden keeps hidden links in place when filtering by tags', () => {
    const links = [
        { id: 't1', title: 'T1-a', url: 'https://t1.example', categoryId: 'common', tags: ['a'], createdAt: 1, order: 0 },
        { id: 't2', title: 'T2-b', url: 'https://t2.example', categoryId: 'common', tags: ['b'], createdAt: 2, order: 1 },
        { id: 't3', title: 'T3-a', url: 'https://t3.example', categoryId: 'common', tags: ['a'], createdAt: 3, order: 2 },
        { id: 't4', title: 'T4-b', url: 'https://t4.example', categoryId: 'common', tags: ['b'], createdAt: 4, order: 3 },
    ];

    const next = reorderLinksPreservingHidden(links, 'common', 't1', 't3', ['t1', 't3']);
    assert.deepEqual(
        next.map((l) => `${l.id}:${l.order}`),
        ['t3:0', 't2:1', 't1:2', 't4:3']
    );
});

test('moveCategoryLinkToEdge moves target to top or bottom within scope', () => {
    const links = [
        { id: 'a', title: 'A', url: 'https://a.example', categoryId: 'dev', createdAt: 1, order: 0 },
        { id: 'b', title: 'B', url: 'https://b.example', categoryId: 'dev', createdAt: 2, order: 1 },
        { id: 'c', title: 'C', url: 'https://c.example', categoryId: 'dev', createdAt: 3, order: 2 },
    ];

    const topMoved = moveCategoryLinkToEdge(links, 'dev', 'c', 'top');
    assert.deepEqual(topMoved.map((l) => l.id), ['c', 'a', 'b']);

    const bottomMoved = moveCategoryLinkToEdge(topMoved, 'dev', 'c', 'bottom');
    assert.deepEqual(bottomMoved.map((l) => l.id), ['a', 'b', 'c']);
});

test('reorderPinnedLinksList and movePinnedLinkItemToEdge normalize pinnedOrder', () => {
    const links = [
        { id: 'p1', title: 'One', url: 'https://1.example', categoryId: 'c', createdAt: 1, pinned: true, pinnedOrder: 5 },
        { id: 'p2', title: 'Two', url: 'https://2.example', categoryId: 'c', createdAt: 2, pinned: true },
        { id: 'p3', title: 'Three', url: 'https://3.example', categoryId: 'c', createdAt: 3, pinned: true, pinnedOrder: 9 },
        { id: 'u1', title: 'Normal', url: 'https://u.example', categoryId: 'c', createdAt: 4 },
    ];

    const reordered = reorderPinnedLinksList(links, 'p1', 'p3');
    const pinned = reordered.filter((l) => l.pinned);
    assert.deepEqual(pinned.map((l) => `${l.id}:${l.pinnedOrder}`), ['p3:0', 'p1:1', 'p2:2']);

    const movedTop = movePinnedLinkItemToEdge(reordered, 'p2', 'top');
    assert.deepEqual(movedTop.filter((l) => l.pinned).map((l) => l.id), ['p2', 'p3', 'p1']);
});

test('sortCategoryLinksByPreset supports title, url, createdDesc, createdAsc, and recent', () => {
    const links = [
        { id: '1', title: 'Zeta', url: 'https://www.b.example', categoryId: 'dev', createdAt: 100, order: 0 },
        { id: '2', title: 'Alpha', url: 'https://c.example', categoryId: 'dev', createdAt: 300, order: 1 },
        { id: '3', title: 'Beta', url: 'https://a.example', categoryId: 'dev', createdAt: 200, order: 2 },
    ];

    assert.deepEqual(sortCategoryLinksByPreset(links, 'dev', 'title').map((l) => l.id), ['2', '3', '1']);
    assert.deepEqual(sortCategoryLinksByPreset(links, 'dev', 'url').map((l) => l.id), ['3', '1', '2']);
    assert.deepEqual(sortCategoryLinksByPreset(links, 'dev', 'createdDesc').map((l) => l.id), ['2', '3', '1']);
    assert.deepEqual(sortCategoryLinksByPreset(links, 'dev', 'createdAsc').map((l) => l.id), ['1', '3', '2']);
    assert.deepEqual(sortCategoryLinksByPreset(links, 'dev', 'recent', ['3', '1']).map((l) => l.id), ['3', '1', '2']);
});

test('reorderCategoriesWithinSiblings allows same-level reorder and blocks cross-parent moves', () => {
    const categories = [
        { id: 'common', name: 'Common', icon: 'Star' },
        { id: 'dev', name: 'Dev', icon: 'Code' },
        { id: 'dev-fe', name: 'FE', icon: 'Layout', parentId: 'dev' },
        { id: 'dev-be', name: 'BE', icon: 'Server', parentId: 'dev' },
        { id: 'news', name: 'News', icon: 'Newspaper' },
    ];

    // Move top-level 'common' after 'dev' -> dev children stay attached to dev
    const movedTop = reorderCategoriesWithinSiblings(categories, 'common', 'dev');
    assert.deepEqual(movedTop.map((c) => c.id), ['dev', 'dev-fe', 'dev-be', 'common', 'news']);

    // Reorder children under 'dev'
    const movedChild = reorderCategoriesWithinSiblings(movedTop, 'dev-be', 'dev-fe');
    assert.deepEqual(movedChild.map((c) => c.id), ['dev', 'dev-be', 'dev-fe', 'common', 'news']);

    // Cross-level drag is rejected
    const rejected = reorderCategoriesWithinSiblings(movedChild, 'dev-fe', 'news');
    assert.equal(rejected, movedChild);

    // Edge move within siblings
    const edgeTop = moveCategoryToEdgeWithinSiblings(movedChild, 'news', 'top');
    assert.deepEqual(edgeTop.map((c) => c.id), ['news', 'dev', 'dev-be', 'dev-fe', 'common']);
});

test('sortCategoryLinksByPreset preserves hidden link slots when filtering by tags', () => {
    const links = [
        { id: 't1', title: 'Zeta', url: 'https://t1.example', categoryId: 'common', tags: ['a'], createdAt: 1, order: 0 },
        { id: 't2', title: 'Hidden-1', url: 'https://t2.example', categoryId: 'common', tags: ['b'], createdAt: 2, order: 1 },
        { id: 't3', title: 'Alpha', url: 'https://t3.example', categoryId: 'common', tags: ['a'], createdAt: 3, order: 2 },
        { id: 't4', title: 'Hidden-2', url: 'https://t4.example', categoryId: 'common', tags: ['b'], createdAt: 4, order: 3 },
    ];

    const next = sortCategoryLinksByPreset(links, 'common', 'title', [], ['t1', 't3']);
    assert.deepEqual(
        next.map((l) => `${l.id}:${l.order}`),
        ['t3:0', 't2:1', 't1:2', 't4:3']
    );
});

test('category order snapshot restores only order fields without clobbering concurrent edits or additions', () => {
    const initial = [
        { id: 'a', title: 'Alpha', url: 'https://a.example', categoryId: 'dev', createdAt: 1, order: 0 },
        { id: 'b', title: 'Beta', url: 'https://b.example', categoryId: 'dev', createdAt: 2, order: 1 },
        { id: 'other', title: 'Other', url: 'https://o.example', categoryId: 'news', createdAt: 3, order: 0 },
    ];

    const snapshot = captureCategoryOrderSnapshot(initial, 'dev');
    // Simulate reordering + concurrent title edit on 'a' + newly added link 'c'
    const mutated = [
        { id: 'b', title: 'Beta', url: 'https://b.example', categoryId: 'dev', createdAt: 2, order: 0 },
        { id: 'a', title: 'Alpha Edited', url: 'https://a.example', categoryId: 'dev', createdAt: 1, order: 1 },
        { id: 'c', title: 'Gamma New', url: 'https://c.example', categoryId: 'dev', createdAt: 4, order: 2 },
        { id: 'other', title: 'Other Edited', url: 'https://o.example', categoryId: 'news', createdAt: 3, order: 0 },
    ];

    const restored = restoreCategoryOrderSnapshot(mutated, snapshot);
    const devLinks = restored.filter((l) => l.categoryId === 'dev');
    assert.deepEqual(devLinks.map((l) => `${l.id}:${l.order}`), ['a:0', 'b:1', 'c:2']);
    assert.equal(restored.find((l) => l.id === 'a')?.title, 'Alpha Edited');
    assert.equal(restored.find((l) => l.id === 'c')?.title, 'Gamma New');
    assert.equal(restored.find((l) => l.id === 'other')?.title, 'Other Edited');
});

test('pinned order snapshot restores only pinnedOrder without clobbering concurrent edits', () => {
    const initial = [
        { id: 'p1', title: 'One', url: 'https://1.example', categoryId: 'c', createdAt: 1, pinned: true, pinnedOrder: 0 },
        { id: 'p2', title: 'Two', url: 'https://2.example', categoryId: 'c', createdAt: 2, pinned: true, pinnedOrder: 1 },
    ];

    const snapshot = capturePinnedOrderSnapshot(initial);
    const mutated = [
        { id: 'p2', title: 'Two Edited', url: 'https://2.example', categoryId: 'c', createdAt: 2, pinned: true, pinnedOrder: 0 },
        { id: 'p1', title: 'One', url: 'https://1.example', categoryId: 'c', createdAt: 1, pinned: true, pinnedOrder: 1 },
        { id: 'p3', title: 'Three New', url: 'https://3.example', categoryId: 'c', createdAt: 3, pinned: true, pinnedOrder: 2 },
    ];

    const restored = restorePinnedOrderSnapshot(mutated, snapshot);
    assert.deepEqual(restored.map((l) => `${l.id}:${l.pinnedOrder}`), ['p1:0', 'p2:1', 'p3:2']);
    assert.equal(restored.find((l) => l.id === 'p2')?.title, 'Two Edited');
});

test('moveCategoryLinkToPosition moves link to clamped 1-based position and preserves hidden slots', () => {
    const links = [
        { id: 'a', title: 'A', url: 'https://a.example', categoryId: 'dev', createdAt: 1, order: 0 },
        { id: 'b', title: 'B', url: 'https://b.example', categoryId: 'dev', createdAt: 2, order: 1 },
        { id: 'c', title: 'C', url: 'https://c.example', categoryId: 'dev', createdAt: 3, order: 2 },
        { id: 'd', title: 'D', url: 'https://d.example', categoryId: 'dev', createdAt: 4, order: 3 },
    ];

    const movedTo2 = moveCategoryLinkToPosition(links, 'dev', 'd', 2);
    assert.deepEqual(movedTo2.map((l) => `${l.id}:${l.order}`), ['a:0', 'd:1', 'b:2', 'c:3']);

    // Out-of-range position clamps to end
    const clampedEnd = moveCategoryLinkToPosition(movedTo2, 'dev', 'a', 99);
    assert.deepEqual(clampedEnd.map((l) => l.id), ['d', 'b', 'c', 'a']);

    // Partial view (visible subset ['a', 'c']) preserves hidden slots ('b' stays at 1, 'd' stays at 3)
    const partialMoved = moveCategoryLinkToPosition(links, 'dev', 'c', 1, ['a', 'c']);
    assert.deepEqual(partialMoved.map((l) => `${l.id}:${l.order}`), ['c:0', 'b:1', 'a:2', 'd:3']);
});
