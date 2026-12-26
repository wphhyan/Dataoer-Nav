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
            if (type === 'json') {
                return JSON.parse(entry.value);
            }
            return entry.value;
        },
        async put(key, value, options = {}) {
            store.set(key, {
                value: String(value),
                metadata: options.metadata ?? null,
            });
        },
        async delete(key) {
            store.delete(key);
        },
        async list({ prefix = '' } = {}) {
            const keys = [];
            for (const [name, entry] of store.entries()) {
                if (name.startsWith(prefix)) {
                    keys.push({ name, metadata: entry.metadata });
                }
            }
            return { keys, list_complete: true };
        },
    };
};

const createMockAssets = (routes = {}) => ({
    async fetch(request) {
        const url = new URL(request.url);
        if (Object.prototype.hasOwnProperty.call(routes, url.pathname)) {
            const entry = routes[url.pathname];
            return new Response(entry.body ?? 'ok', {
                status: entry.status ?? 200,
                headers: entry.headers ?? { 'Content-Type': 'text/html; charset=utf-8' },
            });
        }
        // Simulate static asset miss carrying immutable header to verify Worker strips it on 404
        return new Response('Not Found', {
            status: 404,
            headers: {
                'Cache-Control': 'public, max-age=31536000, immutable',
            },
        });
    },
});

const mockCtx = {
    waitUntil() {},
    passThroughOnException() {},
};

const makeEnv = ({ kvEntries = {}, assets = {}, syncPassword = 'sync-pass', viewPassword = 'view-pass' } = {}) => ({
    YNAV_WORKER_KV: createMockKv(kvEntries),
    ASSETS: createMockAssets({
        '/index.html': { body: '<html><body>SPA</body></html>', status: 200 },
        ...assets,
    }),
    SYNC_PASSWORD: syncPassword,
    VIEW_PASSWORD: viewPassword,
});

const withMockFetch = async (fetchImpl, fn) => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
        return await fn();
    } finally {
        globalThis.fetch = originalFetch;
    }
};

test('sync retries with the same device and mutation ID acknowledge the committed snapshot without another version increment', async () => {
    const env = makeEnv();
    const initial = { links: [], categories: [], meta: { updatedAt: 1, deviceId: 'device-a', version: 0, mutationId: 'mutation-one' } };
    const push = (data, expectedVersion) => worker.fetch(new Request('https://nav.example.com/api/v1/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' },
        body: JSON.stringify({ data, expectedVersion }),
    }), env, mockCtx);
    const saved = await (await push(initial, 0)).json();
    assert.equal(saved.data.meta.version, 1);
    const replay = await push(initial, 0);
    assert.equal(replay.status, 200);
    assert.deepEqual((await replay.json()).data, saved.data);
    const other = { ...initial, meta: { ...initial.meta, deviceId: 'device-b', mutationId: 'mutation-two' } };
    assert.equal((await (await push(other, 1)).json()).data.meta.version, 2);
    const stale = await push(initial, 0);
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).data.meta.version, 2);
});

test('two devices editing concurrently detect version conflicts and preserve both edits after merge', async () => {
    const baseCategory = [{ id: 'dev', name: 'Dev', icon: 'Code' }];
    const baseLink = { id: 'l0', title: 'Base', url: 'https://base.example', categoryId: 'dev', createdAt: 1 };
    const env = makeEnv();
    const post = (url, body) => worker.fetch(new Request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' },
        body: JSON.stringify(body),
    }), env, mockCtx);

    const v1 = await (await post('https://nav.example.com/api/v1/sync', {
        data: { links: [baseLink], categories: baseCategory, meta: { updatedAt: 1, deviceId: 'device-a', version: 0, mutationId: 'm1' } },
        expectedVersion: 0,
    })).json();
    assert.equal(v1.data.meta.version, 1);

    // Device A and Device B both start from v1 and push concurrently
    const linkA = { id: 'la', title: 'From A', url: 'https://a.example', categoryId: 'dev', createdAt: 2 };
    const linkB = { id: 'lb', title: 'From B', url: 'https://b.example', categoryId: 'dev', createdAt: 3 };

    const pushA = await post('https://nav.example.com/api/v1/sync', {
        data: { links: [baseLink, linkA], categories: baseCategory, meta: { updatedAt: 2, deviceId: 'device-a', version: 1, mutationId: 'm2a' } },
        expectedVersion: 1,
    });
    assert.equal(pushA.status, 200);
    assert.equal((await pushA.json()).data.meta.version, 2);

    const pushB = await post('https://nav.example.com/api/v1/sync', {
        data: { links: [baseLink, linkB], categories: baseCategory, meta: { updatedAt: 3, deviceId: 'device-b', version: 1, mutationId: 'm2b' } },
        expectedVersion: 1,
    });
    assert.equal(pushB.status, 409);
    const conflictBody = await pushB.json();
    assert.equal(conflictBody.conflict, true);
    assert.equal(conflictBody.data.meta.version, 2);
    assert.equal(conflictBody.data.links.some(l => l.id === 'la'), true);

    // Device B merges both sides and pushes on top of v2
    const mergedPush = await post('https://nav.example.com/api/v1/sync', {
        data: { links: [baseLink, linkA, linkB], categories: baseCategory, meta: { updatedAt: 4, deviceId: 'device-b', version: 2, mutationId: 'm3b' } },
        expectedVersion: 2,
    });
    assert.equal(mergedPush.status, 200);
    const mergedBody = await mergedPush.json();
    assert.equal(mergedBody.data.meta.version, 3);
    assert.deepEqual(mergedBody.data.links.map(l => l.id), ['l0', 'la', 'lb']);
});

test('backup restore increments version, clears mutationId, saves rollback point, and blocks stale offline retries', async () => {
    const categories = [{ id: 'dev', name: 'Dev', icon: 'Code' }];
    const linkV1 = { id: 'v1', title: 'V1', url: 'https://v1.example', categoryId: 'dev', createdAt: 1 };
    const linkV2 = { id: 'v2', title: 'V2', url: 'https://v2.example', categoryId: 'dev', createdAt: 2 };
    const env = makeEnv();
    const post = (url, body) => worker.fetch(new Request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' },
        body: JSON.stringify(body),
    }), env, mockCtx);

    // Save v1 and back it up
    const resV1 = await (await post('https://nav.example.com/api/v1/sync', {
        data: { links: [linkV1], categories, meta: { updatedAt: 10, deviceId: 'device-a', version: 0, mutationId: 'mut-v1' } },
        expectedVersion: 0,
    })).json();
    assert.equal(resV1.data.meta.version, 1);

    const backupRes = await (await post('https://nav.example.com/api/v1/sync?action=backup', {
        data: resV1.data,
    })).json();
    assert.equal(backupRes.success, true);
    const backupKey = backupRes.backupKey;

    // Device B rapidly advances to v2
    const resV2 = await (await post('https://nav.example.com/api/v1/sync', {
        data: { links: [linkV1, linkV2], categories, meta: { updatedAt: 20, deviceId: 'device-b', version: 1, mutationId: 'mut-v2' } },
        expectedVersion: 1,
    })).json();
    assert.equal(resV2.data.meta.version, 2);

    // Device A restores the v1 backup -> creates rollback point of v2, advances to v3, clears mutationId
    const restoreRes = await (await post('https://nav.example.com/api/v1/sync?action=restore', {
        backupKey,
        deviceId: 'device-a',
        expectedVersion: 2,
    })).json();
    assert.equal(restoreRes.success, true);
    assert.equal(restoreRes.data.meta.version, 3);
    assert.equal(restoreRes.data.meta.mutationId, undefined);
    assert.equal(typeof restoreRes.rollbackKey, 'string');
    assert.deepEqual(restoreRes.data.links.map(l => l.id), ['v1']);

    // Device B retries with stale expectedVersion 2 and old mutationId -> MUST conflict (409), not replay or overwrite
    const staleRetry = await post('https://nav.example.com/api/v1/sync', {
        data: { links: [linkV1, linkV2], categories, meta: { updatedAt: 30, deviceId: 'device-b', version: 2, mutationId: 'mut-v2' } },
        expectedVersion: 2,
    });
    assert.equal(staleRetry.status, 409);
    const staleBody = await staleRetry.json();
    assert.equal(staleBody.conflict, true);
    assert.equal(staleBody.data.meta.version, 3);
    assert.deepEqual(staleBody.data.links.map(l => l.id), ['v1']);
});

