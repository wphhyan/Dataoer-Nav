import {
    extractCharsetFromContentType,
    extractCharsetFromHtmlPrefix,
    extractSiteMetadataFromHtml,
    SiteIconCandidate
} from './siteMeta';

/**
 * Dataoer Nav Cloudflare Worker 入口
 *
 * 功能:
 * 1. 处理 /api/sync 相关请求
 * 2. 其余请求交给 Static Assets 绑定托管静态资源 (SPA)
 *
 * 静态资源由 Cloudflare Static Assets 提供（见 wrangler.toml 的 [assets]）。
 * 命中资源的请求由边缘直接返回，不会调用本 Worker。
 */

// ============================================
// 类型定义
// ============================================

type BackupKeyMetadata = {
    deviceId?: string;
    updatedAt?: number;
    version?: number;
    browser?: string;
    os?: string;
    schemaVersion?: number;
};

interface KVNamespaceInterface {
    get(key: string, type?: 'text' | 'json' | 'arrayBuffer' | 'stream'): Promise<any>;
    put(key: string, value: string, options?: { expirationTtl?: number; metadata?: BackupKeyMetadata }): Promise<void>;
    delete(key: string): Promise<void>;
    list(options?: { prefix?: string; cursor?: string }): Promise<{
        keys: Array<{ name: string; expiration?: number; metadata?: BackupKeyMetadata | null }>;
        list_complete?: boolean;
        cursor?: string;
    }>;
}

interface Env {
    YNAV_WORKER_KV: KVNamespaceInterface;
    SYNC_PASSWORD?: string;
    VIEW_PASSWORD?: string;
    /** Static Assets 绑定（对应 wrangler.toml 中 [assets] 的 binding） */
    ASSETS: Fetcher;
}

interface SyncMetadata {
    updatedAt: number;
    deviceId: string;
    version: number;
    browser?: string;
    os?: string;
    mutationId?: string;
}

interface YNavSyncData {
    links: any[];
    categories: any[];
    searchConfig?: any;
    aiConfig?: any;
    siteSettings?: any;
    privateVault?: string;
    schemaVersion?: number;
    meta: SyncMetadata;
}

// ============================================
// 常量
// ============================================

const SYNC_API_VERSION = 'v1';
const KV_MAIN_DATA_KEY = `ynav:data:${SYNC_API_VERSION}`;
const KV_BACKUP_PREFIX = `ynav:backup:${SYNC_API_VERSION}:`;
// Legacy (pre-versioned) keys for backward compatibility
const KV_LEGACY_MAIN_DATA_KEY = 'ynav:data';
const KV_LEGACY_BACKUP_PREFIX = 'ynav:backup:';
const BACKUP_TTL_SECONDS = 30 * 24 * 60 * 60;
const SYNC_MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB 单次同步/备份上限
const MAX_BACKUP_COUNT = 30; // 最多保留最近 30 份云端备份，避免长期堆积

// --- 开放 API Token 与只读分享 ---
const KV_API_TOKENS_KEY = 'ynav:api-tokens:v1';
const KV_SHARE_PREFIX = 'ynav:share:v1:';
const API_TOKEN_PREFIX = 'ynav_';
const API_TOKEN_MAX_COUNT = 20;
const SHARE_MAX_COUNT = 100;
const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const SHARE_MAX_TTL_DAYS = 365;

type ApiTokenScope = 'read' | 'write';

interface ApiTokenRecord {
    id: string;
    name: string;
    hash: string;
    prefix: string;
    scopes: ApiTokenScope[];
    createdAt: number;
}

interface PublicApiTokenRecord {
    id: string;
    name: string;
    prefix: string;
    scopes: ApiTokenScope[];
    createdAt: number;
}

interface ShareRecord {
    id: string;
    categoryId?: string;
    createdAt: number;
    expiresAt?: number;
}

// --- favicon 同源代理 ---
const FAVICON_PATH_PREFIX = '/favicon/';
const FAVICON_UPSTREAM = 'https://www.faviconextractor.com/favicon/';
const FAVICON_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 天
const FAVICON_NOT_FOUND_TTL_SECONDS = 5 * 60; // 5 分钟
const FAVICON_FETCH_TIMEOUT_MS = 5000;
const FAVICON_HOSTNAME_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const SAFE_IMAGE_CONTENT_TYPE_PATTERN = /^image\/[a-z0-9.+-]+$/i;

// --- AI 接口同源转发（仅站长可用，防浏览器 CORS 拦截） ---
const AI_PROXY_TIMEOUT_MS = 20000;
const AI_PROXY_MAX_REQUEST_BODY_BYTES = 256 * 1024;
const AI_PROXY_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const AI_PROXY_MAX_REDIRECTS = 2;
const AI_PROXY_ALLOWED_HEADERS = new Set(['authorization', 'x-goog-api-key', 'x-api-key', 'content-type', 'accept']);
const AI_PROXY_BLOCKED_HOST_SUFFIXES = ['.local', '.localhost', '.internal', '.lan', '.home', '.home.arpa'];
const AI_PROXY_BLOCKED_HOSTNAMES = new Set(['localhost', 'metadata.google.internal']);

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

// --- 链接健康巡检（仅站长密码可用，只返回检查结果，不写 KV） ---
const HEALTH_CHECK_TIMEOUT_MS = 8000;
const HEALTH_CHECK_MIN_TIMEOUT_MS = 2000;
const HEALTH_CHECK_MAX_TIMEOUT_MS = 12000;
const HEALTH_CHECK_MAX_REQUEST_BODY_BYTES = 32 * 1024;
const HEALTH_CHECK_MAX_URLS = 20;
const HEALTH_CHECK_CONCURRENCY = 5;
const HEALTH_CHECK_MAX_REDIRECTS = 3;
const HEALTH_CHECK_MAX_URL_LENGTH = 2048;

