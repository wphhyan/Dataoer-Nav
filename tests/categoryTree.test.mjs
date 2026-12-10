import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    isTopLevelCategory,
    getTopLevelCategories,
    getChildCategories,
    getSiblingCategories,
    getCategoryScopeIds,
    isCategoryHidden,
    flattenCategoryTree,
    canSetParent,
    getCategoryCascadeIds,
    normalizeCategoryParents,
    groupLinksBySubcategory,
} = await loadTsModule('src/utils/categoryTree.ts');

test('top-level, child, sibling, and scope queries handle valid and dirty parentId', () => {
    const categories = [
        { id: 'dev', name: 'Dev', icon: 'Code' },
        { id: 'frontend', name: 'Frontend', icon: 'Layout', parentId: 'dev' },
        { id: 'backend', name: 'Backend', icon: 'Server', parentId: 'dev' },
        { id: 'self', name: 'Self', icon: 'Bug', parentId: 'self' },
        { id: 'orphan', name: 'Orphan', icon: 'Ghost', parentId: 'missing' },
    ];

    assert.equal(isTopLevelCategory(categories, categories[0]), true);
    assert.equal(isTopLevelCategory(categories, categories[1]), false);
    assert.equal(isTopLevelCategory(categories, categories[3]), true);
    assert.equal(isTopLevelCategory(categories, categories[4]), true);

    assert.deepEqual(
        getTopLevelCategories(categories).map(c => c.id),
        ['dev', 'self', 'orphan']
    );
    assert.deepEqual(
        getChildCategories(categories, 'dev').map(c => c.id),
        ['frontend', 'backend']
    );
    assert.deepEqual(getChildCategories(categories, 'self'), []);

    assert.deepEqual(
        getSiblingCategories(categories, categories[1]).map(c => c.id),
        ['frontend', 'backend']
    );
    assert.deepEqual(
        getSiblingCategories(categories, categories[0]).map(c => c.id),
        ['dev', 'self', 'orphan']
    );
    assert.deepEqual(getCategoryScopeIds(categories, 'dev'), ['dev', 'frontend', 'backend']);
});

test('isCategoryHidden inherits hidden status from parent category', () => {
    const categories = [
        { id: 'hidden-root', name: 'Hidden Root', icon: 'Lock', hidden: true },
        { id: 'child-unmarked', name: 'Child', icon: 'File', parentId: 'hidden-root' },
        { id: 'visible-root', name: 'Visible Root', icon: 'Folder' },
        { id: 'visible-child', name: 'Visible Child', icon: 'File', parentId: 'visible-root' },
        { id: 'self-hidden-child', name: 'Self Hidden', icon: 'EyeOff', parentId: 'visible-root', hidden: true },
        { id: 'orphan-visible', name: 'Orphan', icon: 'Globe', parentId: 'non-existent' },
    ];

    assert.equal(isCategoryHidden(categories, categories[0]), true);
    assert.equal(isCategoryHidden(categories, categories[1]), true);
    assert.equal(isCategoryHidden(categories, categories[2]), false);
    assert.equal(isCategoryHidden(categories, categories[3]), false);
    assert.equal(isCategoryHidden(categories, categories[4]), true);
    assert.equal(isCategoryHidden(categories, categories[5]), false);
});

test('flattenCategoryTree orders parent before children and appends stray three-level nodes', () => {
    const categories = [
        { id: 'root', name: 'Root', icon: 'Folder' },
        { id: 'child', name: 'Child', icon: 'Folder', parentId: 'root' },
        { id: 'grandchild', name: 'Grandchild', icon: 'File', parentId: 'child' },
        { id: 'second', name: 'Second', icon: 'Star' },
    ];

    const nodes = flattenCategoryTree(categories);
    assert.deepEqual(
        nodes.map(n => ({ id: n.cat.id, depth: n.depth, hasChildren: n.hasChildren })),
        [
            { id: 'root', depth: 0, hasChildren: true },
            { id: 'child', depth: 1, hasChildren: false },
            { id: 'second', depth: 0, hasChildren: false },
            { id: 'grandchild', depth: 0, hasChildren: false },
        ]
    );
});