test('restore backup rejects corrupted shape and enforces expectedVersion conflict protection', async () => {
    const categories = [{ id: 'dev', name: 'Dev', icon: 'Code' }];
    const current = {
        links: [{ id: 'v2', title: 'Current', url: 'https://v2.example', categoryId: 'dev', createdAt: 2 }],
        categories,
        meta: { updatedAt: 20, deviceId: 'device-b', version: 5 },
    };
    const validBackup = {
        links: [{ id: 'v1', title: 'Backup', url: 'https://v1.example', categoryId: 'dev', createdAt: 1 }],
        categories,
        meta: { updatedAt: 10, deviceId: 'device-a', version: 4 },
    };
    const brokenBackup = {
        links: [{ id: '', url: 123 }],
        categories: 'not-an-array',
    };

    const env = makeEnv({
        kvEntries: {
            'ynav:data:v1': { value: JSON.stringify(current) },
            'ynav:backup:v1:2026-12-22T10-00-00Z': { value: JSON.stringify(validBackup) },
            'ynav:backup:v1:2026-12-22T09-00-00Z': { value: JSON.stringify(brokenBackup) },
        },
    });
    const postRestore = (body) => worker.fetch(new Request('https://nav.example.com/api/v1/sync?action=restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' },
        body: JSON.stringify(body),
    }), env, mockCtx);

    // Corrupted backup must be rejected with 400 and leave main data intact
    const badRes = await postRestore({ backupKey: 'ynav:backup:v1:2026-12-22T09-00-00Z', deviceId: 'device-a' });
    assert.equal(badRes.status, 400);
    const badBody = await badRes.json();
    assert.equal(badBody.success, false);
    assert.match(badBody.error, /备份数据格式无效/);

    for (const bypass of [{}, { force: true }, { force: true, expectedVersion: 4 }]) {
        const response = await postRestore({
            backupKey: 'ynav:backup:v1:2026-12-22T10-00-00Z',
            deviceId: 'device-a',
            ...bypass,
        });
        assert.equal(response.status, 409);
        assert.equal((await response.json()).currentVersion, 5);
    }

    // Stale expectedVersion must return 409 conflict without overwriting cloud data
    const conflictRes = await postRestore({
        backupKey: 'ynav:backup:v1:2026-12-22T10-00-00Z',
        deviceId: 'device-a',
        expectedVersion: 4,
    });
    assert.equal(conflictRes.status, 409);
    const conflictBody = await conflictRes.json();
    assert.equal(conflictBody.conflict, true);
    assert.equal(conflictBody.currentVersion, 5);
    assert.equal(conflictBody.lastUpdatedBy?.deviceId, 'device-b');
    assert.equal(conflictBody.data.meta.version, 5);

    // Matching expectedVersion succeeds and advances version to 6
    const okRes = await postRestore({
        backupKey: 'ynav:backup:v1:2026-12-22T10-00-00Z',
        deviceId: 'device-a',
        expectedVersion: 5,
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.success, true);
    assert.equal(okBody.data.meta.version, 6);
    assert.deepEqual(okBody.data.links.map(l => l.id), ['v1']);
});

test('sync API enforces authentication, whoami flags, and optimistic version conflict', async () => {
    const seed = {
        links: [{ id: 'l1', title: 'GitHub', url: 'https://github.com', categoryId: 'dev', createdAt: 1 }],
        categories: [{ id: 'dev', name: 'Dev', icon: 'Code' }],
        siteSettings: { siteMode: 'webmaster' },
        meta: { updatedAt: 1, deviceId: 'dev-1', version: 5 },
    };
    const env = makeEnv({
        kvEntries: { 'ynav:data:v1': { value: JSON.stringify(seed) } },
    });

    // whoami matrix: unauthenticated, wrong pass, view pass, sync pass
    const whoAnon = await worker.fetch(new Request('https://nav.example.com/api/v1/sync?action=whoami'), env, mockCtx);
    assert.deepEqual(await whoAnon.json(), {
        success: true,
        apiVersion: 'v1',
        passwordRequired: true,
        canWrite: false,
        viewPasswordRequired: true,
        canView: false,
    });

    const whoWrong = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=whoami', {
            headers: { 'X-Sync-Password': 'wrong', 'X-View-Password': 'wrong' },
        }),
        env,
        mockCtx
    );
    assert.equal((await whoWrong.json()).canWrite, false);

    const whoView = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=whoami', {
            headers: { 'X-View-Password': 'view-pass' },
        }),
        env,
        mockCtx
    );
    assert.deepEqual(await whoView.json(), {
        success: true,
        apiVersion: 'v1',
        passwordRequired: true,
        canWrite: false,
        viewPasswordRequired: true,
        canView: true,
    });

    const whoSync = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=whoami', {
            headers: { 'X-Sync-Password': 'sync-pass' },
        }),
        env,
        mockCtx
    );
    const whoSyncBody = await whoSync.json();
    assert.equal(whoSyncBody.canWrite, true);
    assert.equal(whoSyncBody.canView, true);

    // Unauthenticated POST & backups list must return 401
    const unauthPost = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: seed }),
        }),
        env,
        mockCtx
    );
    assert.equal(unauthPost.status, 401);

    const unauthBackups = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=backups'),
        env,
        mockCtx
    );
    assert.equal(unauthBackups.status, 401);

    // Authenticated POST with matching expectedVersion increments version
    const okPost = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Sync-Password': 'sync-pass',
            },
            body: JSON.stringify({ data: seed, expectedVersion: 5 }),
        }),
        env,
        mockCtx
    );
    assert.equal(okPost.status, 200);
    const okPostJson = await okPost.json();
    assert.equal(okPostJson.data.meta.version, 6);

    // Stale expectedVersion returns 409 conflict
    const stalePost = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Sync-Password': 'sync-pass',
            },
            body: JSON.stringify({ data: seed, expectedVersion: 5 }),
        }),
        env,
        mockCtx
    );
    assert.equal(stalePost.status, 409);
    const staleJson = await stalePost.json();
    assert.equal(staleJson.conflict, true);
    assert.equal(staleJson.data.meta.version, 6);
});

