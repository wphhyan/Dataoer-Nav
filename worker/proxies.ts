import { authenticateWritePassword } from './auth';
import {
    proxyJsonResponse,
    rateLimitResponse,
    readBoundedResponseText,
    readPrefixResponseBytes,
    validatePublicTargetUrl
} from './http';
import {
    extractCharsetFromContentType,
    extractCharsetFromHtmlPrefix,
    extractSiteMetadataFromHtml,
    SiteIconCandidate
} from './siteMeta';
import { Env, FAVICON_HOSTNAME_PATTERN, FAVICON_PATH_PREFIX, utf8Encoder } from './types';

// --- AI 接口同源转发（仅站长可用，防浏览器 CORS 拦截） ---
const AI_PROXY_TIMEOUT_MS = 20000;
const AI_PROXY_MAX_REQUEST_BODY_BYTES = 256 * 1024;
const AI_PROXY_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const AI_PROXY_MAX_REDIRECTS = 2;
const AI_PROXY_ALLOWED_HEADERS = new Set(['authorization', 'x-goog-api-key', 'x-api-key', 'content-type', 'accept']);

// --- 网页元数据抓取（仅站长可用，沿用共享 SSRF 防护） ---
const META_TIMEOUT_MS = 8000;
const META_MAX_REQUEST_BODY_BYTES = 8 * 1024;
const META_MAX_HTML_BYTES = 128 * 1024;
const META_MAX_REDIRECTS = 3;

// --- 第三方图标库同源代理（仅站长密码可用，沿用共享 SSRF 防护） ---
const ICON_LIB_TIMEOUT_MS = 10000;
const ICON_LIB_MAX_REQUEST_BODY_BYTES = 8 * 1024;
const ICON_LIB_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const ICON_LIB_MAX_REDIRECTS = 3;

