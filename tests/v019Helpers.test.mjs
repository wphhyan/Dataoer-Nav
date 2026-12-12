import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    MAX_LINK_NOTE_LENGTH,
    normalizeUrlForCompare,
    extractRootOriginUrl,
    extractHostKey,
    findDuplicateLinks,
    normalizeLinkNote,
} = await loadTsModule('src/utils/linkHelpers.ts');

const {
    computeNextSelection,
} = await loadTsModule('src/utils/batchSelection.ts');

const {
    analyzeIconPixels,
} = await loadTsModule('src/utils/darkIconDetect.ts');

const {
    normalizeSiteSettings,
} = await loadTsModule('src/hooks/useConfig.ts');

const {
    fetchSiteMetadata,
} = await loadTsModule('src/services/siteMetaService.ts');

const buildSolidRgba = (count, r, g, b, a) => {
    const arr = new Uint8ClampedArray(count * 4);
    for (let i = 0; i < count; i += 1) {
        const offset = i * 4;
        arr[offset] = r;
        arr[offset + 1] = g;
        arr[offset + 2] = b;
        arr[offset + 3] = a;
    }
    return arr;
};

test('linkHelpers normalizes URLs, extracts root origins, detects duplicates, and trims notes', () => {
    assert.equal(normalizeUrlForCompare('https://GitHub.com:443/wphhyan/Dataoer-Nav/#readme'), 'https://github.com/wphhyan/Dataoer-Nav');
    assert.equal(normalizeUrlForCompare('http://nas.local:80/ui/'), 'http://nas.local/ui');
    assert.equal(normalizeUrlForCompare('example.com/docs/'), 'https://example.com/docs');

    // Root origin extraction preserves http and non-default ports, returns null when already root
    assert.equal(extractRootOriginUrl('https://github.com/wphhyan/Dataoer-Nav?tab=code'), 'https://github.com');
    assert.equal(extractRootOriginUrl('http://192.168.3.8:3425/v1/models'), 'http://192.168.3.8:3425');
    assert.equal(extractRootOriginUrl('https://github.com'), null);
    assert.equal(extractRootOriginUrl('https://github.com/'), null);
    assert.equal(extractRootOriginUrl('javascript:alert(1)'), null);

    assert.equal(extractHostKey('https://Docs.Example.com:443/a'), 'docs.example.com');
    assert.equal(extractHostKey('http://192.168.3.8:3425/v1'), '192.168.3.8:3425');

    const existingLinks = [
        { id: '1', title: 'GitHub Repo', url: 'https://github.com/wphhyan/Dataoer-Nav', categoryId: 'dev', createdAt: 1 },
        { id: '2', title: 'GitHub Home', url: 'https://github.com', categoryId: 'common', createdAt: 2 },
        { id: '3', title: 'NAS', url: 'http://192.168.3.8:5000', categoryId: 'dev', createdAt: 3 },
    ];

    const exactDup = findDuplicateLinks('github.com/wphhyan/Dataoer-Nav/', existingLinks);
    assert.deepEqual(exactDup.exactMatches.map(l => l.id), ['1']);
    assert.deepEqual(exactDup.domainMatches.map(l => l.id), ['2']);

    // Editing self excludes own record id
    const selfExcluded = findDuplicateLinks('https://github.com/wphhyan/Dataoer-Nav', existingLinks, '1');
    assert.equal(selfExcluded.exactMatches.length, 0);
    assert.deepEqual(selfExcluded.domainMatches.map(l => l.id), ['2']);

    // Note normalization and truncation
    assert.equal(normalizeLinkNote('   '), undefined);
    assert.equal(normalizeLinkNote(null), undefined);
    assert.equal(normalizeLinkNote('  内网端口 3425  '), '内网端口 3425');
    const oversized = 'a'.repeat(MAX_LINK_NOTE_LENGTH + 50);
    assert.equal(normalizeLinkNote(oversized).length, MAX_LINK_NOTE_LENGTH);
});

