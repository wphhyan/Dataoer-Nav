import { authenticateWritePassword } from './auth';
import { proxyJsonResponse, rateLimitResponse, validatePublicTargetUrl } from './http';
import { Env, utf8Encoder } from './types';

// --- 链接健康巡检（仅站长密码可用，只返回检查结果，不写 KV） ---
const HEALTH_CHECK_TIMEOUT_MS = 8000;
const HEALTH_CHECK_MIN_TIMEOUT_MS = 2000;
const HEALTH_CHECK_MAX_TIMEOUT_MS = 12000;
const HEALTH_CHECK_MAX_REQUEST_BODY_BYTES = 32 * 1024;
const HEALTH_CHECK_MAX_URLS = 20;
const HEALTH_CHECK_CONCURRENCY = 5;
const HEALTH_CHECK_MAX_REDIRECTS = 3;
const HEALTH_CHECK_MAX_URL_LENGTH = 2048;

type HealthCheckState = 'ok' | 'dead' | 'timeout' | 'auth_required' | 'redirected' | 'blocked';

interface HealthCheckItem {
    id: string;
    url: string;
}

interface HealthCheckOutcome {
    state: HealthCheckState;
    httpStatus?: number;
    latencyMs: number;
    finalUrl?: string;
}

function normalizeHealthCompareUrl(rawUrl: string): string {
    try {
        const parsed = new URL(rawUrl);
        const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
        return `${parsed.protocol}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`;
    } catch {
        return rawUrl;
    }
}

