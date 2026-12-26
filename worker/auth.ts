import { validatePublicTargetUrl } from './http';
import {
    API_TOKEN_PREFIX,
    ApiTokenRecord,
    ApiTokenScope,
    Env,
    KV_API_TOKENS_KEY,
    KV_LEGACY_MAIN_DATA_KEY,
    KV_MAIN_DATA_KEY,
    PublicApiTokenRecord,
    SyncMetadata,
    WorkerCategory,
    WorkerSiteSettings,
    YNavSyncData,
    utf8Encoder
} from './types';

export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
    const [hashA, hashB] = await Promise.all([
        crypto.subtle.digest('SHA-256', utf8Encoder.encode(a)),
        crypto.subtle.digest('SHA-256', utf8Encoder.encode(b))
    ]);

    const subtleAny = crypto.subtle as SubtleCrypto & {
        timingSafeEqual?: (left: ArrayBuffer | ArrayBufferView, right: ArrayBuffer | ArrayBufferView) => boolean;
    };
    if (typeof subtleAny.timingSafeEqual === 'function') {
        return subtleAny.timingSafeEqual(hashA, hashB);
    }

    const bytesA = new Uint8Array(hashA);
    const bytesB = new Uint8Array(hashB);
    let diff = 0;
    for (let i = 0; i < bytesA.length; i++) {
        diff |= bytesA[i] ^ bytesB[i];
    }
    return diff === 0;
}

export async function sha256Hex(value: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', utf8Encoder.encode(value));
    return Array.from(new Uint8Array(digest))
        .map(byte => byte.toString(16).padStart(2, '0'))
        .join('');
}

