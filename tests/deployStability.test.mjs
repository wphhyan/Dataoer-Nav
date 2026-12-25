import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTsModule } from './_helpers/loadTs.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const {
    CHUNK_RELOAD_COOLDOWN_MS,
    CHUNK_RELOAD_STORAGE_KEY,
    attemptChunkErrorReload,
    installVitePreloadErrorHandler,
    isChunkLoadError,
} = await loadTsModule('src/utils/chunkRecovery.ts');

const {
    applyAppUpdate,
    checkForNewEntryBuild,
    extractEntryScriptPath,
} = await loadTsModule('src/utils/appUpdate.ts');

function createMemoryStorage() {
    const map = new Map();
    return {
        getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        setItem(key, value) {
            map.set(key, String(value));
        },
    };
}

function createMockEventTarget() {
    const handlers = new Map();
    return {
        addEventListener(type, listener) {
            if (!handlers.has(type)) handlers.set(type, new Set());
            handlers.get(type).add(listener);
        },
        removeEventListener(type, listener) {
            handlers.get(type)?.delete(listener);
        },
        dispatch(type, event = {}) {
            handlers.get(type)?.forEach((listener) => listener(event));
            return event;
        },
        listenerCount(type) {
            return handlers.get(type)?.size ?? 0;
        },
    };
}

test('isChunkLoadError recognizes dynamic import failures across browsers and ignores unrelated errors', () => {
    assert.equal(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/LinkModal-123.js')), true);
    assert.equal(isChunkLoadError(new Error('error loading dynamically imported module: https://example.com/assets/a.js')), true);
    assert.equal(isChunkLoadError(new Error('Importing a module script failed.')), true);
    assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/index-abc.css')), true);
    assert.equal(isChunkLoadError({ name: 'ChunkLoadError', message: 'chunk missing' }), true);
    assert.equal(isChunkLoadError(new Error('Loading chunk 42 failed.')), true);

    assert.equal(isChunkLoadError(new Error('Network timeout')), false);
    assert.equal(isChunkLoadError(new TypeError('Cannot read properties of undefined')), false);
    assert.equal(isChunkLoadError(null), false);
    assert.equal(isChunkLoadError(undefined), false);
});

test('attemptChunkErrorReload enforces cooldown, respects offline state, and handles broken storage safely', () => {
    const storage = createMemoryStorage();
    let reloads = 0;

    // First failure triggers reload
    const first = attemptChunkErrorReload({
        storage,
        now: 1_000,
        isOnline: true,
        reload: () => { reloads += 1; },
    });
    assert.equal(first, true);
    assert.equal(reloads, 1);
    assert.equal(storage.getItem(CHUNK_RELOAD_STORAGE_KEY), '1000');

    // Immediate second failure inside cooldown is blocked to prevent loops
    const second = attemptChunkErrorReload({
        storage,
        now: 1_000 + CHUNK_RELOAD_COOLDOWN_MS - 1,
        isOnline: true,
        reload: () => { reloads += 1; },
    });
    assert.equal(second, false);
    assert.equal(reloads, 1);

    // Later deployment after cooldown can auto-reload again
    const third = attemptChunkErrorReload({
        storage,
        now: 1_000 + CHUNK_RELOAD_COOLDOWN_MS + 100,
        isOnline: true,
        reload: () => { reloads += 1; },
    });
    assert.equal(third, true);
    assert.equal(reloads, 2);

    // Offline state skips reload
    const offline = attemptChunkErrorReload({
        storage: createMemoryStorage(),
        now: 5_000,
        isOnline: false,
        reload: () => { reloads += 1; },
    });
    assert.equal(offline, false);
    assert.equal(reloads, 2);

    // Throwing storage fails safe without looping
    const brokenStorage = {
        getItem() { throw new Error('SecurityError'); },
        setItem() { throw new Error('SecurityError'); },
    };
    const broken = attemptChunkErrorReload({
        storage: brokenStorage,
        now: 5_000,
        isOnline: true,
        reload: () => { reloads += 1; },
    });
    assert.equal(broken, false);
    assert.equal(reloads, 2);
});

test('installVitePreloadErrorHandler prevents default only when reload executes and cleans up', () => {
    const target = createMockEventTarget();
    const storage = createMemoryStorage();
    let reloads = 0;

    const cleanup = installVitePreloadErrorHandler(target, {
        storage,
        now: 10_000,
        isOnline: true,
        reload: () => { reloads += 1; },
    });
    assert.equal(target.listenerCount('vite:preloadError'), 1);

    let prevented1 = false;
    target.dispatch('vite:preloadError', { preventDefault: () => { prevented1 = true; } });
    assert.equal(prevented1, true);
    assert.equal(reloads, 1);

    // Second event within cooldown must NOT call preventDefault so ErrorBoundary can catch it
    let prevented2 = false;
    target.dispatch('vite:preloadError', { preventDefault: () => { prevented2 = true; } });
    assert.equal(prevented2, false);
    assert.equal(reloads, 1);

    cleanup();
    assert.equal(target.listenerCount('vite:preloadError'), 0);
});

test('extractEntryScriptPath and checkForNewEntryBuild detect changed production builds safely', async () => {
    assert.equal(
        extractEntryScriptPath('<script crossorigin type="module" src="/assets/index-ABC123.js"></script>'),
        '/assets/index-ABC123.js'
    );
    assert.equal(
        extractEntryScriptPath('<script type="module" src="/assets/index-XYZ789.js?v=1"></script>'),
        '/assets/index-XYZ789.js'
    );
    assert.equal(
        extractEntryScriptPath('<script type="module" src="/src/main.tsx"></script>'),
        null
    );

    const makeResponse = (html, { status = 200, contentType = 'text/html; charset=utf-8' } = {}) => ({
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (name) => name.toLowerCase() === 'content-type' ? contentType : null },
        text: async () => html,
    });

    assert.equal(
        await checkForNewEntryBuild({
            currentEntryPath: '/assets/index-OLD111.js',
            fetchImpl: async () => makeResponse('<script type="module" src="/assets/index-NEW222.js"></script>'),
        }),
        true
    );

    assert.equal(
        await checkForNewEntryBuild({
            currentEntryPath: '/assets/index-SAME11.js',
            fetchImpl: async () => makeResponse('<script type="module" src="/assets/index-SAME11.js"></script>'),
        }),
        false
    );

    assert.equal(
        await checkForNewEntryBuild({
            currentEntryPath: '/assets/index-OLD111.js',
            fetchImpl: async () => makeResponse('Server error', { status: 503 }),
        }),
        false
    );

    assert.equal(
        await checkForNewEntryBuild({
            currentEntryPath: '/assets/index-OLD111.js',
            fetchImpl: async () => makeResponse('{"ok":true}', { contentType: 'application/json' }),
        }),
        false
    );

    assert.equal(
        await checkForNewEntryBuild({
            currentEntryPath: '/src/main.tsx',
            fetchImpl: async () => { throw new Error('Should not fetch in dev'); },
        }),
        false
    );
});

