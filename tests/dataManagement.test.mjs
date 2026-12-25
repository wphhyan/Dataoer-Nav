import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { getDuplicateLinkGroups, mergeDuplicateLinkGroup, mergeDuplicateLinksByGroups } = await loadTsModule('src/utils/linkMerge.ts');
const { appendChangeLogEntry, recordChangeLog, readChangeLog, clearChangeLog } = await loadTsModule('src/utils/changeLog.ts');

test('mergeDuplicateLinkGroup merges tags, routes, notes, pinned state, and earliest createdAt', () => {
    const primary = {
        id: 'l1',
        title: 'GitHub',
        url: 'https://github.com',
        categoryId: 'dev',
        tags: ['Code', 'Git'],
        createdAt: 200,
        order: 0,
    };
    const dup = {
        id: 'l2',
        title: 'GitHub Mirror',
        url: 'https://github.com/',
        categoryId: 'common',
        description: 'Code hosting platform',
        note: 'Work account',
        tags: ['git', 'OpenSource'],
        routes: [{ id: 'r1', name: 'Proxy', url: 'https://ghproxy.example' }],
        pinned: true,
        createdAt: 100,
        order: 5,
    };

    const merged = mergeDuplicateLinkGroup(primary, [dup]);
    assert.equal(merged.id, 'l1');
    assert.equal(merged.categoryId, 'dev');
    assert.equal(merged.description, 'Code hosting platform');
    assert.equal(merged.note, 'Work account');
    assert.deepEqual(merged.tags, ['Code', 'Git', 'OpenSource']);
    assert.deepEqual(merged.routes, [{ id: 'r1', name: 'Proxy', url: 'https://ghproxy.example' }]);
    assert.equal(merged.pinned, true);
    assert.equal(merged.createdAt, 100);

    const batch = mergeDuplicateLinksByGroups([primary, dup], [[primary, dup]]);
    assert.equal(batch.mergedCount, 1);
    assert.equal(batch.links.length, 1);
    assert.equal(batch.links[0].id, 'l1');
});

test('changeLog appends, caps entries, persists to storage, and clears cleanly', () => {
    const store = new Map();
    const mockStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, v),
        removeItem: (k) => store.delete(k),
    };

    let list = [];
    for (let i = 0; i < 60; i++) {
        list = appendChangeLogEntry(list, { action: 'edit', summary: `Edit ${i}`, count: 1 }, 50);
    }
    assert.equal(list.length, 50);
    assert.equal(list[0].summary, 'Edit 59');

    recordChangeLog({ action: 'merge', summary: 'Merged 2 duplicates', count: 2 }, mockStorage);
    const loaded = readChangeLog(mockStorage);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].action, 'merge');

    clearChangeLog(mockStorage);
    assert.deepEqual(readChangeLog(mockStorage), []);
});

test('duplicate grouping keeps distinct paths, query values, and trailing slashes separate', () => {
    const urls = [
        'https://example.com/File',
        'https://example.com/file',
        'https://example.com/File/',
        'https://example.com/File?key=AbC',
        'https://example.com/File?key=abc',
        ' https://example.com/File ',
    ];
    const links = urls.map((url, id) => ({ id, url }));
    assert.deepEqual(getDuplicateLinkGroups(links), [[links[0], links[5]]]);

    const primary = { id: '1', routes: [{ name: 'Alternate', url: urls[0] }] };
    const duplicate = { id: '2', routes: [{ name: 'alternate', url: urls[1] }] };
    assert.equal(mergeDuplicateLinkGroup(primary, [duplicate]).routes.length, 2);
});