export function randomUrlSafeToken(byteLength = 24): string {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    let binary = '';
    bytes.forEach(byte => {
        binary += String.fromCharCode(byte);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function isWriteAuthConfigured(env: Env): boolean {
    return !!(env.SYNC_PASSWORD && env.SYNC_PASSWORD.trim() !== '');
}

/**
 * 本地开发（wrangler dev / vite 代理到 localhost）且未配置密码时允许写入，
 * 线上域名一律 fail-closed，避免漏配 Secret 时整个站点对任何人可写。
 */
export function isLocalDevHost(request: Request): boolean {
    try {
        const hostname = new URL(request.url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
        return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
    } catch {
        return false;
    }
}

export const AUTH_FAILURE_MAX_ATTEMPTS = 10;
export const AUTH_FAILURE_WINDOW_MS = 60_000;
const AUTH_RATE_LIMIT_MAX_KEYS = 2_000;

export type AuthAttemptResult =
    | { ok: true }
    | { ok: false; rateLimited: false }
    | { ok: false; rateLimited: true; retryAfterSeconds: number };

const authFailures = new Map<string, { count: number; resetAt: number }>();

export function resetAuthFailureTracker(): void {
    authFailures.clear();
}

export function getClientRateLimitKey(request: Request, scope: 'sync' | 'view'): string {
    const cfIp = (request.headers.get('CF-Connecting-IP') || '').trim();
    if (cfIp) return `${scope}:${cfIp}`;
    const forwarded = (request.headers.get('X-Forwarded-For') || '').split(',')[0]?.trim();
    if (forwarded) return `${scope}:${forwarded}`;
    return `${scope}:unknown`;
}

function checkMemoryFailureLimit(key: string, now: number): { limited: false } | { limited: true; retryAfterSeconds: number } {
    const entry = authFailures.get(key);
    if (!entry) return { limited: false };
    if (now >= entry.resetAt) {
        authFailures.delete(key);
        return { limited: false };
    }
    if (entry.count >= AUTH_FAILURE_MAX_ATTEMPTS) {
        return {
            limited: true,
            retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
        };
    }
    return { limited: false };
}

function recordMemoryFailure(key: string, now: number): void {
    const existing = authFailures.get(key);
    if (existing && now < existing.resetAt) {
        existing.count += 1;
        return;
    }
    if (authFailures.size >= AUTH_RATE_LIMIT_MAX_KEYS) {
        for (const [k, entry] of authFailures) {
            if (now >= entry.resetAt) authFailures.delete(k);
        }
        if (authFailures.size >= AUTH_RATE_LIMIT_MAX_KEYS) {
            const oldestKey = authFailures.keys().next().value;
            if (oldestKey !== undefined) authFailures.delete(oldestKey);
        }
    }
    authFailures.set(key, { count: 1, resetAt: now + AUTH_FAILURE_WINDOW_MS });
}

async function checkPasswordAttempt(
    request: Request,
    env: Env,
    scope: 'sync' | 'view'
): Promise<AuthAttemptResult> {
    if (scope === 'sync') {
        if (!isWriteAuthConfigured(env)) {
            return isLocalDevHost(request) ? { ok: true } : { ok: false, rateLimited: false };
        }
    } else if (!env.VIEW_PASSWORD || env.VIEW_PASSWORD.trim() === '') {
        return { ok: false, rateLimited: false };
    }

    const headerName = scope === 'sync' ? 'X-Sync-Password' : 'X-View-Password';
    const configuredPassword = scope === 'sync' ? env.SYNC_PASSWORD : env.VIEW_PASSWORD;
    const authHeader = request.headers.get(headerName);
    // 未携带密码头属于匿名访问（如公开站长模式或首次检查 whoami），不计入暴力破解失败次数
    if (authHeader === null || authHeader === '' || configuredPassword === undefined) {
        return { ok: false, rateLimited: false };
    }

    const now = Date.now();
    const rateKey = getClientRateLimitKey(request, scope);
    const memoryCheck = checkMemoryFailureLimit(rateKey, now);
    if (memoryCheck.limited) {
        return { ok: false, rateLimited: true, retryAfterSeconds: memoryCheck.retryAfterSeconds };
    }

    const matched = await timingSafeEqualStrings(authHeader, configuredPassword);
    if (matched) {
        authFailures.delete(rateKey);
        return { ok: true };
    }

    recordMemoryFailure(rateKey, now);
    if (env.AUTH_RATE_LIMITER && typeof env.AUTH_RATE_LIMITER.limit === 'function') {
        try {
            const outcome = await env.AUTH_RATE_LIMITER.limit({ key: rateKey });
            if (!outcome.success) {
                return {
                    ok: false,
                    rateLimited: true,
                    retryAfterSeconds: Math.ceil(AUTH_FAILURE_WINDOW_MS / 1000)
                };
            }
        } catch {
            // 限流绑定异常时不阻断主流程错误响应，已由内存计数器兜底
        }
    }

    return { ok: false, rateLimited: false };
}

export function authenticateWritePassword(request: Request, env: Env): Promise<AuthAttemptResult> {
    return checkPasswordAttempt(request, env, 'sync');
}

export function authenticateViewPassword(request: Request, env: Env): Promise<AuthAttemptResult> {
    return checkPasswordAttempt(request, env, 'view');
}

export async function isPasswordAuthenticated(request: Request, env: Env): Promise<boolean> {
    const result = await authenticateWritePassword(request, env);
    return result.ok;
}

export function normalizeApiScopes(raw: unknown): ApiTokenScope[] {
    if (!Array.isArray(raw)) return ['read'];
    const scopes = new Set<ApiTokenScope>();
    raw.forEach(scope => {
        if (scope === 'read' || scope === 'write') scopes.add(scope);
    });
    if (scopes.size === 0) scopes.add('read');
    return Array.from(scopes);
}

export async function loadApiTokens(env: Env): Promise<ApiTokenRecord[]> {
    const raw = await env.YNAV_WORKER_KV.get(KV_API_TOKENS_KEY, 'json');
    if (!Array.isArray(raw)) return [];
    return raw.filter((record): record is ApiTokenRecord => {
        if (!record || typeof record !== 'object') return false;
        const candidate = record as Record<string, unknown>;
        return (
            typeof candidate.id === 'string'
            && typeof candidate.hash === 'string'
            && Array.isArray(candidate.scopes)
        );
    });
}

export function toPublicApiToken(record: ApiTokenRecord): PublicApiTokenRecord {
    return {
        id: record.id,
        name: record.name,
        prefix: record.prefix,
        scopes: normalizeApiScopes(record.scopes),
        createdAt: record.createdAt
    };
}

export function getPresentedApiToken(request: Request): string | null {
    const authHeader = request.headers.get('Authorization');
    if (authHeader) {
        const match = authHeader.match(/^Bearer\s+(.+)$/i);
        if (match && match[1].trim()) return match[1].trim();
    }
    const direct = request.headers.get('X-API-Token');
    return direct && direct.trim() ? direct.trim() : null;
}

export async function authenticateApiToken(request: Request, env: Env): Promise<ApiTokenRecord | null> {
    const token = getPresentedApiToken(request);
    if (!token || !token.startsWith(API_TOKEN_PREFIX) || token.length > 160) return null;
    const hash = await sha256Hex(token);
    const records = await loadApiTokens(env);
    for (const record of records) {
        if (await timingSafeEqualStrings(record.hash, hash)) {
            return record;
        }
    }
    return null;
}

export async function isWriteAuthenticated(request: Request, env: Env): Promise<boolean> {
    if (await isPasswordAuthenticated(request, env)) return true;
    const tokenRecord = await authenticateApiToken(request, env);
    return Boolean(tokenRecord && normalizeApiScopes(tokenRecord.scopes).includes('write'));
}

export async function getWriteAuthStatus(request: Request, env: Env) {
    const passwordRequired = isWriteAuthConfigured(env);
    // API tokens are intentionally limited to the documented feed/write endpoints.
    // Full sync reads can expose AI settings and the encrypted private vault.
    const canWrite = await isPasswordAuthenticated(request, env);
    return { passwordRequired, canWrite };
}

export async function isViewAuthenticated(request: Request, env: Env): Promise<boolean> {
    const result = await authenticateViewPassword(request, env);
    return result.ok;
}

export async function getViewAuthStatus(request: Request, env: Env) {
    const viewPasswordRequired = !!(env.VIEW_PASSWORD && env.VIEW_PASSWORD.trim() !== '');
    const canView = !viewPasswordRequired ? false : await isViewAuthenticated(request, env);
    return { viewPasswordRequired, canView };
}

/**
 * 公开/只读响应只保留同步所需的版本与时间，不暴露站长设备的 deviceId / 浏览器 / 系统。
 */
export function buildPublicMeta(meta: Partial<SyncMetadata> | undefined | null): SyncMetadata {
    return {
        updatedAt: typeof meta?.updatedAt === 'number' ? meta.updatedAt : 0,
        version: typeof meta?.version === 'number' ? meta.version : 0,
        deviceId: ''
    };
}

export function buildPublicSiteSettings(settings: WorkerSiteSettings | undefined): WorkerSiteSettings | undefined {
    if (!settings || typeof settings !== 'object') return undefined;
    const { siteMode, title, navTitle, favicon, cardStyle, language, navigationLayout,
        contentMaxWidth, accentColor, grayScale, closeOnBackdrop, dashboardHeaderVersion,
        showGreeting, showClock, showClockSeconds, showHitokoto, showTags } = settings;
    return { siteMode, title, navTitle, favicon: publicIcon(favicon), cardStyle, language,
        navigationLayout, contentMaxWidth, accentColor, grayScale, closeOnBackdrop,
        dashboardHeaderVersion, showGreeting, showClock, showClockSeconds, showHitokoto, showTags };
}

function publicUrl(value: string | undefined): boolean {
    if (!value) return false;
    const url = validatePublicTargetUrl(value, { allowHttp: true });
    return !!url && !url.hostname.toLowerCase().replace(/\.$/, '').endsWith('.ts.net');
}

function publicIcon(icon?: string): string | undefined {
    if (!icon) return undefined;
    if (icon.startsWith('/favicon/')) {
        return publicUrl('https://' + icon.slice('/favicon/'.length)) ? icon : undefined;
    }
    if (icon.startsWith('data:image/') || /^[a-zA-Z0-9_-]+$/.test(icon)) return icon;
    return publicUrl(icon) ? icon : undefined;
}

/**
 * 隐藏状态沿祖先链递归穿透（带 visited 防环），任意祖先隐藏则子孙分类及链接一并隐藏。
 */
export function isCategoryOrAncestorHidden(
    cat: WorkerCategory | undefined,
    categoryById: Map<string, WorkerCategory>
): boolean {
    const visited = new Set<string>();
    let current: WorkerCategory | undefined = cat;
    while (current) {
        if (current.hidden) return true;
        if (!current.parentId || visited.has(current.parentId)) return false;
        visited.add(current.parentId);
        current = categoryById.get(current.parentId);
    }
    return false;
}

export function buildSafeData(data: YNavSyncData, includeHidden: boolean): YNavSyncData {
    const allCategories = data.categories || [];
    const categoryById = new Map<string, WorkerCategory>();
    allCategories.forEach((cat) => {
        if (cat?.id) categoryById.set(cat.id, cat);
    });

    const visibleCategories = allCategories.filter((c) => includeHidden || !isCategoryOrAncestorHidden(c, categoryById));
    const visibleCategoryIds = new Set(visibleCategories.map((c) => c.id));
    const visibleLinks = (data.links || []).filter((l) => {
        if ((!includeHidden && l?.hidden) || !publicUrl(l?.url)) return false;
        if (l?.categoryId && !visibleCategoryIds.has(l.categoryId)) return false;
        return true;
    });

    return {
        links: visibleLinks.map(({ id, title, url, icon, iconTone, description, tags,
            pinned, hidden, categoryId, createdAt, order, pinnedOrder }) => ({
            id, title, url, icon: publicIcon(icon), iconTone, description, tags,
            pinned, hidden, categoryId, createdAt, order, pinnedOrder
        })),
        categories: visibleCategories.map(({ id, name, icon, parentId, hidden }) => ({
            id, name, icon, parentId, hidden
        })),
        siteSettings: buildPublicSiteSettings(data.siteSettings),
        schemaVersion: data.schemaVersion,
        privateVault: undefined,
        aiConfig: undefined,
        meta: buildPublicMeta(data.meta)
    };
}

export async function loadCurrentData(env: Env): Promise<YNavSyncData | null> {
    const v1 = await env.YNAV_WORKER_KV.get(KV_MAIN_DATA_KEY, 'json') as YNavSyncData | null;
    if (v1) return v1;
    const legacy = await env.YNAV_WORKER_KV.get(KV_LEGACY_MAIN_DATA_KEY, 'json') as YNavSyncData | null;
    return legacy;
}
