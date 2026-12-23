import { authenticateWritePassword } from './auth';
import {
    proxyJsonResponse,
    rateLimitResponse,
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

// --- 网页元数据抓取（仅站长可用，沿用共享 SSRF 防护） ---
const META_TIMEOUT_MS = 8000;
const META_MAX_REQUEST_BODY_BYTES = 8 * 1024;
const META_MAX_HTML_BYTES = 128 * 1024;
const META_MAX_REDIRECTS = 3;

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