// ============================================
// 辅助函数
// ============================================

function jsonResponse(data: any, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
        }
    });
}

const utf8Encoder = new TextEncoder();

async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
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

async function parseJsonBody<T>(request: Request): Promise<T | null> {
    try {
        const parsed = await request.json();
        return parsed && typeof parsed === 'object' ? (parsed as T) : null;
    } catch {
        return null;
    }
}

type BoundedJsonResult<T> =
    | { status: 'ok'; data: T }
    | { status: 'too_large' }
    | { status: 'invalid' };

async function parseBoundedJsonBody<T>(request: Request, maxBytes: number): Promise<BoundedJsonResult<T>> {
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

async function pruneOldBackups(env: Env, maxCount = MAX_BACKUP_COUNT): Promise<void> {
    if (maxCount < 1) return;
    const allKeys: Array<{ name: string; metadata?: BackupKeyMetadata | null }> = [];
    let cursor: string | undefined;
    do {
        const page = await env.YNAV_WORKER_KV.list({
            prefix: KV_BACKUP_PREFIX,
            ...(cursor ? { cursor } : {})
        });
        allKeys.push(...page.keys);
        cursor = page.list_complete === false ? page.cursor : undefined;
    } while (cursor);

    if (allKeys.length <= maxCount) return;

    allKeys.sort((a, b) => {
        const timeA = typeof a.metadata?.updatedAt === 'number' ? a.metadata.updatedAt : 0;
        const timeB = typeof b.metadata?.updatedAt === 'number' ? b.metadata.updatedAt : 0;
        if (timeA !== timeB) return timeB - timeA;
        return b.name.localeCompare(a.name);
    });

    const excess = allKeys.slice(maxCount);
    await Promise.all(
        excess.map(entry => env.YNAV_WORKER_KV.delete(entry.name).catch(() => undefined))
    );
}

async function sha256Hex(value: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', utf8Encoder.encode(value));
    return Array.from(new Uint8Array(digest))
        .map(byte => byte.toString(16).padStart(2, '0'))
        .join('');
}

function randomUrlSafeToken(byteLength = 24): string {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    let binary = '';
    bytes.forEach(byte => {
        binary += String.fromCharCode(byte);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function isWriteAuthConfigured(env: Env): boolean {
    return !!(env.SYNC_PASSWORD && env.SYNC_PASSWORD.trim() !== '');
}

/**
 * 本地开发（wrangler dev / vite 代理到 localhost）且未配置密码时允许写入，
 * 线上域名一律 fail-closed，避免漏配 Secret 时整个站点对任何人可写。
 */
function isLocalDevHost(request: Request): boolean {
    try {
        const hostname = new URL(request.url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
        return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
    } catch {
        return false;
    }
}

async function isPasswordAuthenticated(request: Request, env: Env): Promise<boolean> {
    if (!isWriteAuthConfigured(env)) {
        return isLocalDevHost(request);
    }
    const authHeader = request.headers.get('X-Sync-Password');
    const configuredPassword = env.SYNC_PASSWORD;
    if (authHeader === null || configuredPassword === undefined) return false;
    return timingSafeEqualStrings(authHeader, configuredPassword);
}

function normalizeApiScopes(raw: unknown): ApiTokenScope[] {
    if (!Array.isArray(raw)) return ['read'];
    const scopes = new Set<ApiTokenScope>();
    raw.forEach(scope => {
        if (scope === 'read' || scope === 'write') scopes.add(scope);
    });
    if (scopes.size === 0) scopes.add('read');
    return Array.from(scopes);
}

async function loadApiTokens(env: Env): Promise<ApiTokenRecord[]> {
    const raw = await env.YNAV_WORKER_KV.get(KV_API_TOKENS_KEY, 'json');
    if (!Array.isArray(raw)) return [];
    return raw.filter((record: any) => (
        record
        && typeof record.id === 'string'
        && typeof record.hash === 'string'
        && Array.isArray(record.scopes)
    )) as ApiTokenRecord[];
}

function toPublicApiToken(record: ApiTokenRecord): PublicApiTokenRecord {
    return {
        id: record.id,
        name: record.name,
        prefix: record.prefix,
        scopes: normalizeApiScopes(record.scopes),
        createdAt: record.createdAt
    };
}

function getPresentedApiToken(request: Request): string | null {
    const authHeader = request.headers.get('Authorization');
    if (authHeader) {
        const match = authHeader.match(/^Bearer\s+(.+)$/i);
        if (match && match[1].trim()) return match[1].trim();
    }
    const direct = request.headers.get('X-API-Token');
    return direct && direct.trim() ? direct.trim() : null;
}

async function authenticateApiToken(request: Request, env: Env): Promise<ApiTokenRecord | null> {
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

async function isWriteAuthenticated(request: Request, env: Env): Promise<boolean> {
    if (await isPasswordAuthenticated(request, env)) return true;
    const tokenRecord = await authenticateApiToken(request, env);
    return Boolean(tokenRecord && normalizeApiScopes(tokenRecord.scopes).includes('write'));
}

async function getWriteAuthStatus(request: Request, env: Env) {
    const passwordRequired = isWriteAuthConfigured(env);
    // API tokens are intentionally limited to the documented feed/write endpoints.
    // Full sync reads can expose AI settings and the encrypted private vault.
    const canWrite = await isPasswordAuthenticated(request, env);
    return { passwordRequired, canWrite };
}

async function isViewAuthenticated(request: Request, env: Env): Promise<boolean> {
    if (!env.VIEW_PASSWORD || env.VIEW_PASSWORD.trim() === '') {
        return false;
    }
    const authHeader = request.headers.get('X-View-Password');
    if (authHeader === null) return false;
    return timingSafeEqualStrings(authHeader, env.VIEW_PASSWORD);
}

async function getViewAuthStatus(request: Request, env: Env) {
    const viewPasswordRequired = !!(env.VIEW_PASSWORD && env.VIEW_PASSWORD.trim() !== '');
    const canView = !viewPasswordRequired ? false : await isViewAuthenticated(request, env);
    return { viewPasswordRequired, canView };
}

/**
 * 公开/只读响应只保留同步所需的版本与时间，不暴露站长设备的 deviceId / 浏览器 / 系统。
 */
function buildPublicMeta(meta: Partial<SyncMetadata> | undefined | null): SyncMetadata {
    return {
        updatedAt: typeof meta?.updatedAt === 'number' ? meta.updatedAt : 0,
        version: typeof meta?.version === 'number' ? meta.version : 0,
        deviceId: ''
    };
}

function buildPublicSiteSettings(settings: any): any {
    if (!settings || typeof settings !== 'object') return settings;
    const { widgets: _widgets, ...rest } = settings;
    return rest;
}

function buildSafeData(data: YNavSyncData, includeHidden: boolean): YNavSyncData {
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

const isBackupKeyValid = (backupKey: string) => (
    backupKey.startsWith(KV_BACKUP_PREFIX) || backupKey.startsWith(KV_LEGACY_BACKUP_PREFIX)
);

const getBackupTimestamp = (backupKey: string) => {
    if (backupKey.startsWith(KV_BACKUP_PREFIX)) return backupKey.replace(KV_BACKUP_PREFIX, '');
    if (backupKey.startsWith(KV_LEGACY_BACKUP_PREFIX)) return backupKey.replace(KV_LEGACY_BACKUP_PREFIX, '');
    return backupKey;
};

const getBackupApiVersion = (backupKey: string) => (
    backupKey.startsWith(KV_BACKUP_PREFIX) ? SYNC_API_VERSION : 'legacy'
);

async function loadCurrentData(env: Env): Promise<YNavSyncData | null> {
    const v1 = await env.YNAV_WORKER_KV.get(KV_MAIN_DATA_KEY, 'json') as YNavSyncData | null;
    if (v1) return v1;
    const legacy = await env.YNAV_WORKER_KV.get(KV_LEGACY_MAIN_DATA_KEY, 'json') as YNavSyncData | null;
    return legacy;
}

// ============================================
// API 处理函数
// ============================================

async function handleApiSync(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const action = url.searchParams.get('action');

    // CORS 预检
    if (request.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: {
                Allow: 'GET, POST, DELETE, OPTIONS',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    }

    try {
        if (request.method === 'GET') {
            if (action === 'whoami') {
                const [auth, view] = await Promise.all([
                    getWriteAuthStatus(request, env),
                    getViewAuthStatus(request, env)
                ]);
                return jsonResponse({
                    success: true,
                    apiVersion: SYNC_API_VERSION,
                    ...auth,
                    viewPasswordRequired: view.viewPasswordRequired,
                    canView: auth.canWrite ? true : view.canView
                });
            }
            if (action === 'backups') {
                if (!(await isPasswordAuthenticated(request, env))) {
                    return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
                }
                return await handleListBackups(env);
            }
            return await handleGet(request, env);
        }

        if (request.method === 'POST') {
            if (!(await isWriteAuthenticated(request, env))) {
                return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
            }
            if (action === 'backup') {
                return await handleBackup(request, env);
            }
            if (action === 'restore') {
                return await handleRestore(request, env);
            }
            return await handlePost(request, env);
        }

        if (request.method === 'DELETE') {
            if (!(await isWriteAuthenticated(request, env))) {
                return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
            }
            if (action === 'backup') {
                return await handleDeleteBackup(request, env);
            }
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
        }

        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
    } catch (error: any) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: error.message || '服务器错误' }, 500);
    }
}

async function handleGet(request: Request, env: Env): Promise<Response> {
    const data = await loadCurrentData(env);
    if (!data) {
        const auth = await getWriteAuthStatus(request, env);
        if (!auth.canWrite) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
        }
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: null, message: '云端暂无数据' });
    }
    const [auth, view] = await Promise.all([
        getWriteAuthStatus(request, env),
        getViewAuthStatus(request, env)
    ]);
    const siteMode = (data as any)?.siteSettings?.siteMode;
    const isWebmaster = siteMode === 'webmaster';

    if (!isWebmaster) {
        if (!auth.canWrite) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
        }
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data });
    }

    if (auth.canWrite) {
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data });
    }

    if (view.canView) {
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: buildSafeData(data, true) });
    }

    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: buildSafeData(data, false) });
}

