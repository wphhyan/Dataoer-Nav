import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { isSupportedBookmarkDropFile } = await loadTsModule('src/hooks/usePageFileDrop.ts');
const { buildPaletteCommands } = await loadTsModule('src/hooks/usePaletteCommands.ts');

const fakeT = (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key);
const noop = () => {};

function makeBasePaletteOptions(overrides = {}) {
    return {
        t: fakeT,
        visibleCategories: Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, name: `Cat ${i}`, icon: 'Folder' })),
        visibleLinks: [{ id: 'l1', title: 'One', url: 'https://example.com', categoryId: 'c0', createdAt: 1 }],
        displayedLinks: [{ id: 'l1', title: 'One', url: 'https://example.com', categoryId: 'c0', createdAt: 1 }],
        isStreamMode: true,
        isReadOnly: false,
        isPrivateView: false,
        themeMode: 'light',
        cardStyle: 'simple',
        hasHealthResults: false,
        showTags: false,
        selectedTagsCount: 0,
        workspaces: [{ id: 'ws1', name: 'Work', categoryIds: ['c0'] }],
        activeWorkspaceId: 'all',
        onSelectCategory: noop,
        onAddLink: noop,
        onSetTheme: noop,
        onChangeViewMode: noop,
        onOpenSettings: noop,
        onOpenImport: noop,
        onOpenExport: noop,
        onRunHealthForLinks: async () => {},
        onClearHealth: noop,
        onClearTags: noop,
        onOpenAIBatch: noop,
        onSelectWorkspace: noop,
        onOpenHelp: noop,
        onOpenWelcome: noop,
        ...overrides,
    };
}

test('isSupportedBookmarkDropFile accepts html/htm/json case-insensitively and rejects others', () => {
    assert.equal(isSupportedBookmarkDropFile('bookmarks.html'), true);
    assert.equal(isSupportedBookmarkDropFile('EXPORT.HTM'), true);
    assert.equal(isSupportedBookmarkDropFile(' backup.json '), true);

    assert.equal(isSupportedBookmarkDropFile('notes.txt'), false);
    assert.equal(isSupportedBookmarkDropFile('archive.zip'), false);
    assert.equal(isSupportedBookmarkDropFile('script.js'), false);
    assert.equal(isSupportedBookmarkDropFile(''), false);
});

test('buildPaletteCommands respects read-only mode, caps categories at 36, and wires callbacks', () => {
    const selected = [];
    let added = 0;
    let clearedTags = 0;

    const editableCommands = buildPaletteCommands(makeBasePaletteOptions({
        onSelectCategory: (cat) => selected.push(cat.id),
        onAddLink: () => { added += 1; },
        showTags: true,
        selectedTagsCount: 2,
        onClearTags: () => { clearedTags += 1; },
    }));

    const categoryCmds = editableCommands.filter(cmd => cmd.id.startsWith('category-'));
    assert.equal(categoryCmds.length, 36);
    categoryCmds[0].run();
    assert.deepEqual(selected, ['c0']);

    const addCmd = editableCommands.find(cmd => cmd.id === 'add-link');
    assert.ok(addCmd);
    addCmd.run();
    assert.equal(added, 1);

    const clearTagCmd = editableCommands.find(cmd => cmd.id === 'clear-tags-filter');
    assert.ok(clearTagCmd);
    clearTagCmd.run();
    assert.equal(clearedTags, 1);

    const readOnlyCommands = buildPaletteCommands(makeBasePaletteOptions({
        isReadOnly: true,
        hasHealthResults: true,
    }));
    assert.equal(readOnlyCommands.some(cmd => cmd.id === 'add-link'), false);
    assert.equal(readOnlyCommands.some(cmd => cmd.id === 'view-simple'), false);
    assert.equal(readOnlyCommands.some(cmd => cmd.id === 'theme-dark'), true);
    assert.equal(readOnlyCommands.some(cmd => cmd.id === 'open-help'), true);
});
