import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { normalizeTags, collectAllTags, filterLinksByTags, linkHasTag } = await loadTsModule('src/utils/tags.ts');
const { ensurePinyinLoaded, toPinyinFull, toPinyinInitials, matchesPinyin } = await loadTsModule('src/utils/pinyin.ts');
const { scoreLink, searchLinks, ensurePinyinLoaded: ensureSearchPinyinLoaded } = await loadTsModule('src/utils/search.ts');
const { diffSyncData, mergeSyncData } = await loadTsModule('src/utils/syncDiff.ts');
const { pruneRecycleBin, appendToRecycleBin, removeRecycleEntry } = await loadTsModule('src/utils/recycleBin.ts');
const { buildBookmarksHtml, formatBookmarkFilename } = await loadTsModule('src/utils/bookmarkExport.ts');
const { extractUrlsFromText } = await loadTsModule('src/utils/batchUrls.ts');
const {
    parseHealthCheckResults,
    pruneHealthResults,
    selectLinksForHealthCheck,
} = await loadTsModule('src/utils/healthCheck.ts');

const makeLink = (overrides = {}) => ({
    id: 'l1',
    title: '微信',
    url: 'https://weixin.qq.com',
    categoryId: 'common',
    createdAt: 1,
    ...overrides,
});

test('tags normalize, dedupe case-insensitively, collect counts, and filter with AND/OR', () => {
    assert.deepEqual(
        normalizeTags(' 前端, React、react  #工具 ;  '),
        ['前端', 'React', '工具']
    );
    assert.deepEqual(normalizeTags([' A ', 'a', '', '#B', 'x'.repeat(40)]), ['A', 'B', 'x'.repeat(24)]);
    assert.equal(normalizeTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, 20);

    const links = [
        makeLink({ id: '1', tags: ['前端', 'React'] }),
        makeLink({ id: '2', tags: ['前端', '工具'] }),
        makeLink({ id: '3', tags: ['阅读'] }),
        makeLink({ id: '4' }),
    ];

    const collected = collectAllTags(links);
    assert.equal(collected[0].tag, '前端');
    assert.equal(collected[0].count, 2);
    assert.equal(linkHasTag(links[0], 'react'), true);
    assert.deepEqual(filterLinksByTags(links, ['前端', 'react'], 'and').map(l => l.id), ['1']);
    assert.deepEqual(filterLinksByTags(links, ['React', '工具'], 'or').map(l => l.id), ['1', '2']);
    assert.equal(filterLinksByTags(links, [], 'and').length, 4);
});

test('pinyin tables load lazily and support full pinyin and initials matching', async () => {
    await ensurePinyinLoaded();
    assert.equal(toPinyinInitials('微信'), 'wx');
    assert.equal(toPinyinFull('微信'), 'weixin');
    assert.equal(toPinyinInitials('GitHub 桌面'), 'githubzm');
    assert.equal(matchesPinyin('微信', 'weixin'), true);
    assert.equal(matchesPinyin('微信', 'wx'), true);
    assert.equal(matchesPinyin('微信', 'qq'), false);
    assert.equal(matchesPinyin('微信', 'w'), false);
});

test('search ranks title above tags/description/note and supports pinyin tokens', async () => {
    await ensureSearchPinyinLoaded();
    const links = [
        makeLink({ id: 'desc', title: '工具集', description: '包含微信相关工具', tags: [] }),
        makeLink({ id: 'tag', title: '工具箱', tags: ['微信'] }),
        makeLink({ id: 'title', title: '微信', tags: ['社交'] }),
        makeLink({ id: 'note', title: '其他', note: '微信备用' }),
    ];
    const ranked = searchLinks(links, '微信').map(l => l.id);
    assert.deepEqual(ranked, ['title', 'tag', 'desc', 'note']);

    const pinyinRanked = searchLinks(links, 'weixin').map(l => l.id);
    assert.equal(pinyinRanked[0], 'title');

    const initialsRanked = searchLinks(links, 'wx').map(l => l.id);
    assert.equal(initialsRanked[0], 'title');

    const multi = searchLinks(links, '微信 社交').map(l => l.id);
    assert.deepEqual(multi, ['title']);

    assert.equal(scoreLink(links[0], ''), 0);
    assert.equal(searchLinks(links, '').length, 4);
    assert.ok(scoreLink(links[2], '微信') > scoreLink(links[1], '微信'));
});

