/**
 * Shared Worker types and domain constants.
 */

export type BackupKeyMetadata = {
    name?: string;
    note?: string;
    deviceId?: string;
    updatedAt?: number;
    version?: number;
    browser?: string;
    os?: string;
    schemaVersion?: number;
};

export interface KVNamespaceInterface {
    get(key: string, type?: 'text' | 'json' | 'arrayBuffer' | 'stream'): Promise<unknown>;
    put(key: string, value: string, options?: { expirationTtl?: number; metadata?: BackupKeyMetadata }): Promise<void>;
    delete(key: string): Promise<void>;
    list(options?: { prefix?: string; cursor?: string }): Promise<{
        keys: Array<{ name: string; expiration?: number; metadata?: BackupKeyMetadata | null }>;
        list_complete?: boolean;
        cursor?: string;
    }>;
}

export interface RateLimitBinding {
    limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
    YNAV_WORKER_KV: KVNamespaceInterface;
    SYNC_PASSWORD?: string;
    VIEW_PASSWORD?: string;
    /** 可选：Cloudflare Workers 原生 Rate Limiting 绑定（[[ratelimits]]） */
    AUTH_RATE_LIMITER?: RateLimitBinding;
    /** Static Assets 绑定（对应 wrangler.toml 中 [assets] 的 binding） */
    ASSETS: Fetcher;
}

export interface SyncMetadata {
    updatedAt: number;
    deviceId: string;
    version: number;
    browser?: string;
    os?: string;
    mutationId?: string;
    revision?: string;
}

export interface WorkerCategory {
    id: string;
    name?: string;
    icon?: string;
    parentId?: string;
    hidden?: boolean;
    [key: string]: unknown;
}

export interface WorkerLink {
    id: string;
    title?: string;
    url?: string;
    icon?: string;
    iconTone?: string;
    description?: string;
    note?: string;
    tags?: string[];
    pinned?: boolean;
    hidden?: boolean;
    categoryId?: string;
    createdAt?: number;
    order?: number;
    [key: string]: unknown;
}

export interface WorkerSiteSettings {
    siteMode?: string;
    title?: string;
    navTitle?: string;
    favicon?: string;
    cardStyle?: string;
    accentColor?: string;
    grayScale?: string;
    language?: string;
    showTags?: boolean;
    widgets?: unknown;
    [key: string]: unknown;
}

export interface YNavSyncData {
    links: WorkerLink[];
    categories: WorkerCategory[];
    searchConfig?: Record<string, unknown>;
    aiConfig?: Record<string, unknown>;
    siteSettings?: WorkerSiteSettings;
    privateVault?: string;
    schemaVersion?: number;
    meta: SyncMetadata;
}

export type ApiTokenScope = 'read' | 'write';

export interface ApiTokenRecord {
    id: string;
    name: string;
    hash: string;
    prefix: string;
    scopes: ApiTokenScope[];
    createdAt: number;
}

export interface PublicApiTokenRecord {
    id: string;
    name: string;
    prefix: string;
    scopes: ApiTokenScope[];
    createdAt: number;
}

export interface ShareRecord {
    id: string;
    categoryId?: string;
    createdAt: number;
    expiresAt?: number;
}

export type BoundedJsonResult<T> =
    | { status: 'ok'; data: T }
    | { status: 'too_large' }
    | { status: 'invalid' };

export const SYNC_API_VERSION = 'v1';
export const KV_MAIN_DATA_KEY = `ynav:data:${SYNC_API_VERSION}`;
export const KV_BACKUP_PREFIX = `ynav:backup:${SYNC_API_VERSION}:`;
// Legacy (pre-versioned) keys for backward compatibility
export const KV_LEGACY_MAIN_DATA_KEY = 'ynav:data';
export const KV_LEGACY_BACKUP_PREFIX = 'ynav:backup:';
export const BACKUP_TTL_SECONDS = 30 * 24 * 60 * 60;
export const SYNC_MAX_REQUEST_BODY_BYTES = 10 * 1024 * 1024; // 10 MiB 单次同步/备份上限
export const SYNC_MAX_LINKS = 20_000;
export const SYNC_MAX_CATEGORIES = 2_000;
export const MAX_BACKUP_COUNT = 30; // 最多保留最近 30 份云端备份，避免长期堆积

// --- 开放 API Token 与只读分享 ---
export const KV_API_TOKENS_KEY = 'ynav:api-tokens:v1';
export const KV_SHARE_PREFIX = 'ynav:share:v1:';
export const API_TOKEN_PREFIX = 'ynav_';
export const API_TOKEN_MAX_COUNT = 20;
export const SHARE_MAX_COUNT = 100;
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
export const SHARE_MAX_TTL_DAYS = 365;

// --- favicon 同源代理 ---
export const FAVICON_PATH_PREFIX = '/favicon/';
export const FAVICON_HOSTNAME_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;

export const utf8Encoder = new TextEncoder();
