import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './_helpers/loadTs.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const I18N_DIR = path.join(REPO_ROOT, 'src/i18n');
const ZH_FILE = path.join(I18N_DIR, 'zh.ts');
const EN_FILE = path.join(I18N_DIR, 'en.ts');
const CJK_RE = /[\u4e00-\u9fff]/;

const { layoutIds, palettes } = await loadTsModule('src/utils/appearance.ts');
const { filterKeys } = await loadTsModule('src/utils/organizer.ts');
const { translate, setLanguage, getLanguage, ensureLanguageLoaded } = await loadTsModule('src/i18n/index.ts');

const readDictionary = (filePath) => {
    const source = fs.readFileSync(filePath, 'utf8');
    const entries = new Map();
    const duplicates = [];
    const entryRe = /^\s*'([^']+)':\s*'((?:[^'\\]|\\.)*)',?\s*$/gm;
    let match;
    while ((match = entryRe.exec(source))) {
        const [, key, value] = match;
        if (entries.has(key)) duplicates.push(key);
        entries.set(key, value);
    }
    return { entries, duplicates };
};

const readMessages = () => {
    const zh = readDictionary(ZH_FILE);
    const en = readDictionary(EN_FILE);
    return { zh, en };
};

const walkSourceFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkSourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
});

test('zh and en dictionaries have matching unique keys, populated values, and no Chinese in English copy', () => {
    const { zh, en } = readMessages();
    assert.ok(zh.entries.size > 700, `expected a populated zh dictionary, got ${zh.entries.size}`);
    assert.deepEqual(zh.duplicates, []);
    assert.deepEqual(en.duplicates, []);

    const missingInEn = [...zh.entries.keys()].filter((k) => !en.entries.has(k));
    const missingInZh = [...en.entries.keys()].filter((k) => !zh.entries.has(k));
    assert.deepEqual(missingInEn, [], `keys missing in en.ts: ${missingInEn.join(', ')}`);
    assert.deepEqual(missingInZh, [], `keys missing in zh.ts: ${missingInZh.join(', ')}`);

    const broken = [];
    for (const [key, zhVal] of zh.entries) {
        const enVal = en.entries.get(key) ?? '';
        if (!zhVal.trim() || !enVal.trim() || CJK_RE.test(enVal)) {
            broken.push(key);
        }
    }
    assert.deepEqual(broken, []);
});

test('all static t()/translate() keys referenced in src exist in both dictionaries', () => {
    const { zh, en } = readMessages();
    const missing = new Set();
    for (const file of walkSourceFiles(path.join(REPO_ROOT, 'src'))) {
        if (file.startsWith(I18N_DIR + path.sep)) continue;
        const source = fs.readFileSync(file, 'utf8');
        for (const match of source.matchAll(/(?:\bt|translate)\(\s*'([^']+)'/g)) {
            if (!zh.entries.has(match[1]) || !en.entries.has(match[1])) {
                missing.add(match[1]);
            }
        }
    }
    assert.deepEqual([...missing], []);
});

test('dynamic settings keys resolve in both languages', () => {
    const { zh, en } = readMessages();

    const dynamicKeys = [
        ...layoutIds.flatMap(id => ['looks.' + id, 'looks.' + id + 'Hint']),
        ...palettes.map(item => 'looks.' + item.id),
        ...filterKeys.map(key => 'organizer.filter.' + key),
        ...['bookmark', 'category', 'localChanged', 'onlyLocal', 'onlyRemote'].map(k => `syncConflict.${k}`),
        ...['title', 'url', 'categoryId', 'description', 'note', 'icon', 'iconTone', 'hidden', 'pinned',
            'tags', 'routes', 'order', 'pinnedOrder', 'name', 'parentId'].map(k => `syncConflict.field.${k}`),
        ...['hd-icons', 'dashboard-icons', 'selfhst', 'iconify'].flatMap((id) => [
            `settings.icons.builtin.${id}.name`,
            `settings.icons.builtin.${id}.description`
        ]),
        ...['indigo', 'sky', 'emerald', 'amber', 'rose', 'violet', 'slate', 'white']
            .map((id) => `settings.icons.badgeColor.${id}`),
        ...[0, 1200, 1600, 1920, 2240].map((width) => `settings.width.preset.${width}`),
        ...['synced', 'syncing', 'pending', 'conflict', 'error', 'idle']
            .map((status) => `settings.data.status.${status}`)
    ];
    const missing = dynamicKeys.filter((key) => !zh.entries.has(key) || !en.entries.has(key));
    assert.deepEqual(missing, []);
});

test('translate lazy-loads English, switches languages, interpolates params, and falls back to the key', async () => {
    const previous = getLanguage();
    try {
        setLanguage('zh');
        assert.equal(
            translate('webmaster.readOnlyAction', undefined, { action: translate('actions.saveSettings') }),
            '站长模式：需要验证站长密码后才能保存设置'
        );
        await ensureLanguageLoaded('en');
        setLanguage('en');
        assert.equal(getLanguage(), 'en');
        assert.equal(
            translate('webmaster.readOnlyAction', undefined, { action: translate('actions.saveSettings') }),
            'Webmaster mode: verify the webmaster password to save settings'
        );
        assert.equal(translate('syncConflict.moreChanges', 'en', { count: 3 }), '...and 3 more changes');
        assert.equal(translate('missing.key', 'en'), 'missing.key');
    } finally {
        setLanguage(previous);
    }
});
