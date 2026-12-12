import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    MAX_CUSTOM_ICON_LIBRARIES,
    MAX_CUSTOM_ICONS,
    MAX_CUSTOM_ICON_DATA_URL_CHARS,
    rewriteGitHubRawToJsDelivr,
    normalizeIconLibraryUrl,
    resolveCustomIconInputUrl,
    parseIconLibraryPayload,
    expandIconSearchTerms,
    searchIndexedIcons,
    sanitizeCustomIconLibraries,
    sanitizeDisabledBuiltinIconLibraries,
    estimateCustomIconsDataChars,
    sanitizeCustomIcons,
    canAddCustomIcon,
    generateTextBadgeSvgDataUrl,
    fetchIconLibraryItems,
    clearIconLibraryCache,
    getCachedIconLibraryCount,
} = await loadTsModule('src/services/iconLibraryService.ts');

const {
    isCorsSafeIconUrl,
    isImageIconValue,
} = await loadTsModule('src/utils/iconUrl.ts');

const {
    normalizeSiteSettings,
} = await loadTsModule('src/hooks/useConfig.ts');

test('rewriteGitHubRawToJsDelivr and normalizeIconLibraryUrl normalize GitHub and validate URLs', () => {
    assert.equal(
        rewriteGitHubRawToJsDelivr('https://raw.githubusercontent.com/xushier/HD-Icons/main/border-radius/nas.png'),
        'https://cdn.jsdelivr.net/gh/xushier/HD-Icons@main/border-radius/nas.png'
    );
    assert.equal(
        rewriteGitHubRawToJsDelivr('https://raw.githubusercontent.com/selfhst/icons/refs/heads/main/index.json'),
        'https://cdn.jsdelivr.net/gh/selfhst/icons@main/index.json'
    );
    assert.equal(
        normalizeIconLibraryUrl('https://github.com/xushier/HD-Icons/blob/main/icons.json'),
        'https://cdn.jsdelivr.net/gh/xushier/HD-Icons@main/icons.json'
    );
    assert.equal(normalizeIconLibraryUrl('javascript:alert(1)'), '');
    assert.equal(normalizeIconLibraryUrl(''), '');
});