test('computeNextSelection handles single clicks, forward/reverse Shift+click ranges, unselect ranges, and missing anchors', () => {
    const orderedIds = ['a', 'b', 'c', 'd', 'e'];

    // Single click selects and sets anchor
    const s1 = computeNextSelection({
        orderedIds,
        currentSelection: new Set(),
        clickedId: 'b',
        anchorId: null,
        shiftKey: false,
    });
    assert.deepEqual([...s1.nextSelection], ['b']);
    assert.equal(s1.nextAnchorId, 'b');

    // Shift+click forward selects range b..d and keeps anchor b
    const s2 = computeNextSelection({
        orderedIds,
        currentSelection: s1.nextSelection,
        clickedId: 'd',
        anchorId: s1.nextAnchorId,
        shiftKey: true,
    });
    assert.deepEqual([...s2.nextSelection], ['b', 'c', 'd']);
    assert.equal(s2.nextAnchorId, 'b');

    // Shift+click reverse selects range a..b
    const s3 = computeNextSelection({
        orderedIds,
        currentSelection: s2.nextSelection,
        clickedId: 'a',
        anchorId: s2.nextAnchorId,
        shiftKey: true,
    });
    assert.deepEqual([...s3.nextSelection].sort(), ['a', 'b', 'c', 'd']);

    // Clicking anchor off then Shift+click unselects range
    const s4 = computeNextSelection({
        orderedIds,
        currentSelection: s3.nextSelection,
        clickedId: 'd',
        anchorId: s3.nextAnchorId,
        shiftKey: false,
    });
    assert.equal(s4.nextAnchorId, 'd');
    const s5 = computeNextSelection({
        orderedIds,
        currentSelection: s4.nextSelection,
        clickedId: 'b',
        anchorId: s4.nextAnchorId,
        shiftKey: true,
    });
    assert.deepEqual([...s5.nextSelection], ['a']);

    // Stale anchor falls back to single toggle
    const s6 = computeNextSelection({
        orderedIds,
        currentSelection: new Set(['a']),
        clickedId: 'e',
        anchorId: 'missing-id',
        shiftKey: true,
    });
    assert.deepEqual([...s6.nextSelection], ['a', 'e']);
    assert.equal(s6.nextAnchorId, 'e');
});

test('analyzeIconPixels classifies monochrome black transparent icons, dark tinted transparent icons, and normal icons', () => {
    const total = 100;

    // 1. Pure black monochrome icon on transparent background -> invert
    const monoBlack = new Uint8ClampedArray(total * 4);
    for (let i = 0; i < 60; i += 1) {
        const offset = i * 4;
        monoBlack[offset] = 12;
        monoBlack[offset + 1] = 12;
        monoBlack[offset + 2] = 14;
        monoBlack[offset + 3] = 255;
    }
    assert.equal(analyzeIconPixels(monoBlack), 'invert');

    // 2. Dark saturated navy icon on transparent background -> light-plate
    const darkNavy = new Uint8ClampedArray(total * 4);
    for (let i = 0; i < 60; i += 1) {
        const offset = i * 4;
        darkNavy[offset] = 10;
        darkNavy[offset + 1] = 20;
        darkNavy[offset + 2] = 95;
        darkNavy[offset + 3] = 255;
    }
    assert.equal(analyzeIconPixels(darkNavy), 'light-plate');

    // 3. White-backed card with black glyph (opaque white background >= 15% pixels) -> normal
    const whiteBgWithBlack = buildSolidRgba(total, 255, 255, 255, 255);
    for (let i = 0; i < 20; i += 1) {
        const offset = i * 4;
        whiteBgWithBlack[offset] = 0;
        whiteBgWithBlack[offset + 1] = 0;
        whiteBgWithBlack[offset + 2] = 0;
    }
    assert.equal(analyzeIconPixels(whiteBgWithBlack), 'normal');

    // 4. Bright colorful icon -> normal
    const brightColor = buildSolidRgba(total, 59, 130, 246, 255);
    assert.equal(analyzeIconPixels(brightColor), 'normal');

    // 5. Fully transparent canvas -> normal
    const empty = buildSolidRgba(total, 0, 0, 0, 0);
    assert.equal(analyzeIconPixels(empty), 'normal');
});