async function handlePost(request: Request, env: Env): Promise<Response> {
    const parsedBody = await parseBoundedJsonBody<{ data?: YNavSyncData; expectedVersion?: number; force?: boolean }>(
        request,
        SYNC_MAX_REQUEST_BODY_BYTES
    );
    if (parsedBody.status === 'too_large') {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '同步数据超过单次写入大小上限（10 MB）' }, 413);
    }
    const body = parsedBody.status === 'ok' ? parsedBody.data : null;

    if (!body || !body.data) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: body ? '缺少 data 字段' : '请求体不是有效的 JSON' }, 400);
    }

    const existingData = await loadCurrentData(env);

    if (existingData && typeof body.data.meta?.mutationId === 'string'
        && body.data.meta.mutationId.length > 0 && body.data.meta.mutationId.length <= 128
        && body.data.meta.mutationId === existingData.meta?.mutationId
        && body.data.meta.deviceId === existingData.meta?.deviceId) {
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: existingData, message: '同步成功' });
    }

    // 版本冲突检测：缺少 expectedVersion 不再跳过检查，只有显式 force: true 才允许覆盖
    if (existingData && body.force !== true) {
        const currentVersion = existingData.meta?.version ?? 0;
        if (body.expectedVersion !== currentVersion) {
            return jsonResponse({
                success: false,
                apiVersion: SYNC_API_VERSION,
                conflict: true,
                data: existingData,
                error: '版本冲突，云端数据已被其他设备更新'
            }, 409);
        }
    }

    const newVersion = existingData ? (existingData.meta?.version ?? 0) + 1 : 1;
    const dataToSave: YNavSyncData = {
        ...body.data,
        meta: {
            ...body.data.meta,
            updatedAt: Date.now(),
            version: newVersion
        }
    };

    await env.YNAV_WORKER_KV.put(KV_MAIN_DATA_KEY, JSON.stringify(dataToSave));
    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: dataToSave, message: '同步成功' });
}

