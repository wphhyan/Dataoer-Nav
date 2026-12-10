import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const {
    isSafeHttpUrl,
    normalizeSafeHttpUrl,
    getSafeHref,
    isSafeBookmarkIconUrl,
} = await loadTsModule('src/utils/urlSafety.ts');

const {
    extractHostname,
    buildFaviconProxyUrl,
    buildFaviconProxyUrlFromLink,
    isFaviconServiceUrl,
    resolveIconUrl,
} = await loadTsModule('src/utils/iconUrl.ts');

test('isSafeHttpUrl allows http/https and rejects dangerous or relative inputs', () => {
    assert.equal(isSafeHttpUrl('https://github.com/wphhyan'), true);
    assert.equal(isSafeHttpUrl('  http://192.168.3.8:3425/v1  '), true);
    assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
    assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeHttpUrl('vbscript:msgbox(1)'), false);
    assert.equal(isSafeHttpUrl('file:///etc/passwd'), false);
    assert.equal(isSafeHttpUrl('/relative/path'), false);
    assert.equal(isSafeHttpUrl(''), false);
    assert.equal(isSafeHttpUrl(null), false);
});

test('normalizeSafeHttpUrl normalizes bare hosts and host:port while blocking unsafe schemes', () => {
    assert.equal(normalizeSafeHttpUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
    assert.equal(normalizeSafeHttpUrl('http://127.0.0.1:8080'), 'http://127.0.0.1:8080');
    assert.equal(normalizeSafeHttpUrl('example.com/docs'), 'https://example.com/docs');

    // Intranet host:port must be allowed and normalized cleanly
    assert.equal(normalizeSafeHttpUrl('192.168.3.8:3425/v1'), 'https://192.168.3.8:3425/v1');
    assert.equal(normalizeSafeHttpUrl('localhost:3000/app'), 'https://localhost:3000/app');
    assert.equal(normalizeSafeHttpUrl('nas.local:5000'), 'https://nas.local:5000');

    const blockedInputs = [
        'javascript:alert(1)',
        'JAVASCRIPT:alert(1)',
        'data:text/html,<svg onload=alert(1)>',
        'vbscript:msgbox(1)',
        'file:///Users/test',
        'about:blank',
        'chrome://settings',
        'edge://settings',
        'blob:https://example.com/123',
        'mailto:user@example.com',
        'tel:+8613800138000',
        'ftp://files.example.com/a.zip',
        'custom:foo',
        '/local/path',
        '//evil.com/script.js',
        '   ',
        null,
    ];

    for (const input of blockedInputs) {
        assert.equal(normalizeSafeHttpUrl(input), null, `expected null for: ${String(input)}`);
    }
});

test('getSafeHref and isSafeBookmarkIconUrl enforce safe rendering targets', () => {
    assert.equal(getSafeHref(' https://nav.3688829.xyz '), 'https://nav.3688829.xyz');
    assert.equal(getSafeHref('javascript:void(0)'), undefined);

    assert.equal(isSafeBookmarkIconUrl('https://example.com/icon.png'), true);
    assert.equal(isSafeBookmarkIconUrl('/favicon/github.com'), true);
    assert.equal(isSafeBookmarkIconUrl('DATA:IMAGE/png;base64,AAAA'), true);
    assert.equal(isSafeBookmarkIconUrl('data:text/html,<script>'), false);
    assert.equal(isSafeBookmarkIconUrl('javascript:alert(1)'), false);
    assert.equal(isSafeBookmarkIconUrl('/assets/icon.png'), false);
});

test('iconUrl helpers extract hosts and rewrite legacy favicon service URLs to same-origin', () => {
    assert.equal(extractHostname('https://GitHub.com/wphhyan/Dataoer-Nav'), 'github.com');
    assert.equal(extractHostname('sub.example.com:8443/path'), 'sub.example.com');
    assert.equal(extractHostname(''), '');

    assert.equal(buildFaviconProxyUrl('GitHub.com'), '/favicon/github.com');
    assert.equal(buildFaviconProxyUrl('localhost'), '');
    assert.equal(buildFaviconProxyUrlFromLink('https://react.dev/learn'), '/favicon/react.dev');

    assert.equal(isFaviconServiceUrl('/favicon/github.com'), true);
    assert.equal(isFaviconServiceUrl('https://www.faviconextractor.com/favicon/github.com'), true);
    assert.equal(isFaviconServiceUrl('https://faviconextractor.com/favicon/github.com'), true);
    assert.equal(isFaviconServiceUrl('https://cdn.example.com/logo.png'), false);

    assert.equal(
        resolveIconUrl('https://www.faviconextractor.com/favicon/GitHub.com?larger=true'),
        '/favicon/github.com'
    );
    assert.equal(
        resolveIconUrl('https://faviconextractor.com/favicon/sub.example.com'),
        '/favicon/sub.example.com'
    );
    assert.equal(
        resolveIconUrl('https://www.faviconextractor.com/favicon/localhost'),
        'https://www.faviconextractor.com/favicon/localhost'
    );
    assert.equal(resolveIconUrl('/favicon/github.com'), '/favicon/github.com');
    assert.equal(resolveIconUrl('data:image/svg+xml;base64,PHN2Zz4='), 'data:image/svg+xml;base64,PHN2Zz4=');
    assert.equal(resolveIconUrl('blob:https://nav.3688829.xyz/123'), 'blob:https://nav.3688829.xyz/123');
    assert.equal(resolveIconUrl('https://cdn.example.com/icon.svg'), 'https://cdn.example.com/icon.svg');
    assert.equal(resolveIconUrl('Folder'), 'Folder');
});