test('applyAppUpdate messages waiting service worker and reloads once controllerchange fires', async () => {
    const sw = createMockEventTarget();
    sw.controller = {};
    const posted = [];
    let reloaded = 0;

    await applyAppUpdate({
        serviceWorker: sw,
        waitingWorker: {
            postMessage(msg) {
                posted.push(msg);
                queueMicrotask(() => sw.dispatch('controllerchange'));
            },
        },
        waitTimeoutMs: 200,
        reload: () => { reloaded += 1; },
    });

    assert.deepEqual(posted, [{ type: 'SKIP_WAITING' }]);
    assert.equal(reloaded, 1);
    assert.equal(sw.listenerCount('controllerchange'), 0);

    // Without waiting worker, reloads immediately
    await applyAppUpdate({
        serviceWorker: null,
        waitingWorker: null,
        reload: () => { reloaded += 1; },
    });
    assert.equal(reloaded, 2);
});

test('public/sw.js uses v3 cache, defers skipWaiting to message, and retains cache bounds', () => {
    const swSource = fs.readFileSync(path.join(REPO_ROOT, 'public/sw.js'), 'utf8');
    assert.match(swSource, /const CACHE_VERSION = 'dataoer-nav-v3';/);
    assert.match(swSource, /MAX_ASSET_ENTRIES/);
    assert.match(swSource, /MAX_RUNTIME_ENTRIES/);
    assert.match(swSource, /addEventListener\('message'/);
    assert.match(swSource, /SKIP_WAITING/);
    assert.doesNotMatch(swSource, /addAll\(SHELL_FILES\)[\s\S]{0,80}skipWaiting/);
});

test('service worker preserves unrelated caches and returns network responses if cache storage fails', async () => {
    const listeners = new Map();
    const deleted = [];
    const networkResponse = { ok: true, type: 'basic', clone: () => ({}) };
    const fail = async () => { throw new Error('Cache storage unavailable'); };
    const context = {
        URL,
        fetch: async () => networkResponse,
        self: {
            location: { origin: 'https://nav.example' },
            clients: { claim: async () => {} },
            addEventListener: (name, handler) => listeners.set(name, handler)
        },
        caches: {
            keys: async () => ['unrelated-cache', 'dataoer-nav-v2-shell', 'dataoer-nav-v3-shell'],
            delete: async key => deleted.push(key),
            open: async () => ({ match: fail, put: fail })
        }
    };
    vm.runInNewContext(fs.readFileSync(path.join(REPO_ROOT, 'public/sw.js'), 'utf8'), context);
    await new Promise(resolve => listeners.get('activate')({ waitUntil: resolve }));
    assert.deepEqual(deleted, ['dataoer-nav-v2-shell']);

    for (const open of [context.caches.open, fail]) {
        context.caches.open = open;
        for (const [pathname, mode] of [['/', 'navigate'], ['/assets/app.js', 'cors'], ['/icon.svg', 'cors']]) {
            const response = await new Promise(resolve => listeners.get('fetch')({
                request: { url: 'https://nav.example' + pathname, method: 'GET', mode, headers: new Headers() },
                respondWith: resolve
            }));
            assert.equal(response, networkResponse);
        }
    }
});