function extractBackupMetadata(data: YNavSyncData): BackupKeyMetadata {
    return {
        deviceId: data.meta?.deviceId,
        updatedAt: data.meta?.updatedAt,
        version: data.meta?.version,
        browser: data.meta?.browser,
        os: data.meta?.os,
        schemaVersion: data.schemaVersion
    };
}

async function handleBackup(request: Request, env: Env): Promise<Response> {
    const parsedBody = await parseBoundedJsonBody<{ data?: YNavSyncData }>(request, SYNC_MAX_REQUEST_BODY_BYTES);
    if (parsedBody.status === 'too_large') {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '备份数据超过单次写入大小上限（10 MB）' }, 413);
    }
    const body = parsedBody.status === 'ok' ? parsedBody.data : null;
    if (!body || !body.data) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: body ? '缺少 data 字段' : '请求体不是有效的 JSON' }, 400);
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('.')[0];
    const backupKey = `${KV_BACKUP_PREFIX}${timestamp}`;

    await env.YNAV_WORKER_KV.put(backupKey, JSON.stringify(body.data), {
        expirationTtl: BACKUP_TTL_SECONDS,
        metadata: extractBackupMetadata(body.data)
    });
    await pruneOldBackups(env);

    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, backupKey, message: `备份成功: ${backupKey}` });
}

async function handleRestore(request: Request, env: Env): Promise<Response> {
    const body = await parseJsonBody<{ backupKey?: string; deviceId?: string }>(request);
    if (!body) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请求体不是有效的 JSON' }, 400);
    }
    const backupKey = body.backupKey;

    if (!backupKey || !isBackupKeyValid(backupKey)) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '无效的备份 key' }, 400);
    }

    const backupData = await env.YNAV_WORKER_KV.get(backupKey, 'json') as YNavSyncData | null;
    if (!backupData) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '备份不存在或已过期' }, 404);
    }

    const existingData = await loadCurrentData(env);
    const now = Date.now();
    let rollbackKey: string | null = null;

    // 创建回滚点
    if (existingData) {
        const rollbackTimestamp = new Date(now).toISOString().replace(/[:.]/g, '-').split('.')[0];
        rollbackKey = `${KV_BACKUP_PREFIX}rollback-${rollbackTimestamp}`;
        const rollbackPayload: YNavSyncData = {
            ...existingData,
            meta: { ...existingData.meta, updatedAt: now, deviceId: body.deviceId || existingData.meta.deviceId }
        };
        await env.YNAV_WORKER_KV.put(rollbackKey, JSON.stringify(rollbackPayload), {
            expirationTtl: BACKUP_TTL_SECONDS,
            metadata: extractBackupMetadata(rollbackPayload)
        });
    }

    const newVersion = (existingData?.meta?.version ?? 0) + 1;
    const restoredData: YNavSyncData = {
        ...backupData,
        meta: {
            ...(backupData.meta || {}),
            mutationId: undefined,
            updatedAt: now,
            deviceId: body.deviceId || backupData.meta?.deviceId || 'unknown',
            version: newVersion
        }
    };

    await env.YNAV_WORKER_KV.put(KV_MAIN_DATA_KEY, JSON.stringify(restoredData));
    if (rollbackKey) {
        await pruneOldBackups(env);
    }
    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: restoredData, rollbackKey });
}