test('sync GET recursively hides hidden category descendants, prevents cycle hang, and strips secrets', async () => {
    const webmasterData = {
        categories: [
            { id: 'visible-root', name: 'Visible', icon: 'Globe' },
            { id: 'hidden-root', name: 'Hidden', icon: 'Lock', hidden: true },
            { id: 'child-of-hidden', name: 'Child', icon: 'File', parentId: 'hidden-root' },
            { id: 'grandchild-of-hidden', name: 'Grandchild', icon: 'File', parentId: 'child-of-hidden' },
            { id: 'cycle-a', name: 'Cycle A', icon: 'Repeat', parentId: 'cycle-b' },
            { id: 'cycle-b', name: 'Cycle B', icon: 'Repeat', parentId: 'cycle-a' },
        ],
        links: [
            { id: 'pub-1', title: 'Public', url: 'https://example.com', categoryId: 'visible-root', createdAt: 1 },
            { id: 'priv-link', title: 'Hidden Link', url: 'https://secret.example.com', categoryId: 'visible-root', hidden: true, createdAt: 1 },
            { id: 'child-link', title: 'Child Link', url: 'https://c.example.com', categoryId: 'child-of-hidden', createdAt: 1 },
            { id: 'grand-link', title: 'Grand Link', url: 'https://g.example.com', categoryId: 'grandchild-of-hidden', createdAt: 1 },
            { id: 'cycle-link', title: 'Cycle Link', url: 'https://cycle.example.com', categoryId: 'cycle-a', createdAt: 1 },
        ],
        siteSettings: { siteMode: 'webmaster' },
        privateVault: 'encrypted-vault-blob',
        aiConfig: { provider: 'openai', apiKey: 'sk-secret', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
        meta: { updatedAt: 1, deviceId: 'd1', version: 1 },
    };

    const env = makeEnv({
        kvEntries: { 'ynav:data:v1': { value: JSON.stringify(webmasterData) } },
    });

    // Public visitor: recursively filtered and secrets stripped
    const anonRes = await worker.fetch(new Request('https://nav.example.com/api/v1/sync'), env, mockCtx);
    assert.equal(anonRes.status, 200);
    const anonJson = await anonRes.json();
    assert.deepEqual(anonJson.data.categories.map(c => c.id), ['visible-root', 'cycle-a', 'cycle-b']);
    assert.deepEqual(anonJson.data.links.map(l => l.id), ['pub-1', 'cycle-link']);
    assert.equal(anonJson.data.privateVault, undefined);
    assert.equal(anonJson.data.aiConfig, undefined);

    // View password holder: sees hidden items, still stripped of privateVault and aiConfig
    const viewRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            headers: { 'X-View-Password': 'view-pass' },
        }),
        env,
        mockCtx
    );
    const viewJson = await viewRes.json();
    assert.equal(viewJson.data.categories.length, 6);
    assert.equal(viewJson.data.links.length, 5);
    assert.equal(viewJson.data.privateVault, undefined);
    assert.equal(viewJson.data.aiConfig, undefined);

    // Sync password holder: receives full data
    const syncRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            headers: { 'X-Sync-Password': 'sync-pass' },
        }),
        env,
        mockCtx
    );
    const syncJson = await syncRes.json();
    assert.equal(syncJson.data.privateVault, 'encrypted-vault-blob');
    assert.equal(syncJson.data.aiConfig.apiKey, 'sk-secret');

    // Personal mode denies unauthenticated GET
    const personalEnv = makeEnv({
        kvEntries: {
            'ynav:data:v1': {
                value: JSON.stringify({
                    ...webmasterData,
                    siteSettings: { siteMode: 'personal' },
                }),
            },
        },
    });
    const personalAnon = await worker.fetch(new Request('https://nav.example.com/api/v1/sync'), personalEnv, mockCtx);
    assert.equal(personalAnon.status, 401);
});

test('sync API fails closed without configured password, keeps localhost dev bypass, and never leaks secrets or device info', async () => {
    const seed = {
        links: [{ id: 'l1', title: 'GitHub', url: 'https://github.com', categoryId: 'dev', createdAt: 1 }],
        categories: [{ id: 'dev', name: 'Dev', icon: 'Code' }],
        siteSettings: { siteMode: 'webmaster' },
        privateVault: 'encrypted-vault-blob',
        aiConfig: { provider: 'openai', apiKey: 'sk-secret', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
        meta: { updatedAt: 1, deviceId: 'dev-1', version: 5, browser: 'Chrome', os: 'macOS' },
    };
    const env = makeEnv({
        kvEntries: { 'ynav:data:v1': { value: JSON.stringify(seed) } },
        syncPassword: '',
    });

    // whoami: password not configured -> write disabled on production hosts
    const who = await worker.fetch(new Request('https://nav.example.com/api/v1/sync?action=whoami'), env, mockCtx);
    const whoJson = await who.json();
    assert.equal(whoJson.passwordRequired, false);
    assert.equal(whoJson.canWrite, false);
    assert.equal(whoJson.canView, false);

    // Production host: POST must be rejected when no password is configured
    const post = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: seed, expectedVersion: 5 }),
        }),
        env,
        mockCtx
    );
    assert.equal(post.status, 401);

    // Webmaster public GET still works, but strips secrets and device metadata
    const pub = await worker.fetch(new Request('https://nav.example.com/api/v1/sync'), env, mockCtx);
    assert.equal(pub.status, 200);
    const pubJson = await pub.json();
    assert.equal(pubJson.data.aiConfig, undefined);
    assert.equal(pubJson.data.privateVault, undefined);
    assert.equal(pubJson.data.meta.version, 5);
    assert.equal(pubJson.data.meta.deviceId, '');
    assert.equal(pubJson.data.meta.browser, undefined);
    assert.equal(pubJson.data.meta.os, undefined);
    assert.equal(pub.headers.get('Access-Control-Allow-Origin'), null);

    // View-password holder also receives sanitized meta only
    const viewEnv = makeEnv({
        kvEntries: { 'ynav:data:v1': { value: JSON.stringify(seed) } },
        syncPassword: '',
    });
    const viewRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', { headers: { 'X-View-Password': 'view-pass' } }),
        viewEnv,
        mockCtx
    );
    const viewJson = await viewRes.json();
    assert.equal(viewJson.data.aiConfig, undefined);
    assert.equal(viewJson.data.privateVault, undefined);
    assert.equal(viewJson.data.meta.deviceId, '');
    assert.equal(viewJson.data.meta.browser, undefined);

    // Local dev host keeps the no-password write bypass
    const devPost = await worker.fetch(
        new Request('http://localhost:8787/api/v1/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ data: seed, expectedVersion: 5 }),
        }),
        env,
        mockCtx
    );
    assert.equal(devPost.status, 200);

    // Missing / stale expectedVersion must not overwrite a v5 cloud
    const zeroVersion = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' },
            body: JSON.stringify({ data: seed, expectedVersion: 0 }),
        }),
        makeEnv({ kvEntries: { 'ynav:data:v1': { value: JSON.stringify(seed) } } }),
        mockCtx
    );
    assert.equal(zeroVersion.status, 409);

    // Missing expectedVersion is also a conflict; explicit force is the only bypass
    const seededEnv = makeEnv({
        kvEntries: { 'ynav:data:v1': { value: JSON.stringify(seed) } },
    });
    const missingVersion = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' },
            body: JSON.stringify({ data: seed }),
        }),
        seededEnv,
        mockCtx
    );
    assert.equal(missingVersion.status, 409);

    const forcedPost = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' },
            body: JSON.stringify({ data: seed, force: true }),
        }),
        seededEnv,
        mockCtx
    );
    assert.equal(forcedPost.status, 200);
    assert.equal((await forcedPost.json()).data.meta.version, 6);

    // Empty cloud with no auth is 401 (drives unlock screen); auth/localhost can read null
    const emptyProtectedEnv = makeEnv();
    const emptyAnon = await worker.fetch(new Request('https://nav.example.com/api/v1/sync'), emptyProtectedEnv, mockCtx);
    assert.equal(emptyAnon.status, 401);
    const emptyAuth = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            headers: { 'X-Sync-Password': 'sync-pass' },
        }),
        emptyProtectedEnv,
        mockCtx
    );
    assert.equal(emptyAuth.status, 200);
    assert.equal((await emptyAuth.json()).data, null);
    const emptyProdNoPasswordEnv = makeEnv({ syncPassword: '' });
    const emptyProdNoPassword = await worker.fetch(new Request('https://nav.example.com/api/v1/sync'), emptyProdNoPasswordEnv, mockCtx);
    assert.equal(emptyProdNoPassword.status, 401);
    const emptyLocalDev = await worker.fetch(new Request('http://localhost:8787/api/v1/sync'), emptyProdNoPasswordEnv, mockCtx);
    assert.equal(emptyLocalDev.status, 200);

    // OPTIONS no longer advertises wildcard CORS
    const optionsRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', { method: 'OPTIONS' }),
        env,
        mockCtx
    );
    assert.equal(optionsRes.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(optionsRes.status, 204);
});

