import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { parseSearchQuery, queryNeedsPinyin, searchLinks, ensurePinyinLoaded, getSearchHighlightRanges, splitSearchText } = await loadTsModule('src/utils/search.ts');

const link = (id, title, extra = {}) => ({ id, title, url: `https://example.com/${id}`, categoryId: 'common', createdAt: 1, ...extra });

test('search parses mixed separators, quoted phrases, and OR groups while deduplicating terms', () => {
    const parsed = parseSearchQuery('  React, 前端、react “开发 文档” ｜ Vue "UI Kit" ');
    assert.deepEqual(parsed.groups, [['react', '前端', '开发 文档'], ['vue', 'ui kit']]);
    assert.deepEqual(parsed.terms, ['react', '前端', '开发 文档', 'vue', 'ui kit']);
    assert.equal(queryNeedsPinyin('微信 工具'), false);
    assert.equal(queryNeedsPinyin('微信 wx'), true);
    assert.deepEqual(parseSearchQuery('， | 、').groups, []);
});

test('AND spans fields, OR accepts a matching group, and a quoted phrase stays within one field', () => {
    const links = [
        link('react', 'React Docs', { tags: ['前端'], note: '开发工具' }),
        link('loose', 'React Reference Docs', { tags: ['前端'] }),
        link('vue', 'Vue UI Kit', { description: '组件库' }),
        link('other', 'React', { note: 'Docs' }),
    ];
    assert.deepEqual(searchLinks(links, 'React，前端', { pinyin: false }).map(item => item.id), ['react', 'loose']);
    assert.deepEqual(searchLinks(links, '"React Docs" 前端 | Vue "UI Kit"', { pinyin: false }).map(item => item.id), ['react', 'vue']);
    assert.deepEqual(searchLinks(links, '"React Docs"', { pinyin: false }).map(item => item.id), ['react']);
    assert.equal(searchLinks(links, '，|'), links);
});

test('search index reflects immutable edits and retains stable ranking for equally matched results', () => {
    const original = link('one', 'Alpha tools');
    const second = link('two', 'Alpha tools');
    assert.deepEqual(searchLinks([original, second], 'alpha', { pinyin: false }).map(item => item.id), ['one', 'two']);
    const updated = { ...original, title: 'Beta tools', tags: ['维护'] };
    assert.deepEqual(searchLinks([updated, second], 'alpha', { pinyin: false }).map(item => item.id), ['two']);
    assert.deepEqual(searchLinks([updated, second], 'beta 维护', { pinyin: false }).map(item => item.id), ['one']);
});

test('highlight ranges merge overlapping literal matches and map full-pinyin and initials to original characters', async () => {
    await ensurePinyinLoaded();
    assert.deepEqual(getSearchHighlightRanges('React React', ['react', 'act'], false), [[0, 5], [6, 11]]);
    assert.deepEqual(getSearchHighlightRanges('微信 工具', ['wx', 'gongju']), [[0, 2], [3, 5]]);
    assert.deepEqual(getSearchHighlightRanges('微信', ['xin']), [[1, 2]]);
    assert.deepEqual(getSearchHighlightRanges('微信', ['wx'], false), []);
    const parts = splitSearchText('prefix <script> React suffix', ['<script>', 'react'], false);
    assert.deepEqual(parts.filter(part => part.matched).map(part => part.text), ['<script>', 'React']);
    assert.equal(parts.map(part => part.text).join(''), 'prefix <script> React suffix');
    const excerpt = splitSearchText(`${'x'.repeat(200)} React ${'y'.repeat(200)}`, ['react'], false, 50);
    assert.equal(excerpt[0].text, '…');
    assert.equal(excerpt.at(-1).text, '…');
    assert.equal(excerpt.find(part => part.matched).text, 'React');
});

test('includeTags false ignores tag fields while tag search remains available by default', () => {
    const links = [
        link('tag-only', 'Plain Link', { tags: ['uniquetag'] }),
        link('title', 'uniquetag docs'),
    ];
    assert.deepEqual(searchLinks(links, 'uniquetag', { pinyin: false }).map(item => item.id), ['title', 'tag-only']);
    assert.deepEqual(searchLinks(links, 'uniquetag', { pinyin: false, includeTags: false }).map(item => item.id), ['title']);
});