async function probeHealthUrl(rawUrl: string, timeoutMs: number): Promise<HealthCheckOutcome> {
    const startedAt = Date.now();
    const validated = validatePublicTargetUrl(rawUrl, { allowHttp: true });
    if (!validated || rawUrl.length > HEALTH_CHECK_MAX_URL_LENGTH) {
        return { state: 'blocked', latencyMs: 0 };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const baseHeaders: Record<string, string> = {
        'Accept': '*/*',
        'User-Agent': 'Mozilla/5.0 (compatible; DataoerNavBot/1.0; LinkHealthCheck)'
    };

    try {
        let currentUrl = validated;
        let method: 'HEAD' | 'GET' = 'HEAD';
        let followedRedirect = false;

        for (let hop = 0; hop <= HEALTH_CHECK_MAX_REDIRECTS; hop++) {
            let response = await fetch(currentUrl.toString(), {
                method,
                headers: baseHeaders,
                redirect: 'manual',
                signal: controller.signal
            });

            // 部分站点拒绝 HEAD（405/501），同地址回退一次 GET
            if (method === 'HEAD' && (response.status === 405 || response.status === 501)) {
                void response.body?.cancel().catch(() => {});
                method = 'GET';
                response = await fetch(currentUrl.toString(), {
                    method: 'GET',
                    headers: { ...baseHeaders, 'Range': 'bytes=0-0' },
                    redirect: 'manual',
                    signal: controller.signal
                });
            }

            if (response.status >= 300 && response.status < 400) {
                const location = response.headers.get('Location');
                void response.body?.cancel().catch(() => {});
                if (!location) {
                    return {
                        state: 'dead',
                        httpStatus: response.status,
                        latencyMs: Date.now() - startedAt
                    };
                }
                let nextUrl: URL | null = null;
                try {
                    nextUrl = validatePublicTargetUrl(new URL(location, currentUrl).toString(), { allowHttp: true });
                } catch {
                    nextUrl = null;
                }
                if (!nextUrl) {
                    return {
                        state: 'blocked',
                        httpStatus: response.status,
                        latencyMs: Date.now() - startedAt,
                        finalUrl: currentUrl.toString()
                    };
                }
                if (hop === HEALTH_CHECK_MAX_REDIRECTS) {
                    return {
                        state: 'dead',
                        httpStatus: response.status,
                        latencyMs: Date.now() - startedAt,
                        finalUrl: nextUrl.toString()
                    };
                }
                followedRedirect = true;
                currentUrl = nextUrl;
                if (response.status === 303) method = 'GET';
                continue;
            }

            void response.body?.cancel().catch(() => {});
            const latencyMs = Date.now() - startedAt;
            const status = response.status;
            const finalUrl = currentUrl.toString();
            let state: HealthCheckState;
            if (status >= 200 && status < 300) {
                state = followedRedirect || normalizeHealthCompareUrl(finalUrl) !== normalizeHealthCompareUrl(validated.toString())
                    ? 'redirected'
                    : 'ok';
            } else if (status === 401 || status === 403) {
                state = 'auth_required';
            } else {
                state = 'dead';
            }
            return {
                state,
                httpStatus: status,
                latencyMs,
                ...(state === 'redirected' ? { finalUrl } : {})
            };
        }

        return { state: 'dead', latencyMs: Date.now() - startedAt };
    } catch (error) {
        const isAbort = (error instanceof DOMException && error.name === 'AbortError')
            || (error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError');
        return { state: isAbort ? 'timeout' : 'dead', latencyMs: Date.now() - startedAt };
    } finally {
        clearTimeout(timer);
    }
}

export async function handleHealthCheck(request: Request, env: Env): Promise<Response> {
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
            code: 'HEALTH_AUTH_REQUIRED',
            error: '请先在「数据」设置中填写同步密码解锁站长权限'
        }, 401);
    }

    const contentLengthHeader = request.headers.get('Content-Length');
    if (contentLengthHeader) {
        const declaredLength = Number(contentLengthHeader);
        if (!Number.isNaN(declaredLength) && declaredLength > HEALTH_CHECK_MAX_REQUEST_BODY_BYTES) {
            return proxyJsonResponse({ ok: false, code: 'PAYLOAD_TOO_LARGE', error: '请求体超过大小限制' }, 413);
        }
    }

    let rawRequestText = '';
    try {
        rawRequestText = await request.text();
    } catch {
        return proxyJsonResponse({ ok: false, code: 'INVALID_BODY', error: '无法读取请求内容' }, 400);
    }
    if (utf8Encoder.encode(rawRequestText).byteLength > HEALTH_CHECK_MAX_REQUEST_BODY_BYTES) {
        return proxyJsonResponse({ ok: false, code: 'PAYLOAD_TOO_LARGE', error: '请求体超过大小限制' }, 413);
    }

    let payload: { items?: unknown; timeoutMs?: unknown } | null = null;
    try {
        const parsed = JSON.parse(rawRequestText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            payload = parsed;
        }
    } catch {
        payload = null;
    }
    if (!payload || !Array.isArray(payload.items)) {
        return proxyJsonResponse({ ok: false, code: 'INVALID_JSON', error: '请求体需要包含 items 数组' }, 400);
    }
    if (payload.items.length > HEALTH_CHECK_MAX_URLS) {
        return proxyJsonResponse({
            ok: false,
            code: 'TOO_MANY_ITEMS',
            error: `单次最多检查 ${HEALTH_CHECK_MAX_URLS} 个链接`
        }, 400);
    }

    const items: HealthCheckItem[] = [];
    for (const rawItem of payload.items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const entry = rawItem as { id?: unknown; url?: unknown };
        if (typeof entry.id !== 'string' || !entry.id.trim()) continue;
        items.push({
            id: entry.id.slice(0, 128),
            url: typeof entry.url === 'string' ? entry.url.trim() : ''
        });
    }

    const requestedTimeout = typeof payload.timeoutMs === 'number' && Number.isFinite(payload.timeoutMs)
        ? Math.round(payload.timeoutMs)
        : HEALTH_CHECK_TIMEOUT_MS;
    const timeoutMs = Math.min(
        HEALTH_CHECK_MAX_TIMEOUT_MS,
        Math.max(HEALTH_CHECK_MIN_TIMEOUT_MS, requestedTimeout)
    );

    const results: Array<HealthCheckOutcome & { id: string }> = new Array(items.length);
    let cursor = 0;
    const workerCount = Math.min(HEALTH_CHECK_CONCURRENCY, Math.max(1, items.length));
    const runners = Array.from({ length: workerCount }, async () => {
        while (cursor < items.length) {
            const index = cursor;
            cursor += 1;
            const item = items[index];
            const outcome = await probeHealthUrl(item.url, timeoutMs);
            results[index] = { id: item.id, ...outcome };
        }
    });
    await Promise.all(runners);

    return proxyJsonResponse({
        ok: true,
        checkedAt: Date.now(),
        results: items.length > 0 ? results : []
    }, 200);
}