test('AI proxy enforces same-origin auth, blocks SSRF targets, filters headers, and guards redirects', async () => {
    const env = makeEnv();

    // GET -> 405 Allow: POST, no wildcard CORS
    const getRes = await worker.fetch(new Request('https://nav.example.com/api/v1/ai-proxy'), env, mockCtx);
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.get('Allow'), 'POST');
    assert.equal(getRes.headers.get('Access-Control-Allow-Origin'), null);

    // Missing or invalid sync password -> 401 PROXY_AUTH_REQUIRED
    for (const headers of [{}, { 'X-Sync-Password': 'bad' }]) {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/ai-proxy', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...headers },
                body: JSON.stringify({ url: 'https://api.openai.com/v1/models', method: 'GET' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 401);
        assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
        assert.equal((await res.json()).code, 'PROXY_AUTH_REQUIRED');
    }

    // SSRF targets must be rejected before calling upstream fetch
    const blockedUrls = [
        'http://api.openai.com/v1/models',
        'https://localhost/v1',
        'https://127.0.0.1/v1',
        'https://192.168.3.8:3425/v1',
        'https://10.0.0.1/v1',
        'https://172.16.0.1/v1',
        'https://169.254.169.254/latest/meta-data',
        'https://100.64.0.1/v1',
        'https://[::1]/v1',
        'https://metadata.google.internal/',
        'https://service.local/v1',
        'https://user:pass@api.example.com/v1',
        'https://intranet/v1',
    ];

    let upstreamCalls = 0;
    await withMockFetch(async () => {
        upstreamCalls++;
        return new Response('{}', { status: 200 });
    }, async () => {
        for (const target of blockedUrls) {
            const res = await worker.fetch(
                new Request('https://nav.example.com/api/v1/ai-proxy', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Sync-Password': 'sync-pass',
                    },
                    body: JSON.stringify({ url: target, method: 'GET' }),
                }),
                env,
                mockCtx
            );
            assert.equal(res.status, 400, `expected 400 for ${target}`);
            assert.equal((await res.json()).code, 'INVALID_TARGET');
        }
        assert.equal(upstreamCalls, 0);
    });

    // Header whitelist + valid forwarding
    let capturedInit = null;
    await withMockFetch(async (_url, init) => {
        capturedInit = init;
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o' }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        });
    }, async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/ai-proxy', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({
                    url: 'https://slb.apikey.fan/v1/models',
                    method: 'GET',
                    headers: {
                        Authorization: 'Bearer sk-123',
                        'Content-Type': 'application/json',
                        Cookie: 'session=stolen',
                        'X-Evil-Header': 'bad',
                    },
                }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.proxyError, false);
        assert.equal(json.status, 200);
        assert.match(json.body, /gpt-4o/);

        const sentHeaders = new Headers(capturedInit.headers);
        assert.equal(sentHeaders.get('authorization'), 'Bearer sk-123');
        assert.equal(sentHeaders.get('content-type'), 'application/json');
        assert.equal(sentHeaders.get('accept'), 'application/json');
        assert.equal(sentHeaders.get('cookie'), null);
        assert.equal(sentHeaders.get('x-evil-header'), null);
    });

    // Redirect to private IP must be blocked after hop 0
    let redirectHopCalls = 0;
    await withMockFetch(async () => {
        redirectHopCalls++;
        return new Response(null, {
            status: 302,
            headers: { Location: 'http://169.254.169.254/latest/meta-data' },
        });
    }, async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/ai-proxy', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://api.example.com/v1/models', method: 'GET' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 502);
        assert.equal((await res.json()).code, 'INVALID_TARGET');
        assert.equal(redirectHopCalls, 1);
    });

    // More than 2 redirects -> 502 TOO_MANY_REDIRECTS
    await withMockFetch(async () => new Response(null, {
        status: 302,
        headers: { Location: 'https://api.example.com/next' },
    }), async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/ai-proxy', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://api.example.com/v1/models', method: 'GET' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 502);
        assert.equal((await res.json()).code, 'TOO_MANY_REDIRECTS');
    });

    // Single valid HTTPS 302 downgrades POST -> GET and succeeds
    const hopRequests = [];
    await withMockFetch(async (url, init) => {
        hopRequests.push({ url: String(url), method: init.method, body: init.body });
        if (hopRequests.length === 1) {
            return new Response(null, {
                status: 302,
                headers: { Location: 'https://cdn.example.com/final-models' },
            });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }, async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/ai-proxy', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({
                    url: 'https://api.example.com/v1/chat/completions',
                    method: 'POST',
                    body: '{"ping":true}',
                }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.proxyError, false);
        assert.equal(hopRequests.length, 2);
        assert.equal(hopRequests[0].method, 'POST');
        assert.equal(hopRequests[1].method, 'GET');
        assert.equal(hopRequests[1].body, undefined);
    });
});

