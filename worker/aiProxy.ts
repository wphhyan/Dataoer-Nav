import { authenticateWritePassword } from './auth';
import {
    proxyJsonResponse,
    rateLimitResponse,
    readBoundedResponseText,
    validatePublicTargetUrl
} from './http';
import { Env, utf8Encoder } from './types';

// --- AI 接口同源转发（仅站长可用，防浏览器 CORS 拦截） ---
const AI_PROXY_TIMEOUT_MS = 20000;
const AI_PROXY_MAX_REQUEST_BODY_BYTES = 256 * 1024;
const AI_PROXY_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const AI_PROXY_MAX_REDIRECTS = 2;
const AI_PROXY_ALLOWED_HEADERS = new Set(['authorization', 'x-goog-api-key', 'x-api-key', 'content-type', 'accept']);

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
