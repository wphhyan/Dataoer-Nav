import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    MAX_LINK_ROUTES,
    MAX_ROUTE_RULES,
    sanitizeLinkRoutes,
    sanitizeNetworkRouteRules,
    isPrivateOrLocalHostname,
    matchHostPattern,
    resolveEffectiveRouteName,
    resolveLinkActiveUrl,
    collectAvailableRouteNames,
} = await loadTsModule('src/utils/linkRoutes.ts');

const {
    findDuplicateLinks,
} = await loadTsModule('src/utils/linkHelpers.ts');

const {
    buildSubgroupCollapseKey,
    toggleSubgroupCollapsed,
    areAllSubgroupsCollapsed,
    setAllSubgroupsCollapsed,
} = await loadTsModule('src/utils/subgroupCollapse.ts');

const {
    normalizeSiteSettings,
    normalizeAIConfig,
    prepareAIConfigForCloudSync,
} = await loadTsModule('src/hooks/useConfig.ts');

const {
    buildAuthHeaders,
} = await loadTsModule('src/utils/authHeaders.ts');

const {
    buildSelectiveExportPayload,
    formatExportFilename,
    planCategoryImport,
} = await loadTsModule('src/utils/exportData.ts');

const {
    buildIconifySvgUrl,
    searchIconifyIcons,
} = await loadTsModule('src/services/iconifyService.ts');

const {
    isCorsSafeIconUrl,
} = await loadTsModule('src/utils/iconUrl.ts');

test('linkRoutes sanitizes routes and rules, matches patterns, and resolves active URLs', () => {
    const cleanedRoutes = sanitizeLinkRoutes([
        { id: 'r1', name: ' 内网 ', url: '192.168.1.10:8080' },
        { id: 'r2', name: '内网', url: 'https://192.168.1.10:8080' },
        { id: 'r3', name: 'XSS', url: 'javascript:alert(1)' },
        { id: 'r4', name: '', url: 'https://example.com' },
        { id: 'r5', name: 'Tailscale', url: 'http://nas.ts.net:5000' },
        { id: 'r6', name: '备用1', url: 'https://1.example.com' },
        { id: 'r7', name: '备用2', url: 'https://2.example.com' },
        { id: 'r8', name: '备用3', url: 'https://3.example.com' },
        { id: 'r9', name: '备用4', url: 'https://4.example.com' },
        { id: 'r10', name: '超限', url: 'https://5.example.com' },
    ]);
    assert.equal(cleanedRoutes.length, MAX_LINK_ROUTES);
    assert.equal(cleanedRoutes[0].url, 'https://192.168.1.10:8080');
    assert.equal(cleanedRoutes.some(r => r.name === 'XSS'), false);
    assert.equal(sanitizeLinkRoutes([]), undefined);

    const rules = sanitizeNetworkRouteRules([
        { id: '1', hostPattern: 'lan', routeName: '内网' },
        { id: '2', hostPattern: 'LAN', routeName: '重复忽略' },
        { id: '3', hostPattern: '*.ts.net', routeName: 'Tailscale' },
        { id: '4', hostPattern: '', routeName: '公网' },
    ]);
    assert.equal(rules.length, 2);
    assert.ok(MAX_ROUTE_RULES >= 10);

    assert.equal(isPrivateOrLocalHostname('localhost'), true);
    assert.equal(isPrivateOrLocalHostname('192.168.50.10'), true);
    assert.equal(isPrivateOrLocalHostname('100.80.12.3'), true);
    assert.equal(isPrivateOrLocalHostname('nas.local'), true);
    assert.equal(isPrivateOrLocalHostname('nav.example.com'), false);

    assert.equal(matchHostPattern('https://192.168.3.8:8080/ui', 'lan'), true);
    assert.equal(matchHostPattern('nav.tail123.ts.net', '*.ts.net'), true);
    assert.equal(matchHostPattern('nav.example.com', '*.ts.net'), false);

    assert.deepEqual(resolveEffectiveRouteName('default', '192.168.1.2', rules), { routeName: null });
    assert.equal(resolveEffectiveRouteName('auto', '192.168.1.2', rules).routeName, '内网');
    assert.equal(resolveEffectiveRouteName('auto', 'box.ts.net', rules).routeName, 'Tailscale');
    assert.equal(resolveEffectiveRouteName('auto', 'nav.example.com', rules).routeName, null);
    assert.equal(resolveEffectiveRouteName('公网', '192.168.1.2', rules).routeName, '公网');

    const nasLink = {
        url: 'https://nas.example.com',
        routes: [
            { id: 'a', name: '内网', url: 'http://192.168.1.8:5000' },
            { id: 'b', name: 'Tailscale', url: 'http://100.64.0.8:5000' },
        ],
    };
    assert.deepEqual(resolveLinkActiveUrl(nasLink, '内网'), {
        url: 'http://192.168.1.8:5000',
        routeName: '内网',
        isFallback: false,
    });
    assert.deepEqual(resolveLinkActiveUrl(nasLink, '公网'), {
        url: 'https://nas.example.com',
        routeName: null,
        isFallback: true,
    });
    assert.deepEqual(resolveLinkActiveUrl(nasLink, null), {
        url: 'https://nas.example.com',
        routeName: null,
        isFallback: false,
    });

    const summary = collectAvailableRouteNames(
        [
            { ...nasLink, id: '1', title: 'NAS', categoryId: 'common', createdAt: 1 },
            {
                id: '2',
                title: 'Router',
                url: 'https://router.example.com',
                routes: [{ id: 'c', name: '内网', url: 'http://192.168.1.1' }],
                categoryId: 'common',
                createdAt: 2,
            },
        ],
        [{ id: 'r', hostPattern: 'public.example.com', routeName: '公网' }]
    );
    assert.deepEqual(summary, [
        { name: '内网', count: 2 },
        { name: '公网', count: 0 },
        { name: 'Tailscale', count: 1 },
    ]);
});

