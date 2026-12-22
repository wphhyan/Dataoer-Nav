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

export async function isPasswordAuthenticated(request: Request, env: Env): Promise<boolean> {
    if (!isWriteAuthConfigured(env)) {
        return isLocalDevHost(request);
    }
    const authHeader = request.headers.get('X-Sync-Password');
    const configuredPassword = env.SYNC_PASSWORD;
    if (authHeader === null || configuredPassword === undefined) return false;
    return timingSafeEqualStrings(authHeader, configuredPassword);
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
    return raw.filter((record: any) => (
        record
        && typeof record.id === 'string'
        && typeof record.hash === 'string'
        && Array.isArray(record.scopes)
    )) as ApiTokenRecord[];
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
    if (!env.VIEW_PASSWORD || env.VIEW_PASSWORD.trim() === '') {
        return false;
    }
    const authHeader = request.headers.get('X-View-Password');
    if (authHeader === null) return false;
    return timingSafeEqualStrings(authHeader, env.VIEW_PASSWORD);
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

export function buildPublicSiteSettings(settings: any): any {
    if (!settings || typeof settings !== 'object') return settings;
    const { widgets: _widgets, ...rest } = settings;
    return rest;
}

export function buildSafeData(data: YNavSyncData, includeHidden: boolean): YNavSyncData {
    if (includeHidden) {
        return {
            links: data.links,
            categories: data.categories,
            searchConfig: data.searchConfig,
            siteSettings: buildPublicSiteSettings(data.siteSettings),
            schemaVersion: data.schemaVersion,
            privateVault: undefined,
            aiConfig: undefined,
            meta: buildPublicMeta(data.meta)
        };
    }

    const allCategories = (data.categories || []) as any[];
    const categoryById = new Map<string, any>();
    allCategories.forEach((cat: any) => {
        if (cat?.id) categoryById.set(cat.id, cat);
    });

    // 隐藏需要沿着祖先链递归穿透（带visited防环），任意祖先隐藏则子孙分类及链接一并隐藏
    const isCategoryOrAncestorHidden = (cat: any): boolean => {
        const visited = new Set<string>();
        let current: any = cat;
        while (current) {
            if (current.hidden) return true;
            if (!current.parentId || visited.has(current.parentId)) return false;
            visited.add(current.parentId);
            current = categoryById.get(current.parentId);
        }
        return false;
    };

    const visibleCategories = allCategories.filter((c: any) => !isCategoryOrAncestorHidden(c));
    const visibleCategoryIds = new Set(visibleCategories.map((c: any) => c.id));
    const visibleLinks = (data.links || []).filter((l: any) => {
        if (l?.hidden) return false;
        if (l?.categoryId && !visibleCategoryIds.has(l.categoryId)) return false;
        return true;
    });

    return {
        links: visibleLinks,
        categories: visibleCategories,
        searchConfig: data.searchConfig,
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