test('Worker enforces exact API routes, non-cached asset 404s, SPA fallback, and favicon method/host guards', async () => {
    const env = makeEnv();

    // Unknown /api/* paths must not hit /api/sync or fall back to index.html
    for (const path of ['/api/sync-foo', '/api/unknown']) {
        const res = await worker.fetch(
            new Request(`https://nav.example.com${path}`, {
                headers: { Accept: 'text/html' },
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 404);
        assert.equal(res.headers.get('Cache-Control'), 'no-store');
    }

    // Missing /assets/* returns real 404 with Cache-Control: no-store even with Accept: text/html
    const missingAsset = await worker.fetch(
        new Request('https://nav.example.com/assets/stale-hash.js', {
            headers: { Accept: 'text/html' },
        }),
        env,
        mockCtx
    );
    assert.equal(missingAsset.status, 404);
    assert.equal(missingAsset.headers.get('Cache-Control'), 'no-store');

    // SPA navigation route falls back to index.html for text/html GET
    const spaRes = await worker.fetch(
        new Request('https://nav.example.com/settings', {
            headers: { Accept: 'text/html' },
        }),
        env,
        mockCtx
    );
    assert.equal(spaRes.status, 200);
    assert.match(await spaRes.text(), /SPA/);

    // Non-HTML request to missing route stays 404
    const jsonRes = await worker.fetch(
        new Request('https://nav.example.com/settings', {
            headers: { Accept: 'application/json' },
        }),
        env,
        mockCtx
    );
    assert.equal(jsonRes.status, 404);

    // Favicon route guards HTTP methods and invalid hostnames
    const postFavicon = await worker.fetch(
        new Request('https://nav.example.com/favicon/github.com', { method: 'POST' }),
        env,
        mockCtx
    );
    assert.equal(postFavicon.status, 405);
    assert.equal(postFavicon.headers.get('Allow'), 'GET, HEAD');

    const badHostFavicon = await worker.fetch(
        new Request('https://nav.example.com/favicon/localhost'),
        env,
        mockCtx
    );
    assert.equal(badHostFavicon.status, 404);
});

test('site metadata endpoint enforces method, auth, SSRF guards, HTML parsing, charset decoding, prefix limit, and non-HTML fallback', async () => {
    const env = makeEnv();

    // 1. Method guard (GET -> 405 Allow: POST)
    const getRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/meta', { method: 'GET' }),
        env,
        mockCtx
    );
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.get('Allow'), 'POST');

    // 2. Auth guard (no password / wrong password -> 401 META_AUTH_REQUIRED without wildcard CORS)
    for (const headers of [{ 'Content-Type': 'application/json' }, { 'Content-Type': 'application/json', 'X-Sync-Password': 'wrong' }]) {
        const unauthRes = await worker.fetch(
            new Request('https://nav.example.com/api/v1/meta', {
                method: 'POST',
                headers,
                body: JSON.stringify({ url: 'https://example.com' }),
            }),
            env,
            mockCtx
        );
        assert.equal(unauthRes.status, 401);
        assert.equal(unauthRes.headers.get('Access-Control-Allow-Origin'), null);
        const body = await unauthRes.json();
        assert.equal(body.code, 'META_AUTH_REQUIRED');
    }

    // 3. SSRF blocklist (loopback, RFC1918, link-local, IPv6, .local, and unsafe redirects)
    const ssrfTargets = [
        'http://127.0.0.1:8080',
        'http://192.168.3.8:3425/v1',
        'http://10.0.0.1/admin',
        'http://169.254.169.254/latest/meta-data',
        'http://[::1]:3000',
        'http://nas.local:5000',
        'ftp://example.com/file',
    ];
    for (const target of ssrfTargets) {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/meta', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: target }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 400, `expected 400 for SSRF target ${target}`);
        assert.equal((await res.json()).code, 'INVALID_TARGET');
    }

    await withMockFetch(async () => new Response(null, {
        status: 302,
        headers: { Location: 'http://192.168.1.1/login' },
    }), async () => {
        const redirectRes = await worker.fetch(
            new Request('https://nav.example.com/api/meta', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://public.example.com' }),
            }),
            env,
            mockCtx
        );
        assert.equal(redirectRes.status, 502);
        assert.equal((await redirectRes.json()).code, 'INVALID_TARGET');
    });

    // 4. Normal HTML extraction: entity decoding, out-of-order attributes, ignoring script fake titles, filtering private icons
    const sampleHtml = `<!doctype html><html><head>
        <script>const s = "<title>Fake Script Title</title>";</script>
        <title>GitHub &amp; Code &#x2605;</title>
        <meta content="Where developers build software &quot;together&quot;" name="description">
        <link href="/assets/logo.svg" type="image/svg+xml" rel="icon">
        <link sizes="180x180" rel="apple-touch-icon" href="https://cdn.example.com/apple.png">
        <link rel="icon" href="http://127.0.0.1/evil.png">
        <link rel="icon" href="/assets/logo.svg">
    </head><body><h1>Hello</h1></body></html>`;

    await withMockFetch(async () => new Response(sampleHtml, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }), async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/meta', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://github.com/explore' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.title, 'GitHub & Code ★');
        assert.equal(json.description, 'Where developers build software "together"');
        const urls = json.icons.map(i => i.url);
        assert.ok(urls.includes('/favicon/github.com'));
        assert.ok(urls.includes('https://github.com/assets/logo.svg'));
        assert.ok(urls.includes('https://cdn.example.com/apple.png'));
        assert.ok(urls.includes('https://github.com/favicon.ico'));
        assert.equal(urls.some(u => u.includes('127.0.0.1')), false);
        assert.equal(new Set(urls).size, urls.length);
    });

    // 4b. GBK charset decoding via <meta charset="gbk">
    const gbkHead = Buffer.from('<html><head><meta charset="gbk"><title>', 'ascii');
    const gbkZhongWen = Buffer.from([0xD6, 0xD0, 0xCE, 0xC4]); // "中文" in GBK
    const gbkTail = Buffer.from('</title></head><body></body></html>', 'ascii');
    const gbkBytes = Buffer.concat([gbkHead, gbkZhongWen, gbkTail]);
    await withMockFetch(async () => new Response(gbkBytes, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
    }), async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/meta', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://gbk.example.com' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.title, '中文');
    });

    // 5. Large HTML (> 128KB) streaming prefix truncation still parses <head>
    const largeHtml = `<html><head><title>Prefix Head Title</title><meta name="description" content="Prefix Desc"></head><body>${'x'.repeat(200 * 1024)}</body></html>`;
    await withMockFetch(async () => new Response(largeHtml, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
    }), async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/meta', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://large.example.com' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.title, 'Prefix Head Title');
        assert.equal(json.description, 'Prefix Desc');
    });

    // 6. Non-HTML response safely skips parsing and returns fallback icons
    await withMockFetch(async () => new Response(JSON.stringify({ hello: 'world' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    }), async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/meta', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://api.example.com/v1/info' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.title, '');
        assert.equal(json.description, '');
        assert.deepEqual(json.icons.map(i => i.url), ['/favicon/api.example.com', 'https://api.example.com/favicon.ico']);
    });
});

test('icon library proxy API validates auth, SSRF targets, redirects, JSON parsing, and valid payloads', async () => {
    const env = makeEnv();

    // 1. Method guard
    const methodRes = await worker.fetch(new Request('https://nav.example.com/api/v1/icon-library', { method: 'GET' }), env, mockCtx);
    assert.equal(methodRes.status, 405);

    // 2. Auth guard
    const noAuthRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/icon-library', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: 'https://cdn.example.com/icons.json' }),
        }),
        env,
        mockCtx
    );
    assert.equal(noAuthRes.status, 401);
    const noAuthJson = await noAuthRes.json();
    assert.equal(noAuthJson.code, 'ICON_LIBRARY_AUTH_REQUIRED');

    // 3. SSRF private/loopback guard
    for (const blockedUrl of [
        'http://192.168.1.10/icons.json',
        'http://127.0.0.1:8080/icons.json',
        'http://localhost/icons.json',
    ]) {
        const ssrfRes = await worker.fetch(
            new Request('https://nav.example.com/api/v1/icon-library', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: blockedUrl }),
            }),
            env,
            mockCtx
        );
        assert.equal(ssrfRes.status, 400);
        const ssrfJson = await ssrfRes.json();
        assert.equal(ssrfJson.code, 'INVALID_TARGET');
    }

    // 4. Valid public JSON payload
    await withMockFetch(async () => new Response(JSON.stringify({ icons: [{ name: 'nas', url: 'https://cdn.example.com/nas.png' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
    }), async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/icon-library', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://cdn.example.com/icons.json' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        assert.equal(json.finalUrl, 'https://cdn.example.com/icons.json');
        assert.equal(json.data.icons[0].name, 'nas');
    });

    // 5. Invalid JSON from upstream
    await withMockFetch(async () => new Response('<html>not json</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
    }), async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/icon-library', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://cdn.example.com/bad.json' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 422);
        const json = await res.json();
        assert.equal(json.code, 'INVALID_UPSTREAM_JSON');
    });

    // 6. Redirect to private IP blocked
    await withMockFetch(async () => new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1/secret.json' },
    }), async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/icon-library', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'sync-pass',
                },
                body: JSON.stringify({ url: 'https://cdn.example.com/redirect.json' }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 502);
        const json = await res.json();
        assert.equal(json.code, 'INVALID_TARGET');
    });
});