test('findDuplicateLinks also detects exact and same-domain matches in alternate routes', () => {
    const links = [
        {
            id: '1',
            title: 'FnOS',
            url: 'https://fn.example.com',
            routes: [{ id: 'r1', name: '内网', url: 'http://192.168.3.10:5666' }],
            categoryId: 'dev',
            createdAt: 1,
        },
    ];

    const exactRouteDup = findDuplicateLinks('http://192.168.3.10:5666/', links);
    assert.deepEqual(exactRouteDup.exactMatches.map(l => l.id), ['1']);
    assert.equal(exactRouteDup.domainMatches.length, 0);

    const sameDomainRouteDup = findDuplicateLinks('http://192.168.3.10:5666/login', links);
    assert.equal(sameDomainRouteDup.exactMatches.length, 0);
    assert.deepEqual(sameDomainRouteDup.domainMatches.map(l => l.id), ['1']);
});

test('subgroupCollapse manages composite keys and collapse-all helpers', () => {
    const keyA = buildSubgroupCollapseKey('dev', 'sub1');
    const keyB = buildSubgroupCollapseKey('dev', 'sub2');
    assert.equal(keyA, 'dev::sub1');

    let collapsed = toggleSubgroupCollapsed(new Set(), keyA);
    assert.equal(collapsed.has(keyA), true);
    assert.equal(areAllSubgroupsCollapsed('dev', ['sub1', 'sub2'], collapsed), false);

    collapsed = setAllSubgroupsCollapsed('dev', ['sub1', 'sub2'], collapsed, true);
    assert.equal(areAllSubgroupsCollapsed('dev', ['sub1', 'sub2'], collapsed), true);
    assert.equal(areAllSubgroupsCollapsed('dev', [], collapsed), false);

    collapsed = setAllSubgroupsCollapsed('dev', ['sub1', 'sub2'], collapsed, false);
    assert.equal(collapsed.size, 0);
});