test('canSetParent enforces maximum two-level hierarchy', () => {
    const categories = [
        { id: 'root', name: 'Root', icon: 'Folder' },
        { id: 'child', name: 'Child', icon: 'File', parentId: 'root' },
        { id: 'leaf', name: 'Leaf', icon: 'Star' },
        { id: 'other-root', name: 'Other', icon: 'Globe' },
    ];

    assert.equal(canSetParent(categories, 'child', undefined), true);
    assert.equal(canSetParent(categories, 'leaf', 'leaf'), false);
    assert.equal(canSetParent(categories, 'root', 'other-root'), false);
    assert.equal(canSetParent(categories, 'leaf', 'missing'), false);
    assert.equal(canSetParent(categories, 'leaf', 'child'), false);
    assert.equal(canSetParent(categories, 'leaf', 'other-root'), true);
});

test('getCategoryCascadeIds collects parent and children without duplicates', () => {
    const categories = [
        { id: 'root', name: 'Root', icon: 'Folder' },
        { id: 'c1', name: 'C1', icon: 'File', parentId: 'root' },
        { id: 'c2', name: 'C2', icon: 'File', parentId: 'root' },
        { id: 'leaf', name: 'Leaf', icon: 'Star' },
    ];

    assert.deepEqual(getCategoryCascadeIds(categories, ['root', 'c1']), ['root', 'c1', 'c2']);
    assert.deepEqual(getCategoryCascadeIds(categories, ['leaf']), ['leaf']);
});

test('normalizeCategoryParents repairs self, missing, three-level, and cyclic parentId links', () => {
    const dirty = [
        { id: 'root', name: 'Root', icon: 'Folder' },
        { id: 'child', name: 'Child', icon: 'Folder', parentId: 'root' },
        { id: 'grandchild', name: 'Grandchild', icon: 'File', parentId: 'child' },
        { id: 'self', name: 'Self', icon: 'Bug', parentId: 'self' },
        { id: 'orphan', name: 'Orphan', icon: 'Ghost', parentId: 'ghost' },
        { id: 'cycleA', name: 'Cycle A', icon: 'Repeat', parentId: 'cycleB' },
        { id: 'cycleB', name: 'Cycle B', icon: 'Repeat', parentId: 'cycleA' },
    ];

    const normalized = normalizeCategoryParents(dirty);
    const byId = Object.fromEntries(normalized.map(c => [c.id, c]));

    assert.equal(byId.root.parentId, undefined);
    assert.equal(byId.child.parentId, 'root');
    assert.equal(byId.grandchild.parentId, undefined);
    assert.equal(byId.self.parentId, undefined);
    assert.equal(byId.orphan.parentId, undefined);
    assert.equal(byId.cycleA.parentId, undefined);
    assert.equal(byId.cycleB.parentId, undefined);
});

test('groupLinksBySubcategory groups parent + non-empty children and falls back cleanly', () => {
    const categories = [
        { id: 'dev', name: 'Dev', icon: 'Code' },
        { id: 'fe', name: 'Frontend', icon: 'Layout', parentId: 'dev' },
        { id: 'be', name: 'Backend', icon: 'Server', parentId: 'dev' },
        { id: 'empty-sub', name: 'Empty', icon: 'Box', parentId: 'dev' },
        { id: 'leaf', name: 'Leaf', icon: 'Star' },
    ];

    const makeLink = (id, categoryId) => ({
        id,
        title: id,
        url: `https://${id}.example.com`,
        categoryId,
        createdAt: 1,
    });

    const mixedLinks = [
        makeLink('l1', 'dev'),
        makeLink('l2', 'fe'),
        makeLink('l3', 'be'),
    ];

    // Selected category has no children -> null
    assert.equal(groupLinksBySubcategory(categories, 'leaf', mixedLinks), null);

    // Parent + multiple children -> parent group followed by non-empty child groups
    const groups = groupLinksBySubcategory(categories, 'dev', mixedLinks);
    assert.ok(Array.isArray(groups));
    assert.deepEqual(
        groups.map(g => ({ id: g.id, count: g.links.length })),
        [
            { id: 'dev', count: 1 },
            { id: 'fe', count: 1 },
            { id: 'be', count: 1 },
        ]
    );

    // Only child categories have links -> still grouped by child
    const childOnly = groupLinksBySubcategory(categories, 'dev', [makeLink('l2', 'fe')]);
    assert.ok(Array.isArray(childOnly));
    assert.deepEqual(childOnly.map(g => g.id), ['fe']);

    // Only parent itself has links -> null to avoid duplicate section heading
    assert.equal(groupLinksBySubcategory(categories, 'dev', [makeLink('l1', 'dev')]), null);

    // No matching links at all -> null (never empty array [])
    assert.equal(groupLinksBySubcategory(categories, 'dev', [makeLink('l9', 'leaf')]), null);
});