test('parseIconLibraryPayload parses hd-icons, selfhst, dashboard-icons, simple-list, flat map, and filters unsafe URLs', () => {
    const hdItems = parseIconLibraryPayload(
        {
            icons: [
                { name: 'feiniu-fnos-1', url: 'https://raw.githubusercontent.com/xushier/HD-Icons/main/border-radius/feiniu-fnos-1.png' },
                { name: 'feiniu-dup', url: 'https://raw.githubusercontent.com/xushier/HD-Icons/main/border-radius/feiniu-fnos-1.png' },
                { name: 'xss', url: 'javascript:alert(1)' },
                { name: 'bad-data', url: 'data:text/html,<script>alert(1)</script>' },
            ],
        },
        { sourceId: 'hd-icons', sourceName: 'HD-Icons', format: 'auto' }
    );
    assert.equal(hdItems.length, 1);
    assert.equal(hdItems[0].name, 'feiniu-fnos-1');
    assert.equal(
        hdItems[0].url,
        'https://cdn.jsdelivr.net/gh/xushier/HD-Icons@main/border-radius/feiniu-fnos-1.png'
    );

    const selfhstItems = parseIconLibraryPayload(
        [
            { Name: '2FAuth', Reference: '2fauth', SVG: 'Yes', PNG: 'Yes', WebP: 'Yes', Category: 'Security', Tags: 'auth,totp' },
            { Name: 'OnlyPng', Reference: 'onlypng', SVG: 'No', WebP: 'No', PNG: 'Yes' },
            { Name: 'BadRef', Reference: '../evil', SVG: 'Yes' },
        ],
        { sourceId: 'selfhst', sourceName: 'selfh.st', format: 'auto' }
    );
    assert.equal(selfhstItems.length, 2);
    assert.equal(selfhstItems[0].url, 'https://cdn.jsdelivr.net/gh/selfhst/icons/svg/2fauth.svg');
    assert.deepEqual(selfhstItems[0].tags, ['auth', 'totp', '2fauth', 'Security']);
    assert.equal(selfhstItems[1].url, 'https://cdn.jsdelivr.net/gh/selfhst/icons/png/onlypng.png');

    const dashItems = parseIconLibraryPayload(
        {
            plex: { base: 'svg', aliases: ['media server'], categories: ['media'] },
            unraid: { base: 'webp', aliases: ['nas'] },
        },
        { sourceId: 'dashboard-icons', sourceName: 'Dashboard Icons', format: 'auto' }
    );
    assert.equal(dashItems.length, 2);
    assert.equal(dashItems[0].url, 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/svg/plex.svg');
    assert.equal(dashItems[1].url, 'https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/webp/unraid.webp');

    const arrayItems = parseIconLibraryPayload(
        [
            { name: 'MyRouter', url: 'svg/router.svg', tags: ['lan'] },
            { name: 'BadProtoRel', url: '//evil.com/x.png' },
        ],
        {
            sourceId: 'custom-arr',
            sourceName: 'Custom Array',
            sourceUrl: 'https://cdn.example.com/icons/index.json',
            format: 'auto',
        }
    );
    assert.equal(arrayItems.length, 1);
    assert.equal(arrayItems[0].url, 'https://cdn.example.com/icons/svg/router.svg');

    const flatMapItems = parseIconLibraryPayload(
        {
            'Docker': 'selfhst:docker',
            'Custom': 'https://example.com/icon.png',
            'Bad': 'javascript:void(0)',
        },
        { sourceId: 'custom-map', sourceName: 'Custom Map', format: 'auto' }
    );
    assert.equal(flatMapItems.length, 2);
    assert.equal(flatMapItems[0].url, 'https://api.iconify.design/selfhst/docker.svg');
    assert.equal(flatMapItems[1].url, 'https://example.com/icon.png');
});

test('expandIconSearchTerms and searchIndexedIcons handle Chinese aliases, ranking, and empty queries', () => {
    const expanded = expandIconSearchTerms('飞牛');
    assert.ok(expanded.expandedTerms.includes('fnos'));
    assert.ok(expanded.expandedTerms.includes('feiniu'));
    assert.equal(expanded.primaryIconifyQuery, 'fnos');

    const items = [
        { id: '1', name: 'my-nas-backup', url: 'https://a.test/1.png', sourceId: 's', sourceName: 'S', tags: [] },
        { id: '2', name: 'nas', url: 'https://a.test/2.png', sourceId: 's', sourceName: 'S', tags: [] },
        { id: '3', name: 'nas-monitor', url: 'https://a.test/3.png', sourceId: 's', sourceName: 'S', tags: [] },
        { id: '4', name: 'feiniu-fnos', url: 'https://a.test/4.png', sourceId: 's', sourceName: 'S', tags: ['nas'] },
    ];

    const emptyRes = searchIndexedIcons(items, '', 2);
    assert.equal(emptyRes.items.length, 2);
    assert.equal(emptyRes.totalMatched, 4);

    const nasRes = searchIndexedIcons(items, 'nas', 10);
    assert.deepEqual(nasRes.items.map((i) => i.name), ['nas', 'nas-monitor', 'my-nas-backup', 'feiniu-fnos']);

    const cnRes = searchIndexedIcons(items, '飞牛', 10);
    assert.equal(cnRes.items[0].name, 'feiniu-fnos');
});

test('sanitizeCustomIcons, canAddCustomIcon, and estimateCustomIconsDataChars enforce limits and data budgets', () => {
    const dataUrl = `data:image/png;base64,${'A'.repeat(200)}`;
    const oversizedDataUrl = `data:image/png;base64,${'B'.repeat(MAX_CUSTOM_ICON_DATA_URL_CHARS + 100)}`;

    const sanitized = sanitizeCustomIcons([
        { id: 'a', name: 'Valid', url: dataUrl, tags: ['nas', ''] },
        { id: 'b', name: 'Dup', url: dataUrl },
        { id: 'c', name: 'Huge', url: oversizedDataUrl },
        { id: 'd', name: 'Unsafe', url: 'javascript:alert(1)' },
        { id: 'e', name: 'Iconify', url: 'selfhst:docker' },
    ]);
    assert.equal(sanitized.length, 2);
    assert.equal(estimateCustomIconsDataChars(sanitized), dataUrl.length);
    assert.equal(sanitized[1].url, 'https://api.iconify.design/selfhst/docker.svg');

    assert.equal(canAddCustomIcon(sanitized, dataUrl).ok, false);
    assert.equal(canAddCustomIcon(sanitized, 'https://example.com/a.png').ok, true);
    assert.equal(canAddCustomIcon(sanitized, 'javascript:alert(1)').ok, false);

    const fullList = Array.from({ length: MAX_CUSTOM_ICONS }, (_, idx) => ({
        id: `id-${idx}`,
        name: `Icon ${idx}`,
        url: `https://example.com/${idx}.png`,
        createdAt: idx,
    }));
    assert.equal(canAddCustomIcon(fullList, 'https://example.com/extra.png').ok, false);
});

test('sanitizeCustomIconLibraries, sanitizeDisabledBuiltinIconLibraries, and normalizeSiteSettings preserve valid config', () => {
    const libs = Array.from({ length: MAX_CUSTOM_ICON_LIBRARIES + 2 }, (_, idx) => ({
        id: `lib-${idx}`,
        name: `Lib ${idx}`,
        url: `https://example.com/lib-${idx}.json`,
        format: 'hd-icons',
        createdAt: idx,
    }));

    const sanitizedLibs = sanitizeCustomIconLibraries([
        ...libs,
        { id: 'bad', name: 'Bad', url: 'javascript:alert(1)', createdAt: 1 },
    ]);
    assert.equal(sanitizedLibs.length, MAX_CUSTOM_ICON_LIBRARIES);

    const disabled = sanitizeDisabledBuiltinIconLibraries(['hd-icons', 'unknown-lib', 'hd-icons', 'iconify']);
    assert.deepEqual(disabled, ['hd-icons', 'iconify']);

    const settings = normalizeSiteSettings({
        customIcons: [{ id: '1', name: 'Docker', url: 'selfhst:docker', createdAt: 1 }],
        customIconLibraries: [{ id: 'c1', name: 'MyLib', url: 'https://github.com/a/b/blob/main/icons.json', createdAt: 1 }],
        disabledBuiltinIconLibraries: ['selfhst', 'invalid'],
    });
    assert.equal(settings.customIcons?.length, 1);
    assert.equal(settings.customIconLibraries?.[0].url, 'https://cdn.jsdelivr.net/gh/a/b@main/icons.json');
    assert.deepEqual(settings.disabledBuiltinIconLibraries, ['selfhst']);
});

test('resolveCustomIconInputUrl and generateTextBadgeSvgDataUrl escape XML safely and validate inputs', () => {
    assert.equal(resolveCustomIconInputUrl('mdi:home'), 'https://api.iconify.design/mdi/home.svg');
    assert.equal(resolveCustomIconInputUrl('/favicon/github.com'), '/favicon/github.com');
    assert.equal(resolveCustomIconInputUrl('javascript:alert(1)'), '');

    const svgDataUrl = generateTextBadgeSvgDataUrl({
        text: '<A&>',
        bgColor: 'not-a-hex',
        shape: 'circle',
    });
    assert.ok(svgDataUrl.startsWith('data:image/svg+xml;charset=utf-8,'));
    const decoded = decodeURIComponent(svgDataUrl.slice('data:image/svg+xml;charset=utf-8,'.length));
    assert.ok(decoded.includes('&lt;A&amp;&gt;'));
    assert.ok(!decoded.includes('<A&>'));
    assert.ok(decoded.includes('rx="32"'));
    assert.ok(decoded.includes('#6366f1'));
});

test('fetchIconLibraryItems uses direct fetch, caches results, and falls back to proxy on CORS/network failure', async () => {
    clearIconLibraryCache();
    const originalFetch = globalThis.fetch;
    let callCount = 0;

    try {
        globalThis.fetch = async (input) => {
            callCount += 1;
            const url = typeof input === 'string' ? input : input.url;
            if (url === 'https://cdn.example.com/direct.json') {
                return new Response(JSON.stringify({
                    icons: [{ name: 'DirectIcon', url: 'https://cdn.example.com/d.png' }],
                }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            throw new Error(`Unexpected url: ${url}`);
        };

        const first = await fetchIconLibraryItems({
            id: 'direct-src',
            name: 'Direct',
            url: 'https://cdn.example.com/direct.json',
        });
        assert.equal(first.ok, true);
        assert.equal(first.items.length, 1);
        assert.equal(getCachedIconLibraryCount('direct-src', 'https://cdn.example.com/direct.json'), 1);

        const cached = await fetchIconLibraryItems({
            id: 'direct-src',
            name: 'Direct',
            url: 'https://cdn.example.com/direct.json',
        });
        assert.equal(cached.ok, true);
        assert.equal(cached.fromCache, true);
        assert.equal(callCount, 1);

        globalThis.fetch = async (input, init) => {
            const url = typeof input === 'string' ? input : input.url;
            if (url === 'https://cors-blocked.example.com/icons.json') {
                throw new TypeError('Failed to fetch');
            }
            if (url === '/api/v1/icon-library' && init?.method === 'POST') {
                return new Response(JSON.stringify({
                    ok: true,
                    finalUrl: 'https://cors-blocked.example.com/icons.json',
                    data: [{ name: 'ProxiedIcon', url: 'https://cors-blocked.example.com/p.png' }],
                }), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            throw new Error(`Unexpected url: ${url}`);
        };

        const proxied = await fetchIconLibraryItems({
            id: 'proxy-src',
            name: 'Proxied',
            url: 'https://cors-blocked.example.com/icons.json',
        });
        assert.equal(proxied.ok, true);
        assert.equal(proxied.items[0].name, 'ProxiedIcon');
    } finally {
        globalThis.fetch = originalFetch;
        clearIconLibraryCache();
    }
});

test('isCorsSafeIconUrl and isImageIconValue cover jsDelivr CDN and safe image inputs', () => {
    assert.equal(isCorsSafeIconUrl('https://cdn.jsdelivr.net/gh/xushier/HD-Icons@main/border-radius/nas.png'), true);
    assert.equal(isCorsSafeIconUrl('https://api.iconify.design/selfhst/docker.svg'), true);
    assert.equal(isCorsSafeIconUrl('/favicon/github.com'), true);
    assert.equal(isCorsSafeIconUrl('https://random.example.com/a.png'), false);

    assert.equal(isImageIconValue('https://cdn.jsdelivr.net/gh/a/b/c.svg'), true);
    assert.equal(isImageIconValue('/favicon/github.com'), true);
    assert.equal(isImageIconValue('data:image/png;base64,AAAA'), true);
    assert.equal(isImageIconValue('Folder'), false);
    assert.equal(isImageIconValue('javascript:alert(1)'), false);
});