test('normalizeSiteSettings applies background blur and mask defaults and clamps out-of-range numbers', () => {
    const defaults = normalizeSiteSettings(null);
    assert.equal(defaults.backgroundBlur, 0);
    assert.equal(defaults.backgroundMaskLight, 15);
    assert.equal(defaults.backgroundMaskDark, 55);

    const clampedLow = normalizeSiteSettings({
        backgroundBlur: -10,
        backgroundMaskLight: -5,
        backgroundMaskDark: -1,
    });
    assert.equal(clampedLow.backgroundBlur, 0);
    assert.equal(clampedLow.backgroundMaskLight, 0);
    assert.equal(clampedLow.backgroundMaskDark, 0);

    const clampedHigh = normalizeSiteSettings({
        backgroundBlur: 999,
        backgroundMaskLight: 120,
        backgroundMaskDark: 200,
    });
    assert.equal(clampedHigh.backgroundBlur, 32);
    assert.equal(clampedHigh.backgroundMaskLight, 90);
    assert.equal(clampedHigh.backgroundMaskDark, 90);

    const invalidNumbers = normalizeSiteSettings({
        backgroundBlur: Number.NaN,
        backgroundMaskLight: Number.POSITIVE_INFINITY,
        backgroundMaskDark: '40',
    });
    assert.equal(invalidNumbers.backgroundBlur, 0);
    assert.equal(invalidNumbers.backgroundMaskLight, 15);
    assert.equal(invalidNumbers.backgroundMaskDark, 55);
});

test('fetchSiteMetadata validates URLs, passes sync password, merges fallback icons, and handles 404/timeout', async () => {
    const invalidRes = await fetchSiteMetadata('javascript:alert(1)');
    assert.equal(invalidRes.ok, false);
    assert.equal(invalidRes.code, 'INVALID_URL');
    assert.deepEqual(invalidRes.icons, []);

    const origFetch = globalThis.fetch;
    const hasOwnWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
    const origWindow = globalThis.window;

    const storageMap = new Map([['ynav_sync_password', 'sync-secret']]);
    globalThis.window = {
        localStorage: {
            getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
            setItem: (k, v) => storageMap.set(k, String(v)),
            removeItem: (k) => storageMap.delete(k),
        },
    };

    try {
        // 1. Success response merges server icons + deduplicated fallback
        let capturedHeaders = null;
        globalThis.fetch = async (_url, init) => {
            capturedHeaders = init?.headers;
            return new Response(
                JSON.stringify({
                    ok: true,
                    finalUrl: 'https://react.dev/',
                    title: 'React',
                    description: 'The library for web and native user interfaces',
                    icons: [{ url: 'https://react.dev/favicon-32x32.png', label: '32×32' }],
                }),
                { status: 200 }
            );
        };
        const okRes = await fetchSiteMetadata('react.dev');
        assert.equal(okRes.ok, true);
        assert.equal(okRes.title, 'React');
        assert.equal(capturedHeaders['X-Sync-Password'], 'sync-secret');
        assert.deepEqual(okRes.icons.map(i => i.url), [
            'https://react.dev/favicon-32x32.png',
            '/favicon/react.dev',
        ]);

        // 2. 404 in local Vite dev mode still returns fallback /favicon/<host>
        globalThis.fetch = async () => new Response('Not Found', { status: 404 });
        const devRes = await fetchSiteMetadata('https://github.com');
        assert.equal(devRes.ok, false);
        assert.equal(devRes.code, 'META_API_UNAVAILABLE');
        assert.deepEqual(devRes.icons, [{ url: '/favicon/github.com', label: '同源缓存' }]);

        // 3. Timeout maps to TIMEOUT code and keeps fallback icon
        globalThis.fetch = async () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            throw err;
        };
        const timeoutRes = await fetchSiteMetadata('https://github.com');
        assert.equal(timeoutRes.ok, false);
        assert.equal(timeoutRes.code, 'TIMEOUT');
        assert.deepEqual(timeoutRes.icons, [{ url: '/favicon/github.com', label: '同源缓存' }]);
    } finally {
        globalThis.fetch = origFetch;
        if (hasOwnWindow) {
            globalThis.window = origWindow;
        } else {
            delete globalThis.window;
        }
    }
});
