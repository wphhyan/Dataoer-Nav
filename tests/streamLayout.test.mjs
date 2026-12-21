import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    STREAM_SECTION_ID_PREFIX,
    getStreamSectionDomId,
    getStreamCollapseKey,
    getStreamAnchorScrollTop,
    getStreamTailHeight,
    buildStreamSections,
    collectStreamVisualLinkIds,
    resolveActiveStreamAnchor,
    resolveSidebarHighlightId,
} = await loadTsModule('src/utils/streamLayout.ts');

const {
    normalizeSiteSettings,
} = await loadTsModule('src/hooks/useConfig.ts');

test('stream anchor alignment clamps to the scroll range and adds only the missing tail space', () => {
    assert.equal(getStreamAnchorScrollTop(2000, 800, 5000), 1984);
    assert.equal(getStreamAnchorScrollTop(8, 800, 5000), 0);
    assert.equal(getStreamAnchorScrollTop(4900, 800, 5000), 4200);
    assert.equal(getStreamTailHeight(4900, 5000, 800), 684);
    assert.equal(getStreamAnchorScrollTop(4900, 800, 5684), 4884);
    assert.equal(getStreamTailHeight(1000, 2000, 800), 0);
});

test('buildStreamSections preserves 2-level tree, link order, empty sections, and dirty parentId fallback', () => {
    const categories = [
        { id: 'dev', name: '开发工具', icon: 'Code' },
        { id: 'dev-ai', name: 'AI 工具', icon: 'Bot', parentId: 'dev' },
        { id: 'dev-empty', name: '空子分类', icon: 'Folder', parentId: 'dev' },
        { id: 'empty-root', name: '空顶级分类', icon: 'Star' },
        { id: 'orphan', name: '孤儿分类', icon: 'Ghost', parentId: 'missing-parent' },
        { id: 'self', name: '自指分类', icon: 'Bug', parentId: 'self' },
        { id: 'lvl3', name: '三级嵌套', icon: 'Layers', parentId: 'dev-ai' },
    ];

    const links = [
        { id: 'l-dev-2', title: 'Dev2', url: 'https://b.dev', categoryId: 'dev', createdAt: 20, order: 2 },
        { id: 'l-dev-1', title: 'Dev1', url: 'https://a.dev', categoryId: 'dev', createdAt: 10, order: 1 },
        { id: 'l-ai-2', title: 'AI2', url: 'https://b.ai', categoryId: 'dev-ai', createdAt: 30, order: 2 },
        { id: 'l-ai-1', title: 'AI1', url: 'https://a.ai', categoryId: 'dev-ai', createdAt: 40, order: 0 },
        { id: 'l-lvl3', title: 'L3', url: 'https://l3.dev', categoryId: 'lvl3', createdAt: 50 },
    ];

    const sections = buildStreamSections(categories, links);
    assert.deepEqual(
        sections.map((s) => s.category.id),
        ['dev', 'empty-root', 'orphan', 'self', 'lvl3']
    );

    const devSection = sections[0];
    assert.deepEqual(devSection.ownLinks.map((l) => l.id), ['l-dev-1', 'l-dev-2']);
    assert.deepEqual(devSection.children.map((c) => c.category.id), ['dev-ai', 'dev-empty']);
    assert.deepEqual(devSection.children[0].links.map((l) => l.id), ['l-ai-1', 'l-ai-2']);
    assert.deepEqual(devSection.children[1].links, []);
    assert.equal(devSection.totalCount, 4);

    assert.equal(sections[1].totalCount, 0);
    assert.equal(sections[4].ownLinks[0].id, 'l-lvl3');
    assert.equal(getStreamSectionDomId('dev'), `${STREAM_SECTION_ID_PREFIX}dev`);
});

