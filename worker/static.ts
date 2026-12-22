import { Env, FAVICON_HOSTNAME_PATTERN, FAVICON_PATH_PREFIX } from './types';

const FAVICON_UPSTREAM = 'https://www.faviconextractor.com/favicon/';
const FAVICON_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 天
const FAVICON_NOT_FOUND_TTL_SECONDS = 5 * 60; // 5 分钟
const FAVICON_FETCH_TIMEOUT_MS = 5000;
const SAFE_IMAGE_CONTENT_TYPE_PATTERN = /^image\/[a-z0-9.+-]+$/i;

/** 这些前缀下的路径缺失时必须老实返回 404，绝不能回退成 index.html */
const NO_FALLBACK_PREFIXES = ['/assets/', '/favicon/', '/api/'];

/** 取不到图标时返回 404（前端会回退成首字母占位），按需短缓存避免坏图标持续击穿回源 */
function notFoundFavicon(cacheSeconds = 0): Response {
    return new Response(null, {
        status: 404,
        headers: {
            'Cache-Control': cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store',
            'X-Content-Type-Options': 'nosniff'
        }
    });
}

/**
 * GET /favicon/<host>
 *
 * 同源代理 + 边缘缓存：浏览器复用主站连接，同一域名全网只回源一次，之后由边缘直接返回。
 */
export async function handleFavicon(request: Request, ctx: ExecutionContext): Promise<Response> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, {
            status: 405,
            headers: {
                Allow: 'GET, HEAD',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    }

    const url = new URL(request.url);
    let decodedHost: string;
    try {
        decodedHost = decodeURIComponent(url.pathname.slice(FAVICON_PATH_PREFIX.length));
    } catch {
        return notFoundFavicon();
    }
    const host = decodedHost
        .replace(/\/+$/, '')
        .toLowerCase();

    // 严格校验 hostname，避免这个入口变成任意 URL 代理
    if (!host || host.length > 253 || !FAVICON_HOSTNAME_PATTERN.test(host)) {
        return notFoundFavicon();
    }

    // 缓存键去掉查询串，避免 ?v=xxx 之类的参数击穿缓存
    const cacheKey = new Request(`${url.origin}${FAVICON_PATH_PREFIX}${host}`, { method: 'GET' });
    const cache = caches.default;

    const cached = await cache.match(cacheKey);
    if (cached) {
        if (request.method === 'HEAD') {
            const headHeaders = new Headers(cached.headers);
            void cached.body?.cancel().catch(() => {});
            return new Response(null, { status: cached.status, headers: headHeaders });
        }
        return cached;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FAVICON_FETCH_TIMEOUT_MS);
    let upstream: Response;
    try {
        upstream = await fetch(`${FAVICON_UPSTREAM}${encodeURIComponent(host)}?larger=true`, {
            headers: { 'Accept': 'image/*' },
            signal: controller.signal
        });
    } catch {
        return notFoundFavicon();
    } finally {
        clearTimeout(timeoutId);
    }

    const rawContentType = (upstream.headers.get('Content-Type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();

    if (!upstream.ok || !upstream.body || !SAFE_IMAGE_CONTENT_TYPE_PATTERN.test(rawContentType)) {
        void upstream.body?.cancel().catch(() => {});
        if (!upstream.ok && upstream.status >= 500) {
            return notFoundFavicon();
        }
        const missing = notFoundFavicon(FAVICON_NOT_FOUND_TTL_SECONDS);
        try {
            ctx.waitUntil(cache.put(cacheKey, missing.clone()));
        } catch {
            // 写缓存失败不影响本次响应
        }
        return missing;
    }

    const response = new Response(upstream.body, {
        status: 200,
        headers: {
            'Content-Type': rawContentType,
            'Cache-Control': `public, max-age=${FAVICON_CACHE_TTL_SECONDS}, immutable`,
            'X-Content-Type-Options': 'nosniff',
            // 使用 sandbox 阻断 SVG 等图标内可能携带的脚本，同时保留图标内置样式渲染
            'Content-Security-Policy': 'sandbox'
        }
    });

    if (request.method === 'HEAD') {
        const headHeaders = new Headers(response.headers);
        try {
            ctx.waitUntil(cache.put(cacheKey, response));
        } catch {
            // 写缓存失败不影响本次响应
        }
        return new Response(null, { status: 200, headers: headHeaders });
    }

    try {
        ctx.waitUntil(cache.put(cacheKey, response.clone()));
    } catch {
        // 写缓存失败不影响本次响应
    }

    return response;
}

/**
 * 处理静态资源请求：对资源/API 缺失路径返回真正的 404（禁止缓存），
 * 仅对浏览器 HTML 导航深链接回退至 index.html。
 */
export async function serveStatic(request: Request, env: Env): Promise<Response> {
    const response = await env.ASSETS.fetch(request);
    if (response.status !== 404) {
        return response;
    }

    const url = new URL(request.url);
    const isNavigation = request.method === 'GET' || request.method === 'HEAD';
    const acceptsHtml = (request.headers.get('Accept') || '').includes('text/html');
    const isFallbackAllowedPath = !NO_FALLBACK_PREFIXES.some(prefix => url.pathname.startsWith(prefix));

    if (!isNavigation || !acceptsHtml || !isFallbackAllowedPath) {
        // 缺失的资源：返回真正的 404，并强制不缓存。
        // （_headers 给 /assets/* 设了 immutable，这里必须显式覆盖掉）
        const headers = new Headers(response.headers);
        headers.set('Cache-Control', 'no-store');
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(response.body, { status: 404, headers });
    }

    // SPA 深链接：回退到 index.html
    const indexResponse = await env.ASSETS.fetch(new Request(new URL('/index.html', url.origin), { method: 'GET' }));
    if (request.method === 'HEAD') {
        return new Response(null, { status: indexResponse.status, headers: indexResponse.headers });
    }
    return indexResponse;
}