test('sync diff reports added, removed, changed links and merge keeps local precedence', () => {
    const baseMeta = { updatedAt: 1, deviceId: 'd', version: 1 };
    const local = {
        links: [
            makeLink({ id: 'keep', title: 'New title', tags: ['a'] }),
            makeLink({ id: 'localOnly', title: 'Local only' }),
        ],
        categories: [{ id: 'common', name: '常用', icon: 'Star' }, { id: 'extra', name: '新增', icon: 'Star' }],
        meta: baseMeta,
    };
    const remote = {
        links: [
            makeLink({ id: 'keep', title: 'Old title', tags: [] }),
            makeLink({ id: 'remoteOnly', title: 'Remote only' }),
        ],
        categories: [{ id: 'common', name: '常用', icon: 'Star' }, { id: 'gone', name: '已删', icon: 'Star' }],
        meta: baseMeta,
    };

    const diff = diffSyncData(local, remote);
    assert.deepEqual(diff.links.added.map(l => l.id), ['localOnly']);
    assert.deepEqual(diff.links.removed.map(l => l.id), ['remoteOnly']);
    assert.equal(diff.links.changed.length, 1);
    assert.deepEqual(diff.links.changed[0].fields.sort(), ['tags', 'title']);
    assert.deepEqual(diff.categories.added.map(c => c.id), ['extra']);
    assert.deepEqual(diff.categories.removed.map(c => c.id), ['gone']);
    assert.equal(diff.totalChanges, 5);

    const merged = mergeSyncData(local, remote);
    assert.equal(merged.links.length, 3);
    assert.equal(merged.links.find(l => l.id === 'keep').title, 'New title');
    assert.deepEqual(merged.links.map(l => l.id), ['keep', 'localOnly', 'remoteOnly']);
    assert.deepEqual(merged.categories.map(c => c.id), ['common', 'extra', 'gone']);
});

test('recycle bin appends, dedupes by link id, prunes expired entries and caps size', () => {
    const now = 1_700_000_000_000;
    const old = { id: 'old:1', link: makeLink({ id: 'old' }), deletedAt: now - 31 * 24 * 60 * 60 * 1000 };
    const fresh = { id: 'fresh:1', link: makeLink({ id: 'fresh' }), deletedAt: now - 1000 };
    assert.deepEqual(pruneRecycleBin([old, fresh], now).map(e => e.id), [fresh.id]);

    const bin = appendToRecycleBin([fresh, { id: 'dup:1', link: makeLink({ id: 'dup' }), deletedAt: now - 5000 }], [
        makeLink({ id: 'dup' }),
        makeLink({ id: 'new' }),
    ], now);
    assert.equal(bin.length, 3);
    assert.equal(bin.filter(e => e.link.id === 'dup').length, 1);
    assert.equal(bin[0].deletedAt, now);
    assert.equal(removeRecycleEntry(bin, bin[0].id).length, 2);

    const many = Array.from({ length: 250 }, (_, i) => makeLink({ id: `m${i}` }));
    assert.equal(appendToRecycleBin([], many, now).length, 200);
});

