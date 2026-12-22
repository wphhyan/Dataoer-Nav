import { BoundedJsonResult, SYNC_API_VERSION, utf8Encoder } from './types';

const BLOCKED_HOST_SUFFIXES = ['.local', '.localhost', '.internal', '.lan', '.home', '.home.arpa'];
const BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal']);

export function jsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
        }
    });
}

export function rateLimitResponse(retryAfterSeconds: number): Response {
    const safeRetry = Math.max(1, Math.ceil(retryAfterSeconds));
    return new Response(JSON.stringify({
        success: false,
        ok: false,
        proxyError: true,
        apiVersion: SYNC_API_VERSION,
        code: 'RATE_LIMITED',
        error: '密码尝试过于频繁，请稍后再试'
    }), {
        status: 429,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'Retry-After': String(safeRetry),
            'X-Content-Type-Options': 'nosniff'
        }
    });
}

export function proxyJsonResponse(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
        }
    });
}

export async function parseJsonBody<T>(request: Request): Promise<T | null> {
    try {
        const parsed = await request.json();
        return parsed && typeof parsed === 'object' ? (parsed as T) : null;
    } catch {
        return null;
    }
}

export async function parseBoundedJsonBody<T>(request: Request, maxBytes: number): Promise<BoundedJsonResult<T>> {
    const contentLengthHeader = request.headers.get('Content-Length');
    if (contentLengthHeader) {
        const declared = Number(contentLengthHeader);
        if (!Number.isNaN(declared) && declared > maxBytes) {
            return { status: 'too_large' };
        }
    }
    let rawText = '';
    try {
        rawText = await request.text();
    } catch {
        return { status: 'invalid' };
    }
    if (utf8Encoder.encode(rawText).byteLength > maxBytes) {
        return { status: 'too_large' };
    }
    try {
        const parsed = JSON.parse(rawText);
        return parsed && typeof parsed === 'object' ? { status: 'ok', data: parsed as T } : { status: 'invalid' };
    } catch {
        return { status: 'invalid' };
    }
}

export function isBlockedIpv4(hostname: string): boolean {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return false;
    const octets = hostname.split('.').map(part => Number(part));
    if (octets.some(num => Number.isNaN(num) || num < 0 || num > 255)) {
        return true;
    }
    const [a, b, c] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51 && c === 100) return true;
    if (a === 203 && b === 0 && c === 113) return true;
    if (a >= 224) return true;
    return false;
}

export function validatePublicTargetUrl(rawUrl: string, options: { allowHttp?: boolean } = {}): URL | null {
    let parsed: URL;
    try {
        parsed = new URL(rawUrl);
    } catch {
        return null;
    }

    const allowHttp = options.allowHttp === true;
    if (allowHttp) {
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    } else if (parsed.protocol !== 'https:') {
        return null;
    }
    if (parsed.username || parsed.password) return null;

    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (!hostname || hostname.length > 253) return null;
    if (hostname.includes(':') || hostname.includes('[') || hostname.includes(']')) return null;
    if (!hostname.includes('.')) return null;
    if (BLOCKED_HOSTNAMES.has(hostname)) return null;
    if (BLOCKED_HOST_SUFFIXES.some(suffix => hostname.endsWith(suffix))) return null;
    if (isBlockedIpv4(hostname)) return null;

    return parsed;
}

export async function readBoundedResponseText(response: Response, maxBytes: number): Promise<string> {
    if (!response.body) {
        const text = await response.text();
        if (utf8Encoder.encode(text).byteLength > maxBytes) {
            throw new Error('RESPONSE_TOO_LARGE');
        }
        return text;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error('RESPONSE_TOO_LARGE');
        }
        chunks.push(value);
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return new TextDecoder().decode(merged);
}

export async function readPrefixResponseBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
    if (!response.body) {
        const buf = new Uint8Array(await response.arrayBuffer());
        return buf.byteLength > maxBytes ? buf.subarray(0, maxBytes) : buf;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (totalBytes < maxBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        const remaining = maxBytes - totalBytes;
        if (value.byteLength >= remaining) {
            chunks.push(value.subarray(0, remaining));
            totalBytes += remaining;
            await reader.cancel().catch(() => {});
            break;
        }

        chunks.push(value);
        totalBytes += value.byteLength;
    }

    if (totalBytes === 0) {
        return new Uint8Array(0);
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged;
}