test('AI settings keep only third-party compatible config and scrub legacy Gemini secrets and fields', () => {
    assert.equal(normalizeAIConfig(null).provider, 'openai');
    assert.equal(normalizeAIConfig(null).migrationNotice, undefined);

    const legacy = normalizeAIConfig({
        provider: 'gemini',
        baseUrl: 'https://api.example/v1',
        apiKey: 'AIzaSyLegacyGeminiKey000001',
        model: 'gemini-model',
    });
    assert.deepEqual(legacy, {
        provider: 'openai',
        apiKey: '',
        baseUrl: '',
        model: '',
        migrationNotice: 'legacy-gemini-cleared',
    });

    // 0.5.2 曾把旧 Gemini 配置自动写成 openai，这里识别并清除残留的 Gemini 特征
    const alreadyRewritten = normalizeAIConfig({
        provider: 'openai',
        baseUrl: '',
        apiKey: 'AIzaSyRewrittenLegacyKey00001',
        model: 'gemini-2.5-flash',
    });
    assert.equal(alreadyRewritten.apiKey, '');
    assert.equal(alreadyRewritten.model, '');
    assert.equal(alreadyRewritten.migrationNotice, 'legacy-gemini-cleared');

    const geminiEndpoint = normalizeAIConfig({
        provider: 'openai',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'AIzaSyGeminiEndpointKey000001',
        model: 'gemini-2.5-pro',
    });
    assert.equal(geminiEndpoint.baseUrl, '');
    assert.equal(geminiEndpoint.apiKey, '');
    assert.equal(geminiEndpoint.model, '');
    assert.equal(geminiEndpoint.migrationNotice, 'legacy-gemini-cleared');

    const valid = normalizeAIConfig({
        provider: 'openai',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-valid-third-party-key',
        model: 'deepseek-chat',
    });
    assert.deepEqual(valid, {
        provider: 'openai',
        apiKey: 'sk-valid-third-party-key',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
    });

    const validAggregatorModel = normalizeAIConfig({
        provider: 'openai',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: 'sk-or-valid-key',
        model: 'google/gemini-2.5-flash',
    });
    assert.equal(validAggregatorModel.model, 'google/gemini-2.5-flash');
    assert.equal(validAggregatorModel.migrationNotice, undefined);

    const resolvedNotice = normalizeAIConfig({
        provider: 'openai',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-new-valid-key',
        model: 'deepseek-chat',
        migrationNotice: 'legacy-gemini-cleared',
    });
    assert.equal(resolvedNotice.migrationNotice, undefined);

    const keylessLocal = normalizeAIConfig({
        provider: 'openai',
        baseUrl: 'http://localhost:11434/v1',
        apiKey: '',
        model: 'qwen2.5:7b',
        migrationNotice: 'legacy-gemini-cleared',
    });
    assert.equal(keylessLocal.migrationNotice, undefined);
});

test('prepareAIConfigForCloudSync strips apiKey only when keepApiKeyLocal is enabled', () => {
    const synced = prepareAIConfigForCloudSync({
        provider: 'openai',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-keep-synced',
        model: 'gpt-4o-mini',
        keepApiKeyLocal: false,
    });
    assert.equal(synced.apiKey, 'sk-keep-synced');
    assert.equal(synced.keepApiKeyLocal, undefined);

    const localOnly = prepareAIConfigForCloudSync({
        provider: 'openai',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-local-secret',
        model: 'gpt-4o-mini',
        keepApiKeyLocal: true,
    });
    assert.equal(localOnly.apiKey, '');
    assert.equal(localOnly.baseUrl, 'https://api.example.com/v1');
    assert.equal(localOnly.model, 'gpt-4o-mini');
    assert.equal(localOnly.keepApiKeyLocal, true);
});

test('buildAuthHeaders reads trimmed sync/view passwords and optional JSON content type', () => {
    const originalWindow = globalThis.window;
    const store = new Map([
        ['ynav_sync_password', '  sync-123  '],
        ['ynav_view_password', '  view-456  '],
    ]);
    globalThis.window = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k),
        },
    };
    try {
        assert.deepEqual(buildAuthHeaders(), { 'X-Sync-Password': 'sync-123' });
        assert.deepEqual(buildAuthHeaders({ includeJson: true }), {
            'Content-Type': 'application/json',
            'X-Sync-Password': 'sync-123',
        });
        assert.deepEqual(buildAuthHeaders({ includeJson: true, includeViewPassword: true }), {
            'Content-Type': 'application/json',
            'X-Sync-Password': 'sync-123',
            'X-View-Password': 'view-456',
        });
        store.clear();
        assert.deepEqual(buildAuthHeaders({ includeJson: true, includeViewPassword: true }), {
            'Content-Type': 'application/json',
        });
    } finally {
        if (originalWindow === undefined) delete globalThis.window;
        else globalThis.window = originalWindow;
    }
});