test('link health check enforces auth, SSRF guards, HEAD fallback, redirect tracking, and bounded concurrency', async () => {
    const env = makeEnv();
    const authHeaders = {
        'Content-Type': 'application/json',
        'X-Sync-Password': 'sync-pass',
    };

    // 1. method + auth guards
    const methodRes = await worker.fetch(new Request('https://nav.example.com/api/v1/health-check'), env, mockCtx);
    assert.equal(methodRes.status, 405);

    const anonRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/health-check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [] }),
        }),
        env,
        mockCtx
    );
    assert.equal(anonRes.status, 401);
    assert.equal((await anonRes.json()).code, 'HEALTH_AUTH_REQUIRED');

    const badBodyRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/health-check', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ urls: ['https://example.com'] }),
        }),
        env,
        mockCtx
    );
    assert.equal(badBodyRes.status, 400);

    const tooManyRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/health-check', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
                items: Array.from({ length: 21 }, (_, i) => ({ id: `l${i}`, url: `https://example.com/${i}` })),
            }),
        }),
        env,
        mockCtx
    );
    assert.equal(tooManyRes.status, 400);
    assert.equal((await tooManyRes.json()).code, 'TOO_MANY_ITEMS');

    // 2. probe result mapping
    const calls = [];
    const items = [
        { id: 'ok', url: 'https://ok.example.com' },
        { id: 'head405', url: 'https://head405.example.com/page' },
        { id: 'private', url: 'http://127.0.0.1/admin' },
        { id: 'redirect', url: 'https://redirect.example.com/start' },
        { id: 'redirectBlocked', url: 'https://redirect-blocked.example.com/start' },
        { id: 'auth', url: 'https://auth.example.com' },
        { id: 'dead', url: 'https://dead.example.com/missing' },
        { id: 'timeout', url: 'https://slow.example.com' },
        { id: 'broken', url: 'https://broken.example.com' },
        { id: 'not-url', url: 'ftp://example.com' },
    ];

    await withMockFetch(async (rawUrl, init = {}) => {
        const url = String(rawUrl);
        const method = init.method || 'GET';
        calls.push({ url, method });
        if (url.startsWith('https://ok.example.com')) {
            return new Response(null, { status: 200 });
        }
        if (url.startsWith('https://head405.example.com')) {
            return new Response(null, { status: method === 'HEAD' ? 405 : 200 });
        }
        if (url.startsWith('https://redirect.example.com/start')) {
            return new Response(null, { status: 301, headers: { Location: 'https://final.example.com/home' } });
        }
        if (url.startsWith('https://final.example.com/home')) {
            return new Response(null, { status: 200 });
        }
        if (url.startsWith('https://redirect-blocked.example.com')) {
            return new Response(null, { status: 302, headers: { Location: 'http://localhost/secret' } });
        }
        if (url.startsWith('https://auth.example.com')) {
            return new Response(null, { status: 403 });
        }
        if (url.startsWith('https://dead.example.com')) {
            return new Response(null, { status: 404 });
        }
        if (url.startsWith('https://slow.example.com')) {
            const abortError = new Error('aborted');
            abortError.name = 'AbortError';
            throw abortError;
        }
        if (url.startsWith('https://broken.example.com')) {
            throw new TypeError('network down');
        }
        return new Response(null, { status: 200 });
    }, async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/health-check', {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({ items, timeoutMs: 5000 }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.ok, true);
        const byId = Object.fromEntries(json.results.map((r) => [r.id, r]));
        assert.equal(byId.ok.state, 'ok');
        assert.equal(byId.ok.httpStatus, 200);
        assert.equal(byId.head405.state, 'ok');
        assert.equal(byId.private.state, 'blocked');
        assert.equal(byId.redirect.state, 'redirected');
        assert.equal(byId.redirect.finalUrl, 'https://final.example.com/home');
        assert.equal(byId.redirectBlocked.state, 'blocked');
        assert.equal(byId.auth.state, 'auth_required');
        assert.equal(byId.auth.httpStatus, 403);
        assert.equal(byId.dead.state, 'dead');
        assert.equal(byId.dead.httpStatus, 404);
        assert.equal(byId.timeout.state, 'timeout');
        assert.equal(byId.broken.state, 'dead');
        assert.equal(byId['not-url'].state, 'blocked');
    });

    // HEAD 405 falls back to GET with Range; private hosts never fetched
    const head405Calls = calls.filter((c) => c.url.startsWith('https://head405.example.com'));
    assert.deepEqual(head405Calls.map((c) => c.method), ['HEAD', 'GET']);
    assert.equal(calls.some((c) => c.url.includes('127.0.0.1')), false);
    assert.equal(calls.some((c) => c.url.includes('localhost')), false);

    // 3. concurrency is bounded to 5 and nothing is written to KV
    let active = 0;
    let maxActive = 0;
    const manyItems = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, url: `https://conc.example.com/${i}` }));
    await withMockFetch(async () => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await Promise.resolve();
        await Promise.resolve();
        active -= 1;
        return new Response(null, { status: 200 });
    }, async () => {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/health-check', {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({ items: manyItems }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.results.length, 12);
    });
    assert.equal(maxActive <= 5, true);
    assert.equal(maxActive >= 2, true);
    assert.equal(await env.YNAV_WORKER_KV.get('ynav:data:v1'), null);
});