async function handleListBackups(env: Env): Promise<Response> {
    const allKeys: Array<{ name: string; expiration?: number; metadata?: BackupKeyMetadata | null }> = [];
    let cursor: string | undefined;

    // 统一按 ynav:backup: 前缀拉取一次即可覆盖 ynav:backup:v1: 与旧版备份
    do {
        const page = await env.YNAV_WORKER_KV.list({
            prefix: KV_LEGACY_BACKUP_PREFIX,
            ...(cursor ? { cursor } : {})
        });
        allKeys.push(...page.keys);
        cursor = page.list_complete === false ? page.cursor : undefined;
    } while (cursor);

    const v1Keys = allKeys.filter(k => k.name.startsWith(KV_BACKUP_PREFIX));
    const legacyOnlyKeys = allKeys.filter(k => !k.name.startsWith(KV_BACKUP_PREFIX));
    const keys = [...v1Keys, ...legacyOnlyKeys];

    const backups = await Promise.all(keys.map(async (key) => {
        const keyMeta = key.metadata && typeof key.metadata === 'object' ? key.metadata : null;
        const hasKeyMetadata = Boolean(
            keyMeta && (
                keyMeta.updatedAt !== undefined
                || keyMeta.version !== undefined
                || keyMeta.deviceId !== undefined
                || keyMeta.schemaVersion !== undefined
            )
        );

        let meta: Partial<SyncMetadata> | null = keyMeta;
        let schemaVersion: number | undefined = keyMeta?.schemaVersion;

        // 仅对历史上未写 KV metadata 的老备份回退一次 KV.get
        if (!hasKeyMetadata) {
            try {
                const data = await env.YNAV_WORKER_KV.get(key.name, 'json') as YNavSyncData | null;
                meta = data?.meta || null;
                schemaVersion = data?.schemaVersion;
            } catch {
                meta = null;
            }
        }

        return {
            key: key.name,
            apiVersion: getBackupApiVersion(key.name),
            timestamp: getBackupTimestamp(key.name),
            expiration: key.expiration,
            deviceId: meta?.deviceId,
            updatedAt: meta?.updatedAt,
            version: meta?.version,
            browser: meta?.browser,
            os: meta?.os,
            schemaVersion
        };
    }));

    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, backups });
}

async function handleDeleteBackup(request: Request, env: Env): Promise<Response> {
    const body = await parseJsonBody<{ backupKey?: string }>(request);
    if (!body) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请求体不是有效的 JSON' }, 400);
    }
    const backupKey = body.backupKey;
    if (!backupKey || !isBackupKeyValid(backupKey)) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '无效的备份 key' }, 400);
    }
    const existing = await env.YNAV_WORKER_KV.get(backupKey, 'json');
    if (!existing) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '备份不存在或已过期' }, 404);
    }
    await env.YNAV_WORKER_KV.delete(backupKey);
    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, message: '备份已删除' });
}

// ============================================
// favicon 同源代理
// ============================================

/**
 * GET /favicon/<host>
 *
 * 卡片图标原先直接引用 faviconextractor.com 的跨域地址：实测每个图标
 * TLS 0.65~0.81s、TTFB 1.26~1.44s、约 6.5KB，首页十几个图标会拖出数秒长尾
 * （173 条数据里最多单页 25 个图标）。
 *
 * 这里改为同源代理 + 边缘缓存：
 * - 浏览器复用主站连接，不再为图标额外握手；
 * - 同一域名全网只回源一次，之后由边缘直接返回。
 */
async function handleFavicon(request: Request, ctx: ExecutionContext): Promise<Response> {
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

// --- 静态资源 / SPA 回退 ---
/** 这些前缀下的路径缺失时必须老实返回 404，绝不能回退成 index.html */
const NO_FALLBACK_PREFIXES = ['/assets/', '/favicon/', '/api/'];

/**
 * 处理静态资源请求。
 *
 * wrangler.toml 里的 `not_found_handling = "none"`，所以未命中的路径会走到这里。
 *
 * 为什么不用平台内置的 `"single-page-application"` 兜底：
 * 它会让 `/assets/xxx.js`（已下线的旧哈希、或写错的路径）**返回 index.html 且是 200**，
 * 而 `public/_headers` 给 `/assets/*` 设了 `immutable`，于是这个 HTML 会被浏览器缓存一年，
 * 表现为"站点坏了且刷不回来"。这里把回退收进 Worker，就能对资源路径返回真正的 404，
 * 前端下次刷新即可自愈。
 *
 * 回退条件（三者同时满足才回退）：
 * 1. 方法为 GET / HEAD（导航请求）；
 * 2. Accept 里带 text/html（说明是浏览器地址栏/页面跳转，而不是 fetch、图片、脚本）；
 * 3. 路径不属于 NO_FALLBACK_PREFIXES。
 */
async function serveStatic(request: Request, env: Env): Promise<Response> {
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

// ============================================
// AI 接口同源转发（仅站长密码可用）
// ============================================

function proxyJsonResponse(data: any, status = 200): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff'
        }
    });
}