test('normalizeSiteSettings preserves default detailed view, supports compact view, homepage toggles, and routeRules', () => {
    const defaults = normalizeSiteSettings(null);
    assert.equal(defaults.cardStyle, 'detailed');
    assert.equal(defaults.showGreeting, true);
    assert.equal(defaults.showClock, true);
    assert.equal(defaults.showHitokoto, true);
    assert.equal(defaults.showTags, false);
    assert.deepEqual(defaults.routeRules, []);

    const tagsAndLegacyMotion = normalizeSiteSettings({ showTags: true, backgroundMotion: true });
    assert.equal(tagsAndLegacyMotion.showTags, true);
    assert.equal('backgroundMotion' in tagsAndLegacyMotion, false);
    assert.equal(normalizeSiteSettings({ showTags: 'yes' }).showTags, false);

    const compact = normalizeSiteSettings({
        cardStyle: 'compact',
        dashboardHeaderVersion: 1,
        showGreeting: false,
        showClock: false,
        showHitokoto: false,
        routeRules: [{ id: 'r1', hostPattern: 'lan', routeName: '内网' }],
    });
    assert.equal(compact.cardStyle, 'compact');
    assert.equal(compact.showGreeting, false);
    assert.equal(compact.showClock, false);
    assert.equal(compact.showHitokoto, false);
    assert.equal(compact.routeRules.length, 1);

    const legacyHeader = normalizeSiteSettings({ showGreeting: false, showClock: false });
    assert.equal(legacyHeader.showGreeting, true);
    assert.equal(legacyHeader.showClock, true);
    assert.equal(legacyHeader.dashboardHeaderVersion, 1);

    const invalidStyle = normalizeSiteSettings({ cardStyle: 'unknown' });
    assert.equal(invalidStyle.cardStyle, 'detailed');
});

test('exportData builds safe selective exports and preserves 2-level hierarchy on import', () => {
    const categories = [
        { id: 'dev', name: '开发', icon: 'Code' },
        { id: 'dev-ai', name: 'AI 工具', icon: 'Bot', parentId: 'dev' },
        { id: 'design', name: '设计', icon: 'Palette' },
        { id: 'secret-parent', name: '私密父', icon: 'Lock', hidden: true },
        { id: 'secret-child', name: '私密子', icon: 'Lock', parentId: 'secret-parent' },
    ];
    const links = [
        { id: 'l1', title: 'Repo', url: 'https://github.com', categoryId: 'dev', createdAt: 1 },
        {
            id: 'l2',
            title: 'Local AI',
            url: 'https://ai.example.com',
            routes: [{ id: 'rt1', name: '内网', url: 'http://192.168.1.2:3000' }],
            note: '账号: admin',
            categoryId: 'dev-ai',
            createdAt: 2,
        },
        { id: 'l3', title: 'Hidden Link', url: 'https://hidden.example.com', hidden: true, categoryId: 'dev-ai', createdAt: 3 },
        { id: 'l4', title: 'Under Hidden Parent', url: 'https://secret.example.com', categoryId: 'secret-child', createdAt: 4 },
        { id: 'l5', title: 'Figma', url: 'https://figma.com', categoryId: 'design', createdAt: 5 },
    ];

    // Selecting only child 'dev-ai' auto-includes parent 'dev', strips notes and hidden items by default
    const safeExport = buildSelectiveExportPayload({
        links,
        categories,
        selectedCategoryIds: ['dev-ai', 'secret-child'],
        includeHidden: false,
        includeNotes: false,
        appVersion: '0.2.0',
    });
    assert.equal(safeExport.format, 'dataoer-nav-export');
    assert.deepEqual(safeExport.categories.map(c => c.id), ['dev', 'dev-ai']);
    assert.deepEqual(safeExport.links.map(l => l.id), ['l2']);
    assert.equal(safeExport.links[0].note, undefined);
    assert.equal(safeExport.links[0].routes.length, 1);
    assert.equal('aiConfig' in safeExport, false);
    assert.equal('privateVault' in safeExport, false);

    // Explicit includeHidden + includeNotes keeps them
    const fullExport = buildSelectiveExportPayload({
        links,
        categories,
        selectedCategoryIds: ['dev-ai', 'secret-child'],
        includeHidden: true,
        includeNotes: true,
    });
    assert.deepEqual(fullExport.links.map(l => l.id), ['l2', 'l3', 'l4']);
    assert.equal(fullExport.links[0].note, '账号: admin');
    assert.equal(formatExportFilename(new Date(2026, 11, 12)), 'dataoer-nav-export-2026-12-12.json');

    // Importing a 2-level hierarchy merges existing parent + disambiguates same-named children under different parents
    const existingCats = [
        { id: 'ex-dev', name: '开发', icon: 'Code' },
        { id: 'ex-other', name: '其他', icon: 'Folder' },
        { id: 'ex-other-tools', name: '常用工具', icon: 'Wrench', parentId: 'ex-other' },
    ];
    const incomingCats = [
        { id: 'in-dev', name: '开发', icon: 'Code' },
        { id: 'in-dev-tools', name: '常用工具', icon: 'Wrench', parentId: 'in-dev' },
        { id: 'in-new-parent', name: '运维', icon: 'Server' },
        { id: 'in-new-child', name: '容器', icon: 'Box', parentId: 'in-new-parent' },
    ];
    const incomingLinks = [
        { id: 'il1', title: 'Tool A', url: 'https://a.example.com', categoryId: 'in-dev-tools', createdAt: 10 },
        { id: 'il2', title: 'Portainer', url: 'https://p.example.com', categoryId: 'in-new-child', createdAt: 11 },
    ];

    const plan = planCategoryImport(existingCats, incomingCats, incomingLinks);
    // '开发' already exists; Pass 1 adds new top-level ('运维'), Pass 2 adds child categories ('常用工具' under ex-dev, '容器' under 运维)
    assert.deepEqual(plan.categoriesToAdd.map(c => ({ id: c.id, parentId: c.parentId })), [
        { id: 'in-new-parent', parentId: undefined },
        { id: 'in-dev-tools', parentId: 'ex-dev' },
        { id: 'in-new-child', parentId: 'in-new-parent' },
    ]);
    assert.deepEqual(plan.remappedLinks.map(l => l.categoryId), ['in-dev-tools', 'in-new-child']);
});