test('sync and backup endpoints enforce 10 MiB payload cap and prune backups beyond 30 entries', async () => {
    const kvEntries = {};
    // Seed 32 historical v1 backups with distinct updatedAt timestamps
    for (let i = 1; i <= 32; i += 1) {
        const padded = String(i).padStart(2, '0');
        kvEntries[`ynav:backup:v1:2026-12-01T00-00-${padded}-000Z`] = {
            value: JSON.stringify({ links: [], categories: [], meta: { updatedAt: i * 1000, deviceId: 'dev', version: i } }),
            metadata: { updatedAt: i * 1000, deviceId: 'dev', version: i },
        };
    }
    const env = makeEnv({ kvEntries });
    const headers = { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' };

    // 1) Declared Content-Length > 10 MiB returns 413 on both sync POST and backup POST
    const hugeHeaderSync = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: { ...headers, 'Content-Length': String(11 * 1024 * 1024) },
            body: JSON.stringify({ data: { links: [], categories: [], meta: { updatedAt: 1, deviceId: 'd', version: 0 } }, expectedVersion: 0 }),
        }),
        env,
        mockCtx
    );
    assert.equal(hugeHeaderSync.status, 413);

    const hugeHeaderBackup = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=backup', {
            method: 'POST',
            headers: { ...headers, 'Content-Length': String(11 * 1024 * 1024) },
            body: JSON.stringify({ data: { links: [], categories: [], meta: { updatedAt: 1, deviceId: 'd', version: 0 } } }),
        }),
        env,
        mockCtx
    );
    assert.equal(hugeHeaderBackup.status, 413);

    // 2) Creating a new backup prunes oldest backups down to 30
    const createdBackup = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=backup', {
            method: 'POST',
            headers,
            body: JSON.stringify({
                data: { links: [], categories: [], meta: { updatedAt: 999999, deviceId: 'dev', version: 33 } },
            }),
        }),
        env,
        mockCtx
    );
    assert.equal(createdBackup.status, 200);

    const listRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=backups', { headers }),
        env,
        mockCtx
    );
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.backups.length, 30);
    // Oldest three (01, 02, 03) should have been pruned
    assert.equal(listBody.backups.some(b => b.key.endsWith('01-000Z')), false);
    assert.equal(listBody.backups.some(b => b.key.endsWith('02-000Z')), false);
    assert.equal(listBody.backups.some(b => b.key.endsWith('03-000Z')), false);
    assert.equal(listBody.backups.some(b => b.version === 33), true);
});

test('sync and backup reject malformed payload shapes with HTTP 400', async () => {
    const env = makeEnv();
    const headers = { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' };
    const invalidPayloads = [
        { data: [] },
        { data: { links: 'not-array', categories: [] } },
        { data: { links: [], categories: {} } },
        { data: { links: [{ id: '', url: 'https://example.com' }], categories: [] } },
        { data: { links: [{ id: 'l1', url: 123 }], categories: [] } },
        { data: { links: [], categories: [{ id: 'c1', name: 42 }] } },
        { data: { links: [], categories: [], meta: 'bad' } },
        { data: { links: [], categories: [], privateVault: 12345 } },
    ];

    for (const payload of invalidPayloads) {
        const syncRes = await worker.fetch(
            new Request('https://nav.example.com/api/v1/sync', {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
            }),
            env,
            mockCtx
        );
        assert.equal(syncRes.status, 400, `sync should reject ${JSON.stringify(payload)}`);

        const backupRes = await worker.fetch(
            new Request('https://nav.example.com/api/v1/sync?action=backup', {
                method: 'POST',
                headers,
                body: JSON.stringify(payload),
            }),
            env,
            mockCtx
        );
        assert.equal(backupRes.status, 400, `backup should reject ${JSON.stringify(payload)}`);
    }
});

test('sync 500 error returns generic message without leaking internal error details', async () => {
    const env = makeEnv();
    env.YNAV_WORKER_KV.get = async () => {
        throw new Error('SECRET_KV_INTERNAL_FAILURE_XYZ');
    };
    const origError = console.error;
    console.error = () => {};
    try {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/sync', {
                headers: { 'X-Sync-Password': 'sync-pass' },
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 500);
        const body = await res.json();
        assert.equal(body.success, false);
        assert.equal(body.error.includes('SECRET_KV_INTERNAL_FAILURE_XYZ'), false);
    } finally {
        console.error = origError;
    }
});

test('backup pruning sorts by key timestamp (including rollback keys) rather than skewed updatedAt', async () => {
    const kvEntries = {};
    // Seed 1 oldest rollback backup with a skewed FAR-FUTURE updatedAt metadata
    kvEntries['ynav:backup:v1:rollback-2026-11-01T00-00-00-000Z'] = {
        value: JSON.stringify({ links: [], categories: [], meta: { updatedAt: 9_999_999_999_999, deviceId: 'skewed', version: 1 } }),
        metadata: { updatedAt: 9_999_999_999_999, deviceId: 'skewed', version: 1 },
    };
    // Seed 30 newer normal backups (Dec 2026) with small updatedAt values
    for (let i = 1; i <= 30; i += 1) {
        const padded = String(i).padStart(2, '0');
        kvEntries[`ynav:backup:v1:2026-12-01T00-00-${padded}-000Z`] = {
            value: JSON.stringify({ links: [], categories: [], meta: { updatedAt: i, deviceId: 'dev', version: i + 1 } }),
            metadata: { updatedAt: i, deviceId: 'dev', version: i + 1 },
        };
    }

    const env = makeEnv({ kvEntries });
    const headers = { 'Content-Type': 'application/json', 'X-Sync-Password': 'sync-pass' };
    const created = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=backup', {
            method: 'POST',
            headers,
            body: JSON.stringify({
                data: { links: [], categories: [], meta: { updatedAt: 100, deviceId: 'dev', version: 99 } },
            }),
        }),
        env,
        mockCtx
    );
    assert.equal(created.status, 200);

    const listBody = await (await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=backups', { headers }),
        env,
        mockCtx
    )).json();
    assert.equal(listBody.backups.length, 30);
    // The Nov rollback backup MUST be pruned despite skewed far-future updatedAt
    assert.equal(
        listBody.backups.some(b => b.key === 'ynav:backup:v1:rollback-2026-11-01T00-00-00-000Z'),
        false
    );
    // And the oldest Dec normal backup (01) should also be pruned
    assert.equal(
        listBody.backups.some(b => b.key === 'ynav:backup:v1:2026-12-01T00-00-01-000Z'),
        false
    );
    assert.equal(listBody.backups.some(b => b.version === 99), true);
});

test('password auth failure rate limiting blocks brute force without throttling anonymous visitors', async () => {
    const env = makeEnv();
    const attackerIp = '203.0.113.10';
    const otherIp = '203.0.113.11';
    const anonIp = '203.0.113.12';

    // 1. Anonymous requests without password header are never rate-limited
    for (let i = 0; i < 12; i += 1) {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/sync', {
                headers: { 'CF-Connecting-IP': anonIp },
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 401);
    }

    // 2. First 10 wrong password attempts return 401; 11th returns 429 with Retry-After
    for (let i = 0; i < 10; i += 1) {
        const res = await worker.fetch(
            new Request('https://nav.example.com/api/v1/sync', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Sync-Password': 'wrong-password',
                    'CF-Connecting-IP': attackerIp,
                },
                body: JSON.stringify({ data: { links: [], categories: [] } }),
            }),
            env,
            mockCtx
        );
        assert.equal(res.status, 401);
    }

    const blockedRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Sync-Password': 'wrong-password',
                'CF-Connecting-IP': attackerIp,
            },
            body: JSON.stringify({ data: { links: [], categories: [] } }),
        }),
        env,
        mockCtx
    );
    assert.equal(blockedRes.status, 429);
    assert.ok(Number(blockedRes.headers.get('Retry-After')) >= 1);
    assert.equal((await blockedRes.json()).code, 'RATE_LIMITED');

    // 3. Another IP with the right password is completely unaffected
    const validRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/sync?action=whoami', {
            headers: {
                'X-Sync-Password': 'sync-pass',
                'CF-Connecting-IP': otherIp,
            },
        }),
        env,
        mockCtx
    );
    assert.equal(validRes.status, 200);
    assert.equal((await validRes.json()).canWrite, true);

    // 4. Optional native AUTH_RATE_LIMITER binding returning success=false triggers 429
    const limiterCalls = [];
    const boundEnv = makeEnv();
    boundEnv.AUTH_RATE_LIMITER = {
        async limit(options) {
            limiterCalls.push(options.key);
            return { success: false };
        },
    };
    const boundRes = await worker.fetch(
        new Request('https://nav.example.com/api/v1/health-check', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Sync-Password': 'wrong',
                'CF-Connecting-IP': '203.0.113.13',
            },
            body: JSON.stringify({ items: [] }),
        }),
        boundEnv,
        mockCtx
    );
    assert.equal(boundRes.status, 429);
    assert.deepEqual(limiterCalls, ['sync:203.0.113.13']);
});

