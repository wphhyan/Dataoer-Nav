import { authenticateWritePassword } from './auth';
import {
    proxyJsonResponse,
    rateLimitResponse,
    readBoundedResponseText,
    validatePublicTargetUrl
} from './http';
import { Env, utf8Encoder } from './types';

// --- 第三方图标库同源代理（仅站长密码可用，沿用共享 SSRF 防护） ---
const ICON_LIB_TIMEOUT_MS = 10000;
const ICON_LIB_MAX_REQUEST_BODY_BYTES = 8 * 1024;
const ICON_LIB_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const ICON_LIB_MAX_REDIRECTS = 3;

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