test('iconifyService builds safe SVG URLs, prioritizes homelab/color icons, and handles errors', async () => {
    assert.equal(buildIconifySvgUrl('selfhst:docker'), 'https://api.iconify.design/selfhst/docker.svg');
    assert.equal(buildIconifySvgUrl('mdi:server', '#0ea5e9'), 'https://api.iconify.design/mdi/server.svg?color=%230ea5e9');
    assert.equal(buildIconifySvgUrl('mdi:server', 'red;javascript:1'), 'https://api.iconify.design/mdi/server.svg');
    assert.equal(buildIconifySvgUrl('../bad/path'), '');

    assert.equal(isCorsSafeIconUrl('https://api.iconify.design/selfhst/docker.svg'), true);
    assert.equal(isCorsSafeIconUrl('/favicon/github.com'), true);
    assert.equal(isCorsSafeIconUrl('https://other.example.com/icon.png'), false);

    const origFetch = globalThis.fetch;
    try {
        globalThis.fetch = async () => new Response(
            JSON.stringify({
                icons: ['uil:docker', 'simple-icons:docker', 'logos:docker', 'selfhst:docker'],
                total: 4,
                collections: {
                    uil: { name: 'Unicons', palette: false },
                    'simple-icons': { name: 'Simple Icons', palette: false },
                    logos: { name: 'SVG Logos', palette: true },
                    selfhst: { name: 'selfh.st/icons', palette: true },
                },
            }),
            { status: 200 }
        );

        const res = await searchIconifyIcons('docker');
        assert.equal(res.ok, true);
        assert.deepEqual(res.items.map(i => i.id), [
            'selfhst:docker',
            'logos:docker',
            'simple-icons:docker',
            'uil:docker',
        ]);
        assert.equal(res.items[0].isMulticolor, true);
        assert.equal(res.items[2].isMulticolor, false);

        globalThis.fetch = async () => new Response('Server Error', { status: 503 });
        const errRes = await searchIconifyIcons('docker');
        assert.equal(errRes.ok, false);
        assert.match(errRes.error, /503/);
    } finally {
        globalThis.fetch = origFetch;
    }
});
