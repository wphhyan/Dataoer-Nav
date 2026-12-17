import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { default: worker } = await loadTsModule('worker/index.ts');

const createMockKv = (initialEntries = {}) => {
    const store = new Map(Object.entries(initialEntries));
    return {
        async get(key, type) {
            if (!store.has(key)) return null;
            const entry = store.get(key);
            return type === 'json' ? JSON.parse(entry.value) : entry.value;
        },
        async put(key, value, options = {}) {
            store.set(key, { value: String(value), metadata: options.metadata ?? null });
        },
        async delete(key) {
            store.delete(key);
        },
        async list({ prefix = '' } = {}) {
            const keys = [];
            for (const [name, entry] of store.entries()) {
                if (name.startsWith(prefix)) keys.push({ name, metadata: entry.metadata });
            }
            return { keys, list_complete: true };
        },
    };
};

const mockCtx = {
    waitUntil() {},
    passThroughOnException() {},
};

const makeEnv = ({ seed, siteMode = 'personal' } = {}) => {
    const data = {
        links: [
            {
                id: 'pub',
                title: 'Public Dev',
                url: 'https://public.example.com',
                categoryId: 'root',
                description: 'Public description',
                note: 'private personal note',
                tags: ['dev', 'React'],
                createdAt: 1,
            },
            {
                id: 'child',
                title: 'Child Link',
                url: 'https://child.example.com',
                categoryId: 'child',
                tags: ['dev'],
                createdAt: 2,
            },
            {
                id: 'hidden-link',
                title: 'Hidden Link',
                url: 'https://hidden.example.com',
                categoryId: 'root',
                hidden: true,
                createdAt: 3,
            },
            {
                id: 'secret',
                title: 'Secret Link',
                url: 'https://secret.example.com',
                categoryId: 'secret',
                createdAt: 4,
            },
        ],
        categories: [
            { id: 'root', name: 'Root', icon: 'Folder' },
            { id: 'child', name: 'Child', icon: 'File', parentId: 'root' },
            { id: 'secret', name: 'Secret', icon: 'Lock', hidden: true },
            { id: 'secret-child', name: 'Secret Child', icon: 'Lock', parentId: 'secret' },
        ],
        searchConfig: { searchMode: 'internal' },
        siteSettings: {
            title: 'Example Nav',
            navTitle: 'Example',
            siteMode,
            language: 'en',
            widgets: {
                note: { enabled: true, text: 'private widget note' },
                weather: { enabled: true, latitude: 31.2, longitude: 121.5 },
            },
            workspaces: [{ id: 'work', name: 'Private workspace', categoryIds: ['root'] }],
        },
        privateVault: 'encrypted-private-vault',
        aiConfig: { provider: 'openai', apiKey: 'sk-private', baseUrl: 'https://api.example.com/v1', model: 'm' },
        meta: { updatedAt: 10, deviceId: 'private-device', browser: 'TestBrowser', os: 'TestOS', version: 7 },
        ...seed,
    };
    const kv = createMockKv({ 'ynav:data:v1': { value: JSON.stringify(data) } });
    return {
        kv,
        env: {
            YNAV_WORKER_KV: kv,
            ASSETS: { async fetch() { return new Response('ok'); } },
            SYNC_PASSWORD: 'sync-pass',
            VIEW_PASSWORD: '',
        },
    };
};

const passwordHeaders = {
    'Content-Type': 'application/json',
    'X-Sync-Password': 'sync-pass',
};