export async function handleAiProxy(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') {
        return new Response(null, {
            status: 405,
            headers: {
                Allow: 'POST',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    }

    const writeAuth = await authenticateWritePassword(request, env);
    if (!writeAuth.ok) {
        if (writeAuth.rateLimited) return rateLimitResponse(writeAuth.retryAfterSeconds);
        return proxyJsonResponse({
            proxyError: true,
            code: 'PROXY_AUTH_REQUIRED',
            error: '请先在「数据」设置中填写同步密码解锁站长权限'
        }, 401);
    }

    const contentLengthHeader = request.headers.get('Content-Length');
    if (contentLengthHeader) {
        const declaredLength = Number(contentLengthHeader);
        if (!Number.isNaN(declaredLength) && declaredLength > AI_PROXY_MAX_REQUEST_BODY_BYTES) {
            return proxyJsonResponse({
                proxyError: true,
                code: 'PAYLOAD_TOO_LARGE',
                error: '代理请求体超过大小限制'
            }, 413);
        }
    }

    let rawRequestText = '';
    try {
        rawRequestText = await request.text();
    } catch {
        return proxyJsonResponse({
            proxyError: true,
            code: 'INVALID_BODY',
            error: '无法读取请求内容'
        }, 400);
    }

    if (utf8Encoder.encode(rawRequestText).byteLength > AI_PROXY_MAX_REQUEST_BODY_BYTES) {
        return proxyJsonResponse({
            proxyError: true,
            code: 'PAYLOAD_TOO_LARGE',
            error: '代理请求体超过大小限制'
        }, 413);
    }

    let payload: {
        url?: unknown;
        method?: unknown;
        headers?: unknown;
        body?: unknown;
    } | null = null;
    try {
        const parsed = JSON.parse(rawRequestText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            payload = parsed;
        }
    } catch {
        payload = null;
    }

    if (!payload) {
        return proxyJsonResponse({
            proxyError: true,
            code: 'INVALID_JSON',
            error: '请求体不是有效的 JSON'
        }, 400);
    }

    const method = typeof payload.method === 'string' ? payload.method.toUpperCase() : '';
    if (method !== 'GET' && method !== 'POST') {
        return proxyJsonResponse({
            proxyError: true,
            code: 'INVALID_METHOD',
            error: '仅支持 GET 或 POST 请求转发'
        }, 400);
    }

    const targetRaw = typeof payload.url === 'string' ? payload.url.trim() : '';
    const validatedInitialUrl = validatePublicTargetUrl(targetRaw, { allowHttp: false });
    if (!validatedInitialUrl) {
        return proxyJsonResponse({
            proxyError: true,
            code: 'INVALID_TARGET',
            error: '仅支持转发合法的公网 HTTPS 接口地址'
        }, 400);
    }

    let bodyToForward: string | undefined;
    if (method === 'POST' && payload.body !== undefined && payload.body !== null) {
        if (typeof payload.body !== 'string') {
            return proxyJsonResponse({
                proxyError: true,
                code: 'INVALID_FORWARD_BODY',
                error: '转发请求体必须为字符串'
            }, 400);
        }
        if (utf8Encoder.encode(payload.body).byteLength > AI_PROXY_MAX_REQUEST_BODY_BYTES) {
            return proxyJsonResponse({
                proxyError: true,
                code: 'PAYLOAD_TOO_LARGE',
                error: '转发请求体超过大小限制'
            }, 413);
        }
        bodyToForward = payload.body;
    }

    const upstreamHeaders = new Headers();
    if (payload.headers && typeof payload.headers === 'object' && !Array.isArray(payload.headers)) {
        for (const [key, value] of Object.entries(payload.headers as Record<string, unknown>)) {
            if (typeof value !== 'string') continue;
            const lowerKey = key.toLowerCase();
            if (AI_PROXY_ALLOWED_HEADERS.has(lowerKey)) {
                upstreamHeaders.set(lowerKey, value);
            }
        }
    }
    if (!upstreamHeaders.has('accept')) {
        upstreamHeaders.set('accept', 'application/json');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), AI_PROXY_TIMEOUT_MS);

    try {
        let currentUrl = validatedInitialUrl;
        let currentMethod: 'GET' | 'POST' = method;
        let currentBody = bodyToForward;
        let upstreamResponse: Response | null = null;

        for (let hop = 0; hop <= AI_PROXY_MAX_REDIRECTS; hop++) {
            const response = await fetch(currentUrl.toString(), {
                method: currentMethod,
                headers: upstreamHeaders,
                body: currentMethod === 'POST' ? currentBody : undefined,
                redirect: 'manual',
                signal: controller.signal
            });

            if (response.status >= 300 && response.status < 400) {
                const location = response.headers.get('Location');
                void response.body?.cancel().catch(() => {});
                if (!location || hop === AI_PROXY_MAX_REDIRECTS) {
                    return proxyJsonResponse({
                        proxyError: true,
                        code: 'TOO_MANY_REDIRECTS',
                        error: '上游 AI 接口重定向次数过多'
                    }, 502);
                }

                let nextRawUrl: string;
                try {
                    nextRawUrl = new URL(location, currentUrl).toString();
                } catch {
                    return proxyJsonResponse({
                        proxyError: true,
                        code: 'INVALID_REDIRECT',
                        error: '上游 AI 接口重定向地址无效'
                    }, 502);
                }

                const nextValidated = validatePublicTargetUrl(nextRawUrl, { allowHttp: false });
                if (!nextValidated) {
                    return proxyJsonResponse({
                        proxyError: true,
                        code: 'INVALID_TARGET',
                        error: '上游 AI 接口尝试重定向到不允许的地址'
                    }, 502);
                }

                if (response.status === 301 || response.status === 302 || response.status === 303) {
                    currentMethod = 'GET';
                    currentBody = undefined;
                }
                currentUrl = nextValidated;
                continue;
            }

            upstreamResponse = response;
            break;
        }

        if (!upstreamResponse) {
            return proxyJsonResponse({
                proxyError: true,
                code: 'UPSTREAM_UNREACHABLE',
                error: '未能从上游 AI 接口获取响应'
            }, 502);
        }

        const text = await readBoundedResponseText(upstreamResponse, AI_PROXY_MAX_RESPONSE_BYTES);
        return proxyJsonResponse({
            proxyError: false,
            status: upstreamResponse.status,
            contentType: upstreamResponse.headers.get('Content-Type') || '',
            body: text
        }, 200);
    } catch (error) {
        if (error instanceof Error && error.message === 'RESPONSE_TOO_LARGE') {
            return proxyJsonResponse({
                proxyError: true,
                code: 'RESPONSE_TOO_LARGE',
                error: '上游 AI 接口返回内容过大'
            }, 502);
        }
        if ((error instanceof DOMException && error.name === 'AbortError') ||
            (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError')) {
            return proxyJsonResponse({
                proxyError: true,
                code: 'UPSTREAM_TIMEOUT',
                error: '上游 AI 接口响应超时（20 秒）'
            }, 504);
        }
        return proxyJsonResponse({
            proxyError: true,
            code: 'UPSTREAM_UNREACHABLE',
            error: 'Worker 无法连接到该第三方接口，请检查 Base URL 是否正确'
        }, 502);
    } finally {
        clearTimeout(timer);
    }
}

function buildFallbackIcons(targetUrl: URL): SiteIconCandidate[] {
    const icons: SiteIconCandidate[] = [];
    const hostname = targetUrl.hostname.toLowerCase();
    if (FAVICON_HOSTNAME_PATTERN.test(hostname)) {
        icons.push({ url: `${FAVICON_PATH_PREFIX}${hostname}`, label: '同源缓存' });
    }
    const defaultIcoUrl = `${targetUrl.origin}/favicon.ico`;
    if (validatePublicTargetUrl(defaultIcoUrl, { allowHttp: true })) {
        icons.push({ url: defaultIcoUrl, label: '站点默认' });
    }
    return icons;
}

function decodeHtmlBytes(bytes: Uint8Array, contentType: string): string {
    let charset = extractCharsetFromContentType(contentType);
    if (!/charset=/i.test(contentType)) {
        const asciiPrefix = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
        const metaCharset = extractCharsetFromHtmlPrefix(asciiPrefix);
        if (metaCharset) {
            charset = metaCharset;
        }
    }

    try {
        return new TextDecoder(charset).decode(bytes);
    } catch {
        return new TextDecoder('utf-8').decode(bytes);
    }
}

export async function handleSiteMeta(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') {
        return new Response(null, {
            status: 405,
            headers: {
                Allow: 'POST',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    }

    const writeAuth = await authenticateWritePassword(request, env);
    if (!writeAuth.ok) {
        if (writeAuth.rateLimited) return rateLimitResponse(writeAuth.retryAfterSeconds);
        return proxyJsonResponse({
            ok: false,
            code: 'META_AUTH_REQUIRED',
            error: '请先在「数据」设置中填写同步密码解锁站长权限'
        }, 401);
    }

    const contentLengthHeader = request.headers.get('Content-Length');
    if (contentLengthHeader) {
        const declaredLength = Number(contentLengthHeader);
        if (!Number.isNaN(declaredLength) && declaredLength > META_MAX_REQUEST_BODY_BYTES) {
            return proxyJsonResponse({
                ok: false,
                code: 'PAYLOAD_TOO_LARGE',
                error: '请求体超过大小限制'
            }, 413);
        }
    }

    let rawRequestText = '';
    try {
        rawRequestText = await request.text();
    } catch {
        return proxyJsonResponse({
            ok: false,
            code: 'INVALID_BODY',
            error: '无法读取请求内容'
        }, 400);
    }

    if (utf8Encoder.encode(rawRequestText).byteLength > META_MAX_REQUEST_BODY_BYTES) {
        return proxyJsonResponse({
            ok: false,
            code: 'PAYLOAD_TOO_LARGE',
            error: '请求体超过大小限制'
        }, 413);
    }

    let payload: { url?: unknown } | null = null;
    try {
        const parsed = JSON.parse(rawRequestText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            payload = parsed;
        }
    } catch {
        payload = null;
    }

    if (!payload) {
        return proxyJsonResponse({
            ok: false,
            code: 'INVALID_JSON',
            error: '请求体不是有效的 JSON'
        }, 400);
    }

    const targetRaw = typeof payload.url === 'string' ? payload.url.trim() : '';
    const validatedInitialUrl = validatePublicTargetUrl(targetRaw, { allowHttp: true });
    if (!validatedInitialUrl) {
        return proxyJsonResponse({
            ok: false,
            code: 'INVALID_TARGET',
            error: '仅支持抓取合法的公网 HTTP/HTTPS 网页地址'
        }, 400);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), META_TIMEOUT_MS);

    try {
        let currentUrl = validatedInitialUrl;
        let upstreamResponse: Response | null = null;

        for (let hop = 0; hop <= META_MAX_REDIRECTS; hop++) {
            const response = await fetch(currentUrl.toString(), {
                method: 'GET',
                headers: {
                    'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
                    'User-Agent': 'Mozilla/5.0 (compatible; DataoerNavBot/1.0)'
                },
                redirect: 'manual',
                signal: controller.signal
            });

            if (response.status >= 300 && response.status < 400) {
                const location = response.headers.get('Location');
                void response.body?.cancel().catch(() => {});
                if (!location || hop === META_MAX_REDIRECTS) {
                    return proxyJsonResponse({
                        ok: false,
                        code: 'TOO_MANY_REDIRECTS',
                        error: '目标网页重定向次数过多'
                    }, 502);
                }

                let nextRawUrl: string;
                try {
                    nextRawUrl = new URL(location, currentUrl).toString();
                } catch {
                    return proxyJsonResponse({
                        ok: false,
                        code: 'INVALID_REDIRECT',
                        error: '目标网页重定向地址无效'
                    }, 502);
                }

                const nextValidated = validatePublicTargetUrl(nextRawUrl, { allowHttp: true });
                if (!nextValidated) {
                    return proxyJsonResponse({
                        ok: false,
                        code: 'INVALID_TARGET',
                        error: '目标网页尝试重定向到不允许的地址'
                    }, 502);
                }

                currentUrl = nextValidated;
                continue;
            }

            upstreamResponse = response;
            break;
        }

        if (!upstreamResponse) {
            return proxyJsonResponse({
                ok: false,
                code: 'UPSTREAM_UNREACHABLE',
                error: '未能获取目标网页响应'
            }, 502);
        }

        const fallbackIcons = buildFallbackIcons(currentUrl);
        if (!upstreamResponse.ok) {
            void upstreamResponse.body?.cancel().catch(() => {});
            return proxyJsonResponse({
                ok: false,
                code: 'UPSTREAM_HTTP_ERROR',
                status: upstreamResponse.status,
                error: `目标网页返回 HTTP ${upstreamResponse.status}`,
                finalUrl: currentUrl.toString(),
                icons: fallbackIcons
            }, 200);
        }

        const rawContentType = (upstreamResponse.headers.get('Content-Type') || '').toLowerCase();
        const isHtml = !rawContentType
            || rawContentType.includes('text/html')
            || rawContentType.includes('application/xhtml+xml');

        if (!isHtml) {
            void upstreamResponse.body?.cancel().catch(() => {});
            return proxyJsonResponse({
                ok: true,
                finalUrl: currentUrl.toString(),
                title: '',
                description: '',
                icons: fallbackIcons
            }, 200);
        }

        const bytes = await readPrefixResponseBytes(upstreamResponse, META_MAX_HTML_BYTES);
        const html = decodeHtmlBytes(bytes, rawContentType);
        const hostname = currentUrl.hostname.toLowerCase();
        const faviconProxyUrl = FAVICON_HOSTNAME_PATTERN.test(hostname)
            ? `${FAVICON_PATH_PREFIX}${hostname}`
            : undefined;

        const extracted = extractSiteMetadataFromHtml(html, currentUrl.toString(), {
            isAllowedIconUrl: (raw) => validatePublicTargetUrl(raw, { allowHttp: true }) !== null,
            faviconProxyUrl
        });

        return proxyJsonResponse({
            ok: true,
            finalUrl: currentUrl.toString(),
            title: extracted.title,
            description: extracted.description,
            icons: extracted.icons.length > 0 ? extracted.icons : fallbackIcons
        }, 200);
    } catch (error) {
        if ((error instanceof DOMException && error.name === 'AbortError') ||
            (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError')) {
            return proxyJsonResponse({
                ok: false,
                code: 'UPSTREAM_TIMEOUT',
                error: '目标网页响应超时（8 秒）'
            }, 504);
        }
        return proxyJsonResponse({
            ok: false,
            code: 'UPSTREAM_UNREACHABLE',
            error: '无法连接到目标网页，请检查地址是否正确'
        }, 502);
    } finally {
        clearTimeout(timer);
    }
}

export async function handleIconLibraryFetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') {
        return new Response(null, {
            status: 405,
            headers: {
                Allow: 'POST',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    }

    const writeAuth = await authenticateWritePassword(request, env);
    if (!writeAuth.ok) {
        if (writeAuth.rateLimited) return rateLimitResponse(writeAuth.retryAfterSeconds);
        return proxyJsonResponse({
            ok: false,
            code: 'ICON_LIBRARY_AUTH_REQUIRED',
            error: '请先在「数据」设置中填写同步密码解锁站长权限'
        }, 401);
    }

    const contentLengthHeader = request.headers.get('Content-Length');
    if (contentLengthHeader) {
        const declaredLength = Number(contentLengthHeader);
        if (!Number.isNaN(declaredLength) && declaredLength > ICON_LIB_MAX_REQUEST_BODY_BYTES) {
            return proxyJsonResponse({
                ok: false,
                code: 'PAYLOAD_TOO_LARGE',
                error: '请求体超过大小限制'
            }, 413);
        }
    }

    let rawRequestText = '';
    try {
        rawRequestText = await request.text();
    } catch {
        return proxyJsonResponse({
            ok: false,
            code: 'INVALID_BODY',
            error: '无法读取请求内容'
        }, 400);
    }

    if (utf8Encoder.encode(rawRequestText).byteLength > ICON_LIB_MAX_REQUEST_BODY_BYTES) {
        return proxyJsonResponse({
            ok: false,
            code: 'PAYLOAD_TOO_LARGE',
            error: '请求体超过大小限制'
        }, 413);
    }

    let payload: { url?: unknown } | null = null;
    try {
        const parsed = JSON.parse(rawRequestText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            payload = parsed;
        }
    } catch {
        payload = null;
    }

    if (!payload) {
        return proxyJsonResponse({
            ok: false,
            code: 'INVALID_JSON',
            error: '请求体不是有效的 JSON'
        }, 400);
    }

    const targetRaw = typeof payload.url === 'string' ? payload.url.trim() : '';
    const validatedInitialUrl = validatePublicTargetUrl(targetRaw, { allowHttp: true });
    if (!validatedInitialUrl) {
        return proxyJsonResponse({
            ok: false,
            code: 'INVALID_TARGET',
            error: '仅支持拉取合法的公网 HTTP/HTTPS 图标库地址'
        }, 400);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ICON_LIB_TIMEOUT_MS);

    try {
        let currentUrl = validatedInitialUrl;
        let upstreamResponse: Response | null = null;

        for (let hop = 0; hop <= ICON_LIB_MAX_REDIRECTS; hop++) {
            const response = await fetch(currentUrl.toString(), {
                method: 'GET',
                headers: {
                    'Accept': 'application/json, text/plain;q=0.8, */*;q=0.1',
                    'User-Agent': 'Mozilla/5.0 (compatible; DataoerNavBot/1.0)'
                },
                redirect: 'manual',
                signal: controller.signal
            });

            if (response.status >= 300 && response.status < 400) {
                const location = response.headers.get('Location');
                void response.body?.cancel().catch(() => {});
                if (!location || hop === ICON_LIB_MAX_REDIRECTS) {
                    return proxyJsonResponse({
                        ok: false,
                        code: 'TOO_MANY_REDIRECTS',
                        error: '图标库地址重定向次数过多'
                    }, 502);
                }

                let nextRawUrl: string;
                try {
                    nextRawUrl = new URL(location, currentUrl).toString();
                } catch {
                    return proxyJsonResponse({
                        ok: false,
                        code: 'INVALID_REDIRECT',
                        error: '图标库重定向地址无效'
                    }, 502);
                }

                const nextValidated = validatePublicTargetUrl(nextRawUrl, { allowHttp: true });
                if (!nextValidated) {
                    return proxyJsonResponse({
                        ok: false,
                        code: 'INVALID_TARGET',
                        error: '图标库尝试重定向到不允许的地址'
                    }, 502);
                }

                currentUrl = nextValidated;
                continue;
            }

            upstreamResponse = response;
            break;
        }

        if (!upstreamResponse) {
            return proxyJsonResponse({
                ok: false,
                code: 'UPSTREAM_UNREACHABLE',
                error: '未能从第三方图标库获取响应'
            }, 502);
        }

        if (!upstreamResponse.ok) {
            void upstreamResponse.body?.cancel().catch(() => {});
            return proxyJsonResponse({
                ok: false,
                code: 'UPSTREAM_HTTP_ERROR',
                status: upstreamResponse.status,
                error: `第三方图标库返回 HTTP ${upstreamResponse.status}`
            }, 502);
        }

        const rawJsonText = await readBoundedResponseText(upstreamResponse, ICON_LIB_MAX_RESPONSE_BYTES);
        let parsedJson: unknown;
        try {
            parsedJson = JSON.parse(rawJsonText);
        } catch {
            return proxyJsonResponse({
                ok: false,
                code: 'INVALID_UPSTREAM_JSON',
                error: '第三方图标库返回内容不是有效的 JSON'
            }, 422);
        }

        return proxyJsonResponse({
            ok: true,
            finalUrl: currentUrl.toString(),
            data: parsedJson
        }, 200);
    } catch (error) {
        if (error instanceof Error && error.message === 'RESPONSE_TOO_LARGE') {
            return proxyJsonResponse({
                ok: false,
                code: 'RESPONSE_TOO_LARGE',
                error: '第三方图标库索引体积超过 2MB 限制'
            }, 502);
        }
        if ((error instanceof DOMException && error.name === 'AbortError') ||
            (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError')) {
            return proxyJsonResponse({
                ok: false,
                code: 'UPSTREAM_TIMEOUT',
                error: '第三方图标库拉取超时（10 秒）'
            }, 504);
        }
        return proxyJsonResponse({
            ok: false,
            code: 'UPSTREAM_UNREACHABLE',
            error: 'Worker 无法连接到该图标库地址，请检查链接是否正确'
        }, 502);
    } finally {
        clearTimeout(timer);
    }
}
