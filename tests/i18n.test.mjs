import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './_helpers/loadTs.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const I18N_FILE = path.join(REPO_ROOT, 'src/i18n/index.ts');
const CJK_RE = /[\u4e00-\u9fff]/;

const { translate, setLanguage, getLanguage } = await loadTsModule('src/i18n/index.ts');

const readMessages = () => {
    const source = fs.readFileSync(I18N_FILE, 'utf8');
    const entries = new Map();
    const duplicates = [];
    const entryRe = /'([^']+)':\s*\{\s*zh:\s*'((?:[^'\\]|\\.)*)',\s*en:\s*'((?:[^'\\]|\\.)*)'\s*\}/g;
    let match;
    while ((match = entryRe.exec(source))) {
        const [, key, zh, en] = match;
        if (entries.has(key)) duplicates.push(key);
        entries.set(key, { zh, en });
    }
    return { entries, duplicates };
};

const walkSourceFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walkSourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
});

test('message table has unique keys, populated zh/en values, and no Chinese in English copy', () => {
    const { entries, duplicates } = readMessages();
    assert.ok(entries.size > 700, `expected a populated message table, got ${entries.size}`);
    assert.deepEqual(duplicates, []);

    const broken = [];
    for (const [key, value] of entries) {
        if (!value.zh.trim() || !value.en.trim() || CJK_RE.test(value.en)) {
            broken.push(key);
        }
    }
    assert.deepEqual(broken, []);
});

test('all static t()/translate() keys referenced in src exist in the message table', () => {
    const { entries } = readMessages();
    const missing = new Set();
    for (const file of walkSourceFiles(path.join(REPO_ROOT, 'src'))) {
        if (file === I18N_FILE) continue;
        const source = fs.readFileSync(file, 'utf8');
        for (const match of source.matchAll(/(?:\bt|translate)\(\s*'([^']+)'/g)) {
            if (!entries.has(match[1])) missing.add(match[1]);
        }
    }
    assert.deepEqual([...missing], []);
});

test('dynamic settings keys resolve in both languages', () => {
    const { entries } = readMessages();
    const dynamicKeys = [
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
    const missing = dynamicKeys.filter((key) => !entries.has(key));
    assert.deepEqual(missing, []);
});

test('translate switches languages, interpolates params, and falls back to the key', () => {
    const previous = getLanguage();
    try {
        setLanguage('zh');
        assert.equal(
            translate('webmaster.readOnlyAction', undefined, { action: translate('actions.saveSettings') }),
            '站长模式：需要验证站长密码后才能保存设置'
        );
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