function isBlockedIpv4(hostname: string): boolean {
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

function validatePublicTargetUrl(rawUrl: string, options: { allowHttp?: boolean } = {}): URL | null {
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
    if (AI_PROXY_BLOCKED_HOSTNAMES.has(hostname)) return null;
    if (AI_PROXY_BLOCKED_HOST_SUFFIXES.some(suffix => hostname.endsWith(suffix))) return null;
    if (isBlockedIpv4(hostname)) return null;

    return parsed;
}

async function readBoundedResponseText(response: Response, maxBytes: number): Promise<string> {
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

async function handleAiProxy(request: Request, env: Env): Promise<Response> {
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

    if (!(await isPasswordAuthenticated(request, env))) {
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

// ============================================
// 网页元数据抓取（仅站长密码可用）
// ============================================

async function readPrefixResponseBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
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

async function handleSiteMeta(request: Request, env: Env): Promise<Response> {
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

    if (!(await isPasswordAuthenticated(request, env))) {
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

// ============================================
// 第三方图标库索引代理（仅站长密码可用）
// ============================================

async function handleIconLibraryFetch(request: Request, env: Env): Promise<Response> {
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

    if (!(await isPasswordAuthenticated(request, env))) {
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

// ============================================
// 链接健康巡检（仅站长密码可用）
// ============================================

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

async function handleHealthCheck(request: Request, env: Env): Promise<Response> {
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

    if (!(await isPasswordAuthenticated(request, env))) {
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

// ============================================
// 开放 API / 只读分享
// ============================================

function pickPublicSiteSettings(settings: any) {
    if (!settings || typeof settings !== 'object') return {};
    return {
        title: settings.title,
        navTitle: settings.navTitle,
        favicon: settings.favicon,
        cardStyle: settings.cardStyle,
        accentColor: settings.accentColor,
        grayScale: settings.grayScale,
        language: settings.language === 'en' ? 'en' : 'zh',
        ...(settings.showTags === true ? { showTags: true } : {})
    };
}

function getCategoryScopeIds(categories: any[], rootId?: string, includeAll = false): Set<string> {
    const ids = new Set<string>();
    if (includeAll || !rootId) {
        categories.forEach((cat: any) => {
            if (cat?.id) ids.add(String(cat.id));
        });
        return ids;
    }
    const childrenByParent = new Map<string, any[]>();
    categories.forEach((cat: any) => {
        if (!cat?.parentId) return;
        const list = childrenByParent.get(cat.parentId) || [];
        list.push(cat);
        childrenByParent.set(cat.parentId, list);
    });
    const queue = [rootId];
    const visited = new Set<string>();
    while (queue.length > 0) {
        const current = queue.shift() as string;
        if (visited.has(current)) continue;
        visited.add(current);
        ids.add(current);
        (childrenByParent.get(current) || []).forEach(child => {
            if (child?.id) queue.push(String(child.id));
        });
    }
    return ids;
}

function buildSharePayload(data: YNavSyncData, share: ShareRecord) {
    const allCategories = (data.categories || []) as any[];
    const categoryById = new Map<string, any>();
    allCategories.forEach((cat: any) => {
        if (cat?.id) categoryById.set(cat.id, cat);
    });
    const isCategoryHidden = (cat: any): boolean => {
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
    const visibleCategories = allCategories.filter((cat: any) => !isCategoryHidden(cat));
    const scopeIds = share.categoryId
        ? getCategoryScopeIds(visibleCategories, share.categoryId, false)
        : getCategoryScopeIds(visibleCategories, undefined, true);
    if (share.categoryId && !categoryById.has(share.categoryId)) {
        scopeIds.clear();
    }
    const scopedCategories = visibleCategories
        .filter((cat: any) => scopeIds.has(String(cat.id)))
        .map((cat: any) => ({
            id: cat.id,
            name: cat.name,
            icon: cat.icon,
            ...(cat.parentId ? { parentId: cat.parentId } : {})
        }));
    const scopedCategoryIds = new Set(scopedCategories.map((cat: any) => String(cat.id)));
    const links = (data.links || [])
        .filter((link: any) => !link?.hidden && scopedCategoryIds.has(String(link?.categoryId)))
        .map((link: any) => ({
            id: link.id,
            title: link.title,
            url: link.url,
            ...(link.icon ? { icon: link.icon } : {}),
            ...(link.iconTone ? { iconTone: link.iconTone } : {}),
            ...(link.description ? { description: link.description } : {}),
            ...(Array.isArray(link.tags) && link.tags.length > 0 ? { tags: link.tags } : {}),
            ...(link.pinned ? { pinned: true } : {}),
            categoryId: link.categoryId,
            createdAt: link.createdAt,
            ...(typeof link.order === 'number' ? { order: link.order } : {})
        }));
    return {
        success: true,
        apiVersion: SYNC_API_VERSION,
        generatedAt: Date.now(),
        share: {
            id: share.id,
            createdAt: share.createdAt,
            ...(share.expiresAt ? { expiresAt: share.expiresAt } : {}),
            ...(share.categoryId ? { categoryId: share.categoryId } : {})
        },
        site: pickPublicSiteSettings(data.siteSettings),
        categories: scopedCategories,
        links,
        meta: buildPublicMeta(data.meta)
    };
}

function sanitizeShareRecord(raw: any): ShareRecord | null {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !SHARE_TOKEN_PATTERN.test(raw.id)) return null;
    return {
        id: raw.id,
        ...(typeof raw.categoryId === 'string' ? { categoryId: raw.categoryId } : {}),
        createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
        ...(typeof raw.expiresAt === 'number' ? { expiresAt: raw.expiresAt } : {})
    };
}

async function handlePublicShare(request: Request, env: Env, url: URL): Promise<Response> {
    if (request.method !== 'GET') {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
    }
    let pathToken = '';
    if (url.pathname.startsWith('/api/v1/share/')) {
        try {
            pathToken = decodeURIComponent(url.pathname.slice('/api/v1/share/'.length).replace(/\/+$/, ''));
        } catch {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分享链接无效' }, 400);
        }
    }
    const token = pathToken || (url.searchParams.get('token') || '');
    if (!SHARE_TOKEN_PATTERN.test(token)) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分享链接无效' }, 400);
    }
    const raw = await env.YNAV_WORKER_KV.get(`${KV_SHARE_PREFIX}${token}`, 'json');
    const share = sanitizeShareRecord(raw);
    if (!share) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分享链接不存在或已失效' }, 404);
    }
    if (share.expiresAt && share.expiresAt <= Date.now()) {
        await env.YNAV_WORKER_KV.delete(`${KV_SHARE_PREFIX}${token}`);
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分享链接已过期' }, 410);
    }
    const data = await loadCurrentData(env);
    if (!data) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '云端暂无数据' }, 404);
    }
    return jsonResponse(buildSharePayload(data, share), 200);
}

async function handleApiTokens(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: { Allow: 'GET, POST, DELETE, OPTIONS', 'Cache-Control': 'no-store' }
        });
    }
    if (!(await isPasswordAuthenticated(request, env))) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
    }
    if (request.method === 'GET') {
        const records = await loadApiTokens(env);
        return jsonResponse({
            success: true,
            apiVersion: SYNC_API_VERSION,
            tokens: records.map(toPublicApiToken).sort((a, b) => b.createdAt - a.createdAt)
        });
    }
    if (request.method === 'POST') {
        const body = await parseJsonBody<{ name?: string; scopes?: unknown }>(request);
        if (!body) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请求体不是有效的 JSON' }, 400);
        }
        const name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : '';
        if (!name) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请填写 Token 名称' }, 400);
        }
        const records = await loadApiTokens(env);
        if (records.length >= API_TOKEN_MAX_COUNT) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: `最多创建 ${API_TOKEN_MAX_COUNT} 个 Token` }, 400);
        }
        const scopes = normalizeApiScopes(body.scopes);
        const token = `${API_TOKEN_PREFIX}${randomUrlSafeToken(24)}`;
        const record: ApiTokenRecord = {
            id: `tok_${randomUrlSafeToken(8)}`,
            name,
            hash: await sha256Hex(token),
            prefix: token.slice(0, 12),
            scopes,
            createdAt: Date.now()
        };
        records.push(record);
        await env.YNAV_WORKER_KV.put(KV_API_TOKENS_KEY, JSON.stringify(records));
        return jsonResponse({
            success: true,
            apiVersion: SYNC_API_VERSION,
            token,
            record: toPublicApiToken(record)
        }, 201);
    }
    if (request.method === 'DELETE') {
        const url = new URL(request.url);
        let id = url.searchParams.get('id') || '';
        if (!id) {
            const body = await parseJsonBody<{ id?: string }>(request);
            id = body?.id || '';
        }
        if (!id) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '缺少 id' }, 400);
        }
        const records = await loadApiTokens(env);
        const next = records.filter(record => record.id !== id);
        if (next.length === records.length) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Token 不存在' }, 404);
        }
        await env.YNAV_WORKER_KV.put(KV_API_TOKENS_KEY, JSON.stringify(next));
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION });
    }
    return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
}