test('API tokens are hashed, password-managed, scoped and cannot access privileged proxy endpoints', async () => {
    const { env, kv } = makeEnv();

    const anonList = await worker.fetch(
        new Request('https://nav.example.com/api/v1/tokens'),
        env,
        mockCtx
    );
    assert.equal(anonList.status, 401);

    const readRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/tokens', {
            method: 'POST',
            headers: passwordHeaders,
            body: JSON.stringify({ name: 'Reader', scopes: ['read'] }),
        }),
        env,
        mockCtx
    );
    assert.equal(readRes.status, 201);
    const readBody = await readRes.json();
    assert.match(readBody.token, /^ynav_/);
    assert.equal(readBody.record.hash, undefined);
    assert.deepEqual(readBody.record.scopes, ['read']);

    const stored = await kv.get('ynav:api-tokens:v1');
    assert.equal(stored.includes(readBody.token), false);
    assert.equal(stored.includes('hash'), true);

    const tokenList = await worker.fetch(
        new Request('https://nav.example.com/api/v1/tokens', {
            headers: { Authorization: `Bearer ${readBody.token}` },
        }),
        env,
        mockCtx
    );
    assert.equal(tokenList.status, 401);

    const feedRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/feed?tag=dev&limit=10', {
            headers: { Authorization: `Bearer ${readBody.token}` },
        }),
        env,
        mockCtx
    );
    assert.equal(feedRes.status, 200);
    const feed = await feedRes.json();
    assert.deepEqual(feed.links.map(link => link.id), ['pub', 'child']);
    assert.equal(feed.site.widgets, undefined);
    assert.equal(feed.site.workspaces, undefined);
    assert.equal(feed.meta.deviceId, '');
    assert.equal(JSON.stringify(feed).includes('encrypted-private-vault'), false);
    assert.equal(JSON.stringify(feed).includes('sk-private'), false);

    const writeAttempt = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${readBody.token}` },
            body: JSON.stringify({
                data: { links: [], categories: [], meta: { updatedAt: 1, deviceId: '', version: 7 } },
                expectedVersion: 7,
            }),
        }),
        env,
        mockCtx
    );
    assert.equal(writeAttempt.status, 401);

    const writeRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/tokens', {
            method: 'POST',
            headers: passwordHeaders,
            body: JSON.stringify({ name: 'Writer', scopes: ['write'] }),
        }),
        env,
        mockCtx
    );
    const writeBody = await writeRes.json();
    assert.deepEqual(writeBody.record.scopes, ['write']);

    const tokenSyncGet = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            headers: { Authorization: `Bearer ${writeBody.token}` },
        }),
        env,
        mockCtx
    );
    assert.equal(tokenSyncGet.status, 401);

    const tokenBackups = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=backups', {
            headers: { Authorization: `Bearer ${writeBody.token}` },
        }),
        env,
        mockCtx
    );
    assert.equal(tokenBackups.status, 401);

    for (const endpoint of ['/api/v1/meta', '/api/v1/icon-library', '/api/v1/ai-proxy', '/api/v1/health-check']) {
        const res = await worker.fetch(
            new Request(`https://nav.example.com${endpoint}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${writeBody.token}` },
                body: JSON.stringify({ items: [], url: 'https://example.com' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 401, endpoint);
    }

    const syncRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${writeBody.token}` },
            body: JSON.stringify({
                data: { links: [], categories: [], meta: { updatedAt: 1, deviceId: '', version: 7 } },
                expectedVersion: 7,
            }),
        }),
        env,
        mockCtx
    );
    assert.equal(syncRes.status, 200);
    assert.equal((await syncRes.json()).data.meta.version, 8);
});

test('read-only shares require password management, strip private data and stop working after revoke', async () => {
    const { env } = makeEnv();

    const anonList = await worker.fetch(
        new Request('https://nav.example.com/api/v1/shares'),
        env,
        mockCtx
    );
    assert.equal(anonList.status, 401);

    const hiddenCategoryShare = await worker.fetch(
        new Request('https://nav.example.com/api/v1/shares', {
            method: 'POST',
            headers: passwordHeaders,
            body: JSON.stringify({ categoryId: 'secret-child', expiresInDays: 30 }),
        }),
        env,
        mockCtx
    );
    assert.equal(hiddenCategoryShare.status, 400);

    const createRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/shares', {
            method: 'POST',
            headers: passwordHeaders,
            body: JSON.stringify({ categoryId: 'root', expiresInDays: 0 }),
        }),
        env,
        mockCtx
    );
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.match(created.share.id, /^[A-Za-z0-9_-]{16,}$/);

    const publicRes = await worker.fetch(
        new Request(`https://nav.example.com/api/v1/share/${created.share.id}`),
        env,
        mockCtx
    );
    assert.equal(publicRes.status, 200);
    const shared = await publicRes.json();
    assert.deepEqual(shared.categories.map(category => category.id), ['root', 'child']);
    assert.deepEqual(shared.links.map(link => link.id), ['pub', 'child']);
    assert.equal(shared.links[0].note, undefined);
    assert.deepEqual(shared.site, {
        title: 'Example Nav',
        navTitle: 'Example',
        language: 'en',
    });
    assert.equal(JSON.stringify(shared).includes('private-device'), false);
    assert.equal(JSON.stringify(shared).includes('private widget note'), false);
    assert.equal(JSON.stringify(shared).includes('encrypted-private-vault'), false);
    assert.equal(JSON.stringify(shared).includes('sk-private'), false);

    const badEncoding = await worker.fetch(
        new Request('https://nav.example.com/api/v1/share/%E0%A4%A'),
        env,
        mockCtx
    );
    assert.equal(badEncoding.status, 400);

    const deleteRes = await worker.fetch(
        new Request(`https://nav.example.com/api/v1/shares?id=${created.share.id}`, {
            method: 'DELETE',
            headers: { 'X-Sync-Password': 'sync-pass' },
        }),
        env,
        mockCtx
    );
    assert.equal(deleteRes.status, 200);

    const revoked = await worker.fetch(
        new Request(`https://nav.example.com/api/v1/share/${created.share.id}`),
        env,
        mockCtx
    );
    assert.equal(revoked.status, 404);
});

test('JSON feed is public only for webmaster mode and supports tag/query filters', async () => {
    const personal = makeEnv({ siteMode: 'personal' });
    const personalRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/feed'),
        personal.env,
        mockCtx
    );
    assert.equal(personalRes.status, 401);

    const webmaster = makeEnv({ siteMode: 'webmaster' });
    const res = await worker.fetch(
        new Request('https://nav.example.com/api/feed?tag=dev&q=public&limit=1'),
        webmaster.env,
        mockCtx
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
    const payload = await res.json();
    assert.deepEqual(payload.links.map(link => link.id), ['pub']);
    assert.equal(payload.site.widgets, undefined);
    assert.equal(payload.meta.deviceId, '');
});
