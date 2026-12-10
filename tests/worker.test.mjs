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