async function handleApiShares(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
        return new Response(null, {
            status: 204,
            headers: { Allow: 'GET, POST, DELETE, OPTIONS', 'Cache-Control': 'no-store' }
        });
    }
    if (!(await isPasswordAuthenticated(request, env))) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
    }
    if (request.method === 'GET') {
        const listed = await env.YNAV_WORKER_KV.list({ prefix: KV_SHARE_PREFIX });
        const shares: ShareRecord[] = [];
        for (const key of listed.keys) {
            const raw = await env.YNAV_WORKER_KV.get(key.name, 'json');
            const share = sanitizeShareRecord(raw);
            if (!share) continue;
            if (share.expiresAt && share.expiresAt <= Date.now()) {
                await env.YNAV_WORKER_KV.delete(key.name);
                continue;
            }
            shares.push(share);
        }
        shares.sort((a, b) => b.createdAt - a.createdAt);
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, shares });
    }
    if (request.method === 'POST') {
        const body = await parseJsonBody<{ categoryId?: string | null; expiresInDays?: number }>(request);
        if (!body) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请求体不是有效的 JSON' }, 400);
        }
        const data = await loadCurrentData(env);
        if (!data) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '云端暂无数据，无法创建分享' }, 400);
        }
        const categoryId = typeof body.categoryId === 'string' && body.categoryId.trim()
            ? body.categoryId.trim()
            : undefined;
        if (categoryId && !(data.categories || []).some((cat: any) => cat?.id === categoryId)) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '分类不存在' }, 400);
        }
        if (categoryId) {
            const categories = (data.categories || []) as any[];
            const categoryById = new Map(categories.map((cat: any) => [cat?.id, cat]));
            let current = categoryById.get(categoryId);
            const visited = new Set<string>();
            while (current) {
                if (current.hidden) {
                    return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '隐藏分类不能创建公开分享' }, 400);
                }
                if (!current.parentId || visited.has(current.parentId)) break;
                visited.add(current.parentId);
                current = categoryById.get(current.parentId);
            }
        }
        const existingShares = await env.YNAV_WORKER_KV.list({ prefix: KV_SHARE_PREFIX });
        if (existingShares.keys.length >= SHARE_MAX_COUNT) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: `最多创建 ${SHARE_MAX_COUNT} 个分享链接` }, 400);
        }
        const requestedDays = typeof body.expiresInDays === 'number' && Number.isFinite(body.expiresInDays)
            ? Math.round(body.expiresInDays)
            : 30;
        const ttlDays = requestedDays <= 0 ? 0 : Math.min(SHARE_MAX_TTL_DAYS, Math.max(1, requestedDays));
        const now = Date.now();
        const token = randomUrlSafeToken(18);
        const record: ShareRecord = {
            id: token,
            ...(categoryId ? { categoryId } : {}),
            createdAt: now,
            ...(ttlDays > 0 ? { expiresAt: now + ttlDays * 24 * 60 * 60 * 1000 } : {})
        };
        await env.YNAV_WORKER_KV.put(`${KV_SHARE_PREFIX}${token}`, JSON.stringify(record), {
            ...(ttlDays > 0 ? { expirationTtl: ttlDays * 24 * 60 * 60 } : {})
        });
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, share: record }, 201);
    }
    if (request.method === 'DELETE') {
        const url = new URL(request.url);
        let id = url.searchParams.get('id') || '';
        if (!id) {
            const body = await parseJsonBody<{ id?: string }>(request);
            id = body?.id || '';
        }
        if (!SHARE_TOKEN_PATTERN.test(id)) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '缺少或无效的分享 ID' }, 400);
        }
        await env.YNAV_WORKER_KV.delete(`${KV_SHARE_PREFIX}${id}`);
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION });
    }
    return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
}