test('concurrent cloud writes keep one winner, daily backup and a recoverable revision', async () => {
    const original = {
        categories: [{ id: 'dev', name: 'Dev' }],
        links: [{ id: 'first', url: 'https://example.com/first', categoryId: 'dev' }],
        meta: { version: 5, revision: 'base-revision', updatedAt: 1, deviceId: 'first' }
    };
    const env = makeEnv({ kvEntries: { 'ynav:data:v1': { value: JSON.stringify(original) } } });
    const syncUrl = 'https://nav.example.com/api/v1/sync';
    const headers = { 'X-Sync-Password': 'sync-pass', 'Content-Type': 'application/json' };
    const submit = (id, expectedVersion = 5, expectedRevision = 'base-revision') => worker.fetch(
        new Request(syncUrl, {
            method: 'POST', headers,
            body: JSON.stringify({
                data: { ...original, meta: { ...original.meta, mutationId: id, deviceId: id } },
                expectedVersion, expectedRevision
            })
        }), env, mockCtx);
    const results = await Promise.all([submit('a'), submit('b')]);
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
    const winner = (await results.find(r => r.ok).json()).data;
    assert.equal(winner.meta.version, 6);
    assert.notEqual(winner.meta.revision, original.meta.revision);
    assert.equal((await submit('c', 6, original.meta.revision)).status, 409);
    const second = await submit('d', 6, winner.meta.revision);
    assert.equal(second.status, 200);

    const list = await worker.fetch(new Request(syncUrl + '?action=backups', { headers }), env, mockCtx);
    const { backups } = await list.json();
    const daily = backups.filter(backup => backup.kind === 'automatic');
    assert.equal(daily.length, 1);
    assert.equal((await env.YNAV_WORKER_KV.get(daily[0].key, 'json')).meta.version, 5);
    const recovery = backups.filter(backup => backup.kind === 'recovery');
    assert.equal(recovery.length, 2);
    const v6 = recovery.find(backup => backup.version === 6);
    assert.equal((await env.YNAV_WORKER_KV.get(v6.key, 'json')).meta.revision, winner.meta.revision);
});

test('restore preview uses write password, returns only counts and rejects a changed target', async () => {
    const key = 'ynav:backup:v1:2026-12-22T10-00-00Z';
    const link = id => ({ id, title: id, url: 'https://example.com/' + id });
    const current = { links: [link('old'), link('both')], categories: [], meta: { version: 3, revision: 'rev' } };
    const backup = { links: [link('new'), { ...link('both'), note: 'private' }], categories: [{ id: 'a', name: 'A' }],
        aiConfig: { apiKey: 'private' }, privateVault: 'private', meta: { version: 2 } };
    const env = makeEnv({ kvEntries: {
        'ynav:data:v1': { value: JSON.stringify(current) }, [key]: { value: JSON.stringify(backup) }
    }});
    const api = 'https://nav.example.com/api/v1/sync?action=';
    const headers = { 'X-Sync-Password': 'sync-pass', 'Content-Type': 'application/json' };
    const preview = (id, auth = headers) => worker.fetch(new Request(api + 'previewBackup&backupKey=' + encodeURIComponent(id), { headers: auth }), env, mockCtx);
    assert.equal((await preview(key, {})).status, 401);
    assert.equal((await preview('ynav:data:v1')).status, 400);
    assert.equal((await preview(key + '-expired')).status, 404);
    const response = await preview(key);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(JSON.stringify(body).includes('private'), false);
    assert.deepEqual(body.preview.links, { before: 2, after: 2, added: 1, removed: 1, changed: 1 });
    assert.equal(body.preview.categories.added, 1);
    assert.equal(body.preview.settingsChanged, true);
    assert.equal(body.preview.vaultChanged, true);
    assert.match(body.fingerprint, /^[a-f0-9]{64}$/);
    const restore = () => worker.fetch(new Request(api + 'restore', { method: 'POST', headers,
        body: JSON.stringify({ backupKey: key, expectedVersion: 3, expectedRevision: 'rev', fingerprint: body.fingerprint })
    }), env, mockCtx);
    await env.YNAV_WORKER_KV.put(key, JSON.stringify({ ...backup, links: [] }));
    assert.equal((await restore()).status, 409);
    assert.deepEqual(await env.YNAV_WORKER_KV.get('ynav:data:v1', 'json'), current);
    await env.YNAV_WORKER_KV.put(key, JSON.stringify(backup));
    assert.equal((await restore()).status, 200);
});

test('backup labels stay in metadata and single bookmark recovery excludes private data and settings', async () => {
    const env = makeEnv();
    const api = 'https://nav.example.com/api/v1/sync?action=';
    const headers = { 'X-Sync-Password': 'sync-pass', 'Content-Type': 'application/json' };
    const data = {
        links: [
            { id: 'old', title: 'One', url: 'https://example.com', categoryId: 'child', note: 'bookmark note', extra: 'secret' },
            { id: 'private', title: 'secret', url: 'https://private.example', categoryId: '__private__' }
        ],
        categories: [{ id: 'parent', name: 'P', hidden: true }, { id: 'child', name: 'C', parentId: 'parent' }],
        privateVault: 'secret', aiConfig: { apiKey: 'secret' }, meta: { version: 1 }
    };
    const save = label => worker.fetch(new Request(api + 'backup', {
        method: 'POST', headers, body: JSON.stringify({ data, ...label })
    }), env, mockCtx);
    for (const label of [{ name: 'a'.repeat(41) }, { note: 'a'.repeat(161) }, { name: {} }, { note: false }]) {
        assert.equal((await save(label)).status, 400);
    }
    const { backupKey } = await (await save({ name: '  Before import  ', note: '  已核对  ' })).json();
    assert.deepEqual(await env.YNAV_WORKER_KV.get(backupKey, 'json'), data);
    const list = await (await worker.fetch(new Request(api + 'backups', { headers }), env, mockCtx)).json();
    assert.equal(list.backups.length, 1);
    assert.equal(list.backups[0].name, 'Before import');
    assert.equal(list.backups[0].note, '已核对');
    const get = (key, auth) => worker.fetch(new Request(api + 'backupLinks&backupKey=' + encodeURIComponent(key), { headers: auth }), env, mockCtx);
    assert.equal((await get(backupKey, {})).status, 401);
    assert.equal((await get(backupKey, { 'X-View-Password': 'view-pass' })).status, 401);
    assert.equal((await get('ynav:data:v1', headers)).status, 400);
    const response = await get(backupKey, headers);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].hidden, true);
    assert.equal(body.items[0].note, 'bookmark note');
    assert.equal(body.items[0].id, undefined);
    assert.equal(JSON.stringify(body).includes('secret'), false);
    assert.equal(await env.YNAV_WORKER_KV.get('ynav:data:v1'), null);
});