test('collectStreamVisualLinkIds follows visual order, skips collapsed sections, and deduplicates', () => {
    const sections = [
        {
            category: { id: 'p1', name: 'P1', icon: 'Folder' },
            ownLinks: [
                { id: 'a1', title: 'A1', url: 'https://a1.dev', categoryId: 'p1', createdAt: 1 },
            ],
            children: [
                {
                    category: { id: 'c1', name: 'C1', icon: 'Folder', parentId: 'p1' },
                    links: [
                        { id: 'b1', title: 'B1', url: 'https://b1.dev', categoryId: 'c1', createdAt: 2 },
                        { id: 'a1', title: 'A1 dup', url: 'https://a1.dev', categoryId: 'c1', createdAt: 3 },
                    ],
                },
                {
                    category: { id: 'c2', name: 'C2', icon: 'Folder', parentId: 'p1' },
                    links: [
                        { id: 'b2', title: 'B2', url: 'https://b2.dev', categoryId: 'c2', createdAt: 4 },
                    ],
                },
            ],
            totalCount: 4,
        },
        {
            category: { id: 'p2', name: 'P2', icon: 'Folder' },
            ownLinks: [
                { id: 'd1', title: 'D1', url: 'https://d1.dev', categoryId: 'p2', createdAt: 5 },
            ],
            children: [],
            totalCount: 1,
        },
    ];

    assert.deepEqual(collectStreamVisualLinkIds(sections), ['a1', 'b1', 'b2', 'd1']);

    const collapsedChild = new Set([getStreamCollapseKey('c1')]);
    assert.deepEqual(collectStreamVisualLinkIds(sections, collapsedChild), ['a1', 'b2', 'd1']);

    const collapsedParent = new Set([getStreamCollapseKey('p1')]);
    assert.deepEqual(collectStreamVisualLinkIds(sections, collapsedParent), ['d1']);
});

test('resolveActiveStreamAnchor handles empty list, top, offset matching, below-fold fallback, and bottom reach', () => {
    assert.equal(
        resolveActiveStreamAnchor({ anchors: [], scrollTop: 0, clientHeight: 800, scrollHeight: 800 }),
        null
    );

    const anchors = [
        { id: 'all', top: 100 },
        { id: 'dev', top: 420 },
        { id: 'ai', top: 960 },
        { id: 'read', top: 1500 },
    ];

    // At top of scroll container
    assert.equal(
        resolveActiveStreamAnchor({ anchors, scrollTop: 4, clientHeight: 800, scrollHeight: 2000 }),
        'all'
    );

    // First anchor is below threshold -> falls back to first anchor
    assert.equal(
        resolveActiveStreamAnchor({ anchors: [{ id: 'dev', top: 420 }, { id: 'ai', top: 960 }], scrollTop: 20, clientHeight: 800, scrollHeight: 2000 }),
        'dev'
    );

    // Normal scroll offset matching (default activationOffset = 96 -> threshold 400 + 96 = 496)
    assert.equal(
        resolveActiveStreamAnchor({ anchors, scrollTop: 400, clientHeight: 800, scrollHeight: 2000 }),
        'dev'
    );

    // Crossing ai anchor (900 + 96 = 996 >= 960)
    assert.equal(
        resolveActiveStreamAnchor({ anchors, scrollTop: 900, clientHeight: 800, scrollHeight: 2000 }),
        'ai'
    );

    // Reached bottom -> activates last anchor even if its top is below threshold
    assert.equal(
        resolveActiveStreamAnchor({ anchors, scrollTop: 1190, clientHeight: 800, scrollHeight: 2000 }),
        'read'
    );
});

test('resolveSidebarHighlightId maps collapsed or hidden child categories to parent and passes through special ids', () => {
    const categories = [
        { id: 'dev', name: '开发', icon: 'Code' },
        { id: 'dev-ai', name: 'AI', icon: 'Bot', parentId: 'dev' },
        { id: 'orphan', name: '孤儿', icon: 'Ghost', parentId: 'missing' },
    ];

    assert.equal(resolveSidebarHighlightId('all', categories, new Set(['dev']), true), 'all');
    assert.equal(resolveSidebarHighlightId('__private__', categories, new Set(['dev']), true), '__private__');
    assert.equal(resolveSidebarHighlightId('dev-ai', categories, new Set(), false), 'dev-ai');
    assert.equal(resolveSidebarHighlightId('dev-ai', categories, new Set(['dev']), false), 'dev');
    assert.equal(resolveSidebarHighlightId('dev-ai', categories, new Set(), true), 'dev');
    assert.equal(resolveSidebarHighlightId('orphan', categories, new Set(), true), 'orphan');
});

test('normalizeSiteSettings defaults navigationLayout to stream, accepts single, and falls back on invalid values', () => {
    assert.equal(normalizeSiteSettings(null).navigationLayout, 'stream');
    assert.equal(normalizeSiteSettings({ navigationLayout: 'single' }).navigationLayout, 'single');
    assert.equal(normalizeSiteSettings({ navigationLayout: 'stream' }).navigationLayout, 'stream');
    assert.equal(normalizeSiteSettings({ navigationLayout: 'grid' }).navigationLayout, 'stream');
});