async function handleApiFeed(request: Request, env: Env): Promise<Response> {
    const corsHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, X-API-Token'
    };
    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: { ...corsHeaders, 'Cache-Control': 'no-store' } });
    }
    if (request.method !== 'GET') {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
    }
    const url = new URL(request.url);
    const data = await loadCurrentData(env);
    const tokenRecord = await authenticateApiToken(request, env);
    const tokenCanRead = Boolean(tokenRecord && normalizeApiScopes(tokenRecord.scopes).some(scope => scope === 'read' || scope === 'write'));
    const isWebmaster = (data?.siteSettings as any)?.siteMode === 'webmaster';
    const passwordCanWrite = await isPasswordAuthenticated(request, env);
    if (!data) {
        if (!tokenCanRead && !passwordCanWrite && !isWebmaster) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
        }
        return new Response(JSON.stringify({
            success: true,
            apiVersion: SYNC_API_VERSION,
            generatedAt: Date.now(),
            site: {},
            categories: [],
            links: [],
            meta: buildPublicMeta(undefined)
        }), {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                ...corsHeaders
            }
        });
    }
    if (!tokenCanRead && !passwordCanWrite && !isWebmaster) {
        return new Response(JSON.stringify({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }), {
            status: 401,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'no-store',
                'X-Content-Type-Options': 'nosniff',
                ...corsHeaders
            }
        });
    }
    const safeData = buildSafeData(data, false);
    const categoryFilter = url.searchParams.get('category');
    const tagFilter = (url.searchParams.get('tag') || '').trim().toLowerCase();
    const query = (url.searchParams.get('q') || '').trim().toLowerCase();
    const limitRaw = Number(url.searchParams.get('limit'));
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(500, Math.floor(limitRaw)) : 200;
    let categories = safeData.categories || [];
    let links = safeData.links || [];
    if (categoryFilter) {
        const scope = getCategoryScopeIds(categories, categoryFilter, false);
        categories = categories.filter((cat: any) => scope.has(String(cat.id)));
        links = links.filter((link: any) => scope.has(String(link.categoryId)));
    }
    if (tagFilter) {
        links = links.filter((link: any) => Array.isArray(link.tags)
            && link.tags.some((tag: unknown) => typeof tag === 'string' && tag.toLowerCase() === tagFilter));
    }
    if (query) {
        links = links.filter((link: any) => {
            const haystack = [
                link.title,
                link.url,
                link.description,
                link.note,
                ...(Array.isArray(link.tags) ? link.tags : [])
            ].filter(Boolean).join(' ').toLowerCase();
            return haystack.includes(query);
        });
    }
    links = links.slice(0, limit);
    const payload = {
        success: true,
        apiVersion: SYNC_API_VERSION,
        generatedAt: Date.now(),
        site: pickPublicSiteSettings(data.siteSettings),
        categories,
        links,
        meta: buildPublicMeta(data.meta)
    };
    return new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            ...corsHeaders
        }
    });
}

// ============================================
// 主入口
// ============================================

export default {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
        const url = new URL(request.url);

        // API 路由（精确匹配，避免 /api/sync-foo 等未知路径误命中）
        const normalizedPath = url.pathname.replace(/\/+$/, '');
        if (normalizedPath === '/api/sync' || normalizedPath === '/api/v1/sync') {
            return handleApiSync(request, env);
        }

        if (normalizedPath === '/api/ai-proxy' || normalizedPath === '/api/v1/ai-proxy') {
            return handleAiProxy(request, env);
        }

        if (normalizedPath === '/api/meta' || normalizedPath === '/api/v1/meta') {
            return handleSiteMeta(request, env);
        }

        if (normalizedPath === '/api/icon-library' || normalizedPath === '/api/v1/icon-library') {
            return handleIconLibraryFetch(request, env);
        }

        if (normalizedPath === '/api/health-check' || normalizedPath === '/api/v1/health-check') {
            return handleHealthCheck(request, env);
        }

        if (normalizedPath === '/api/feed' || normalizedPath === '/api/v1/feed') {
            return handleApiFeed(request, env);
        }

        if (normalizedPath === '/api/tokens' || normalizedPath === '/api/v1/tokens') {
            return handleApiTokens(request, env);
        }

        if (normalizedPath === '/api/shares' || normalizedPath === '/api/v1/shares') {
            return handleApiShares(request, env);
        }

        if (normalizedPath === '/api/share' || normalizedPath === '/api/v1/share' || normalizedPath.startsWith('/api/v1/share/')) {
            return handlePublicShare(request, env, url);
        }

        // favicon 同源代理（边缘缓存 30 天）
        if (url.pathname.startsWith(FAVICON_PATH_PREFIX)) {
            return handleFavicon(request, ctx);
        }

        // 静态资源（命中直接返回；未命中按需回退 index.html 或 404）
        return serveStatic(request, env);
    }
};