test('bookmark export produces Netscape HTML with folders, escaping and hidden filtering', () => {
    const categories = [
        { id: 'dev', name: '开发 <工具>', icon: 'Code' },
        { id: 'sub', name: '子分类', icon: 'Code', parentId: 'dev' },
        { id: 'secret', name: '秘密', icon: 'Star', hidden: true },
    ];
    const links = [
        makeLink({ id: 'l1', title: 'A & B "quoted"', url: 'https://a.example.com/?x=1&y=2', categoryId: 'dev', tags: ['x', 'y'] }),
        makeLink({ id: 'l2', title: 'Child', url: 'https://child.example.com', categoryId: 'sub' }),
        makeLink({ id: 'l3', title: 'Hidden link', url: 'https://hidden.example.com', categoryId: 'dev', hidden: true }),
        makeLink({ id: 'l4', title: 'Secret link', url: 'https://secret.example.com', categoryId: 'secret' }),
        makeLink({ id: 'bad', title: 'Bad', url: 'javascript:alert(1)', categoryId: 'dev' }),
    ];

    const html = buildBookmarksHtml({ links, categories, title: 'My <Bookmarks>' });
    assert.ok(html.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>'));
    assert.ok(html.includes('开发 &lt;工具&gt;'));
    assert.ok(html.includes('A &amp; B &quot;quoted&quot;'));
    assert.ok(html.includes('HREF="https://a.example.com/?x=1&amp;y=2"'));
    assert.ok(html.includes('TAGS="x,y"'));
    assert.ok(html.includes('子分类'));
    assert.ok(!html.includes('Hidden link'));
    assert.ok(!html.includes('Secret link'));
    assert.ok(!html.includes('javascript:alert'));

    const htmlAll = buildBookmarksHtml({ links, categories, includeHidden: true });
    assert.ok(htmlAll.includes('Hidden link'));
    assert.ok(htmlAll.includes('Secret link'));

    assert.match(formatBookmarkFilename(new Date(2026, 11, 17)), /^dataoer-nav-bookmarks-2026-12-17\.html$/);
});

test('batch URL extraction normalizes, dedupes and skips existing links', () => {
    const text = `
      https://a.example.com
      example.org/path
      https://a.example.com/
      标题 https://b.example.com/x 还有 https://c.example.com
      javascript:alert(1)
      not-a-url-at-all
    `;
    const urls = extractUrlsFromText(text, ['https://a.example.com/']);
    assert.deepEqual(urls, ['https://example.org/path', 'https://b.example.com/x', 'https://c.example.com']);
});

test('health check helpers validate results, prune stale entries and skip ignored links', () => {
    const now = 1_700_000_000_000;
    const parsed = parseHealthCheckResults([
        { id: 'a', state: 'dead', httpStatus: 404, latencyMs: 12 },
        { id: 'b', state: 'redirected', finalUrl: 'https://x.example.com' },
        { id: 'c', state: 'weird' },
        { state: 'ok' },
        null,
    ], now);
    assert.deepEqual(Object.keys(parsed).sort(), ['a', 'b']);
    assert.equal(parsed.a.state, 'dead');
    assert.equal(parsed.b.finalUrl, 'https://x.example.com');
    assert.equal(parsed.a.checkedAt, now);

    const pruned = pruneHealthResults({
        fresh: { state: 'ok', checkedAt: now },
        stale: { state: 'ok', checkedAt: now - 31 * 24 * 60 * 60 * 1000 },
        bad: { state: 'nope', checkedAt: now },
    }, now);
    assert.deepEqual(Object.keys(pruned), ['fresh']);

    const links = [
        makeLink({ id: '1' }),
        makeLink({ id: '2' }),
        makeLink({ id: '3', url: '' }),
    ];
    assert.deepEqual(selectLinksForHealthCheck(links, ['2']).map(l => l.id), ['1']);
});

test('field merge preserves unselected data and supports explicit removal of a note', async () => {
    const { fieldKey } = await loadTsModule('src/utils/syncDiff.ts');
    const local = { links: [makeLink({ title: 'A', note: 'local', hidden: true })], categories: [], privateVault: 'A', meta: {} };
    const remote = { links: [makeLink({ title: 'B', tags: ['cloud'], hidden: false })], categories: [], privateVault: 'B', meta: {} };
    const saved = structuredClone([local, remote]);
    const keys = new Set(['tags', 'note', 'hidden', 'id'].map(field => fieldKey('l1', field)));
    const result = mergeSyncData(local, remote, keys);
    assert.deepEqual(result.links, [makeLink({ title: 'A', tags: ['cloud'], hidden: true })]);
    assert.equal(result.privateVault, 'A');
    assert.deepEqual([local, remote], saved);
});

test('selective merge stops on either backup failure or a superseded conflict', async () => {
    const { backupConflict, fieldKey } = await loadTsModule('src/utils/syncDiff.ts');
    const conflict = { localData: { links: ['A'], meta: {} }, remoteData: { links: ['B'], meta: {} } };
    for (const [failAt, current, expected, calls] of [[1,true,false,1],[2,true,false,2],[0,false,false,1],[0,true,true,2]]) {
        const seen = [];
        const result = await backupConflict(conflict, 'merge', new Set([fieldKey('l1', 'tags')]), async data => {
            seen.push(data);
            return seen.length !== failAt;
        }, () => current);
        assert.equal(result, expected);
        assert.deepEqual(seen, [{links:['A']}, {links:['B']}].slice(0, calls));
    }
});

test('historical links are sanitized and searched without copying private or identifying fields', async () => {
    const { readBackupLink, matchesBookmark } = await loadTsModule('src/utils/backupLinks.ts');
    const link = readBackupLink(makeLink({ tags: [' HiFi ', 'hifi'], hidden: true, icon: 'javascript:alert(1)',
        routes: [{ url: 'javascript:alert(1)', name: 'invalid' }], secret: 'secret' }));
    assert.equal(link.id, undefined);
    assert.equal(link.createdAt, undefined);
    assert.equal(link.icon, undefined);
    assert.equal(link.routes, undefined);
    assert.equal(link.hidden, true);
    assert.equal(link.secret, undefined);
    assert.deepEqual(link.tags, ['HiFi']);
    for (const query of ['hIfi', ' 微信 ', 'WEIXIN.QQ', '']) assert.ok(matchesBookmark(link, query));
    assert.equal(matchesBookmark(link, 'secret'), false);
    assert.equal(readBackupLink(makeLink({ categoryId: '__private__' })), null);
    assert.equal(readBackupLink(makeLink({ url: 'javascript:alert(1)' })), null);
});

test('batch restore keeps conflicts and non-selected entries, and protects orphaned links', async () => {
    const { planRecycleRestore } = await loadTsModule('src/utils/recycleBin.ts');
    const entries = ['first', 'existing', 'orphan', 'other'].map(id => ({
        id, link: makeLink({ id, categoryId: id === 'orphan' ? 'missing' : 'common' })
    }));
    const ids = ['first', 'existing', 'orphan'];
    const plan = planRecycleRestore(entries, ids, [makeLink({ id: 'existing' })], ['common']);
    assert.deepEqual(plan.remaining.map(e => e.id), ['existing', 'other']);
    assert.deepEqual(plan.restored.map(l => l.id), ['first', 'orphan']);
    assert.equal(plan.restored[1].categoryId, 'common');
    assert.equal(plan.restored[1].hidden, true);
    assert.equal(plan.skipped, 1);
    assert.deepEqual(planRecycleRestore(entries, ids, [], []).remaining, entries);
});
