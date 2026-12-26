import { backupFingerprint, restorePreview } from './restorePreview';
import {
    authenticateApiToken,
    authenticateViewPassword,
    authenticateWritePassword,
    buildSafeData,
    isWriteAuthConfigured,
    loadCurrentData,
    normalizeApiScopes
} from './auth';
import { jsonResponse, parseBoundedJsonBody, parseJsonBody, rateLimitResponse } from './http';
import {
    BACKUP_TTL_SECONDS,
    BackupKeyMetadata,
    Env,
    KV_BACKUP_PREFIX,
    KV_LEGACY_BACKUP_PREFIX,
    KV_MAIN_DATA_KEY,
    MAX_BACKUP_COUNT,
    SYNC_API_VERSION,
    SYNC_MAX_CATEGORIES,
    SYNC_MAX_LINKS,
    SYNC_MAX_REQUEST_BODY_BYTES,
    SyncMetadata,
    YNavSyncData
} from './types';

const KV_RECOVERY_PREFIX = 'ynav:recovery:v1:';
const RECOVERY_TTL_SECONDS = 24 * 60 * 60;
const syncWrites = new WeakMap<Env['YNAV_WORKER_KV'], Promise<unknown>>();

async function serializeSyncWrite<T>(env: Env, write: () => Promise<T>): Promise<T> {
    const kv = env.YNAV_WORKER_KV;
    const previous = syncWrites.get(kv);
    const promise = (previous ?? Promise.resolve()).catch(() => undefined).then(write);
    syncWrites.set(kv, promise);
    try {
        return await promise;
    } finally {
        if (syncWrites.get(kv) === promise) syncWrites.delete(kv);
    }
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => (
    Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const BACKUP_KEY_TIMESTAMP_RE = /^(?:(?:rollback|auto)-)?(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})(?:-(\d{1,3}))?Z$/;

export function parseBackupKeyTime(backupKey: string): number | null {
    const raw = getBackupTimestamp(backupKey);
    const match = raw.match(BACKUP_KEY_TIMESTAMP_RE);
    if (!match) return null;
    const [, datePart, hour, minute, second, ms] = match;
    const iso = `${datePart}T${hour}:${minute}:${second}.${(ms || '0').padStart(3, '0')}Z`;
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) ? parsed : null;
}

export function validateSyncDataShape(input: unknown): { ok: true; data: YNavSyncData } | { ok: false; error: string } {
    if (!isPlainObject(input)) {
        return { ok: false, error: '同步数据格式无效：data 必须是对象' };
    }
    if (!Array.isArray(input.links)) {
        return { ok: false, error: '同步数据格式无效：links 必须是数组' };
    }
    if (!Array.isArray(input.categories)) {
        return { ok: false, error: '同步数据格式无效：categories 必须是数组' };
    }
    if (input.links.length > SYNC_MAX_LINKS) {
        return { ok: false, error: `链接数量超过上限（最多 ${SYNC_MAX_LINKS} 条）` };
    }
    if (input.categories.length > SYNC_MAX_CATEGORIES) {
        return { ok: false, error: `分类数量超过上限（最多 ${SYNC_MAX_CATEGORIES} 个）` };
    }
    for (const item of input.links) {
        if (!isPlainObject(item) || typeof item.id !== 'string' || item.id.trim() === '' || typeof item.url !== 'string') {
            return { ok: false, error: '同步数据格式无效：链接项必须包含有效的 id 与 url' };
        }
    }
    for (const item of input.categories) {
        if (!isPlainObject(item) || typeof item.id !== 'string' || item.id.trim() === '' || typeof item.name !== 'string') {
            return { ok: false, error: '同步数据格式无效：分类项必须包含有效的 id 与 name' };
        }
    }
    if (input.meta !== undefined && !isPlainObject(input.meta)) {
        return { ok: false, error: '同步数据格式无效：meta 必须是对象' };
    }
    if (input.searchConfig !== undefined && input.searchConfig !== null && !isPlainObject(input.searchConfig)) {
        return { ok: false, error: '同步数据格式无效：searchConfig 必须是对象' };
    }
    if (input.aiConfig !== undefined && input.aiConfig !== null && !isPlainObject(input.aiConfig)) {
        return { ok: false, error: '同步数据格式无效：aiConfig 必须是对象' };
    }
    if (input.siteSettings !== undefined && input.siteSettings !== null && !isPlainObject(input.siteSettings)) {
        return { ok: false, error: '同步数据格式无效：siteSettings 必须是对象' };
    }
    if (input.privateVault !== undefined && input.privateVault !== null && typeof input.privateVault !== 'string') {
        return { ok: false, error: '同步数据格式无效：privateVault 必须是字符串' };
    }
    return { ok: true, data: input as unknown as YNavSyncData };
}

const isBackupKeyValid = (backupKey: string) => (
    backupKey.startsWith(KV_BACKUP_PREFIX) || backupKey.startsWith(KV_LEGACY_BACKUP_PREFIX)
    || /^ynav:recovery:v1:\d{13}-[a-f0-9-]{36}$/.test(backupKey)
);

const getBackupTimestamp = (backupKey: string) => {
    if (backupKey.startsWith(KV_RECOVERY_PREFIX)) {
        const time = Number(backupKey.slice(KV_RECOVERY_PREFIX.length, KV_RECOVERY_PREFIX.length + 13));
        return new Date(time).toISOString().replace(/[:.]/g, '-');
    }
    if (backupKey.startsWith(KV_BACKUP_PREFIX)) return backupKey.replace(KV_BACKUP_PREFIX, '');
    if (backupKey.startsWith(KV_LEGACY_BACKUP_PREFIX)) return backupKey.replace(KV_LEGACY_BACKUP_PREFIX, '');
    return backupKey;
};

const getBackupApiVersion = (backupKey: string) => (
    backupKey.startsWith(KV_BACKUP_PREFIX) ? SYNC_API_VERSION : 'legacy'
);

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
        const keyTimeA = parseBackupKeyTime(a.name);
        const keyTimeB = parseBackupKeyTime(b.name);
        if (keyTimeA !== null && keyTimeB !== null && keyTimeA !== keyTimeB) {
            return keyTimeB - keyTimeA;
        }
        const timeA = keyTimeA ?? (typeof a.metadata?.updatedAt === 'number' ? a.metadata.updatedAt : 0);
        const timeB = keyTimeB ?? (typeof b.metadata?.updatedAt === 'number' ? b.metadata.updatedAt : 0);
        if (timeA !== timeB) return timeB - timeA;
        return b.name.localeCompare(a.name);
    });

    const excess = allKeys.slice(maxCount);
    await Promise.all(
        excess.map(entry => env.YNAV_WORKER_KV.delete(entry.name).catch(() => undefined))
    );
}

async function handleGet(request: Request, env: Env): Promise<Response> {
    const data = await loadCurrentData(env);
    if (!data) {
        const writeAuth = await authenticateWritePassword(request, env);
        if (!writeAuth.ok) {
            if (writeAuth.rateLimited) return rateLimitResponse(writeAuth.retryAfterSeconds);
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
        }
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: null, message: '云端暂无数据' });
    }
    const writeAuth = await authenticateWritePassword(request, env);
    if (!writeAuth.ok && writeAuth.rateLimited) {
        return rateLimitResponse(writeAuth.retryAfterSeconds);
    }
    const siteMode = data.siteSettings?.siteMode;
    const isWebmaster = siteMode === 'webmaster';

    if (!isWebmaster) {
        if (!writeAuth.ok) {
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
        }
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data });
    }

    if (writeAuth.ok) {
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data });
    }

    const viewAuth = await authenticateViewPassword(request, env);
    if (!viewAuth.ok && viewAuth.rateLimited) {
        return rateLimitResponse(viewAuth.retryAfterSeconds);
    }

    if (viewAuth.ok) {
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: buildSafeData(data, true) });
    }

    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: buildSafeData(data, false) });
}

function hasVersionConflict(existing: YNavSyncData, expectedVersion?: number, expectedRevision?: string): boolean {
    return expectedVersion !== (existing.meta?.version ?? 0)
        || (expectedRevision !== undefined && expectedRevision !== existing.meta?.revision);
}

async function savePreWriteBackup(env: Env, previous: YNavSyncData, next: YNavSyncData, now: number): Promise<void> {
    const date = new Date(now).toISOString().slice(0, 10);
    const dailyKey = `${KV_BACKUP_PREFIX}auto-${date}T00-00-00Z`;
    const nextIds = new Set(next.links.map(link => link.id));
    const previousIds = new Set(previous.links.map(link => link.id));
    const removed = previous.links.filter(link => !nextIds.has(link.id)).length;
    const added = next.links.filter(link => !previousIds.has(link.id)).length;
    const bulkChange = removed >= 10 || added >= 10 || (removed > 0 && next.links.length === 0);
    const dayAlreadyBackedUp = await env.YNAV_WORKER_KV.get(dailyKey, 'json') !== null;
    if (dayAlreadyBackedUp && !bulkChange) return;
    const timestamp = new Date(now).toISOString().replace(/[:.]/g, '-');
    const key = dayAlreadyBackedUp ? `${KV_BACKUP_PREFIX}auto-${timestamp}` : dailyKey;
    await env.YNAV_WORKER_KV.put(key, JSON.stringify(previous), {
        expirationTtl: BACKUP_TTL_SECONDS,
        metadata: extractBackupMetadata(previous)
    });
    await pruneOldBackups(env);
}

async function handlePost(request: Request, env: Env): Promise<Response> {
    const parsedBody = await parseBoundedJsonBody<{ data?: unknown; expectedVersion?: number; expectedRevision?: string; force?: boolean }>(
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

    const validated = validateSyncDataShape(body.data);
    if (!validated.ok) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: validated.error }, 400);
    }
    const incomingData = validated.data;

    const existingData = await loadCurrentData(env);

    if (existingData && typeof incomingData.meta?.mutationId === 'string'
        && incomingData.meta.mutationId.length > 0 && incomingData.meta.mutationId.length <= 128
        && incomingData.meta.mutationId === existingData.meta?.mutationId
        && incomingData.meta.deviceId === existingData.meta?.deviceId) {
        return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: existingData, message: '同步成功' });
    }

    // 版本冲突检测：缺少 expectedVersion 不再跳过检查，只有显式 force: true 才允许覆盖
    if (existingData && body.force !== true) {
        const currentVersion = existingData.meta?.version ?? 0;
        if (hasVersionConflict(existingData, body.expectedVersion, body.expectedRevision)) {
            return jsonResponse({
                success: false,
                apiVersion: SYNC_API_VERSION,
                conflict: true,
                currentVersion,
                lastUpdatedBy: {
                    deviceId: existingData.meta?.deviceId,
                    browser: existingData.meta?.browser,
                    os: existingData.meta?.os,
                    updatedAt: existingData.meta?.updatedAt
                },
                data: existingData,
                error: '版本冲突，云端数据已被其他设备更新'
            }, 409);
        }
    }

    const now = Date.now();
    const revision = crypto.randomUUID();
    const newVersion = existingData ? (existingData.meta?.version ?? 0) + 1 : 1;
    const dataToSave: YNavSyncData = {
        ...incomingData,
        meta: {
            ...incomingData.meta,
            updatedAt: now,
            version: newVersion,
            revision
        }
    };

    if (existingData) await savePreWriteBackup(env, existingData, dataToSave, now);

    // KV cannot atomically compare and write across locations. Keep each
    // accepted candidate under a distinct key so racing writes are recoverable.
    const serialized = JSON.stringify(dataToSave);
    await env.YNAV_WORKER_KV.put(`${KV_RECOVERY_PREFIX}${now}-${revision}`, serialized, {
        expirationTtl: RECOVERY_TTL_SECONDS,
        metadata: extractBackupMetadata(dataToSave)
    });
    await env.YNAV_WORKER_KV.put(KV_MAIN_DATA_KEY, serialized);
    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, data: dataToSave, message: '同步成功' });
}

async function handleBackup(request: Request, env: Env): Promise<Response> {
    const parsedBody = await parseBoundedJsonBody<{ data?: unknown; name?: string; note?: string }>(request, SYNC_MAX_REQUEST_BODY_BYTES);
    if (parsedBody.status === 'too_large') {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '备份数据超过单次写入大小上限（10 MB）' }, 413);
    }
    const body = parsedBody.status === 'ok' ? parsedBody.data : null;
    if (!body || !body.data) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: body ? '缺少 data 字段' : '请求体不是有效的 JSON' }, 400);
    }

    const validated = validateSyncDataShape(body.data);
    if (!validated.ok) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: validated.error }, 400);
    }
    const backupPayload = validated.data;
    const metadata = extractBackupMetadata(backupPayload);
    for (const field of ['name', 'note'] as const) {
        const value = body[field];
        if (value === undefined) continue;
        if (typeof value !== 'string' || value.length > (field === 'name' ? 40 : 160)) {
            return jsonResponse({ success: false, error: 'Invalid backup label' }, 400);
        }
        if (value.trim()) metadata[field] = value.trim();
    }
    if (new TextEncoder().encode(JSON.stringify(metadata)).length > 1024) {
        return jsonResponse({ success: false, error: 'Backup metadata too large' }, 400);
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('.')[0];
    const backupKey = `${KV_BACKUP_PREFIX}${timestamp}`;

    await env.YNAV_WORKER_KV.put(backupKey, JSON.stringify(backupPayload), {
        expirationTtl: BACKUP_TTL_SECONDS,
        metadata
    });
    await pruneOldBackups(env);

    return jsonResponse({ success: true, apiVersion: SYNC_API_VERSION, backupKey, message: `备份成功: ${backupKey}` });
}

async function handleRestore(request: Request, env: Env): Promise<Response> {
    const body = await parseJsonBody<{ backupKey?: string; fingerprint?: string; deviceId?: string; expectedVersion?: number; expectedRevision?: string }>(request);
    if (!body) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '请求体不是有效的 JSON' }, 400);
    }
    const backupKey = body.backupKey;

    if (!backupKey || !isBackupKeyValid(backupKey)) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '无效的备份 key' }, 400);
    }

    const rawBackupData = await env.YNAV_WORKER_KV.get(backupKey, 'json');
    if (!rawBackupData) {
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '备份不存在或已过期' }, 404);
    }

    const validatedBackup = validateSyncDataShape(rawBackupData);
    if (!validatedBackup.ok) {
        return jsonResponse({
            success: false,
            apiVersion: SYNC_API_VERSION,
            error: `备份数据格式无效，无法恢复：${validatedBackup.error}`
        }, 400);
    }
    const backupData = validatedBackup.data;

    const existingData = await loadCurrentData(env);

    if (body.fingerprint !== undefined && (body.fingerprint !== await backupFingerprint(backupData)
        || (existingData?.meta?.version ?? 0) !== body.expectedVersion
        || (existingData?.meta?.revision ?? undefined) !== body.expectedRevision)) {
        return jsonResponse({ success: false, error: 'Preview expired' }, 409);
    }
    // 有云端数据时，恢复必须基于已知版本，避免覆盖更新。
    if (existingData) {
        const currentVersion = existingData.meta?.version ?? 0;
        if (hasVersionConflict(existingData, body.expectedVersion, body.expectedRevision)) {
            return jsonResponse({
                success: false,
                apiVersion: SYNC_API_VERSION,
                conflict: true,
                currentVersion,
                lastUpdatedBy: {
                    deviceId: existingData.meta?.deviceId,
                    browser: existingData.meta?.browser,
                    os: existingData.meta?.os,
                    updatedAt: existingData.meta?.updatedAt
                },
                data: existingData,
                error: '版本冲突，云端数据已被其他设备更新，请刷新后再恢复备份'
            }, 409);
        }
    }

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
            revision: crypto.randomUUID(),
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
    const recoveryKeys: typeof allKeys = [];
    cursor = undefined;
    do {
        const page = await env.YNAV_WORKER_KV.list({
            prefix: KV_RECOVERY_PREFIX,
            ...(cursor ? { cursor } : {})
        });
        recoveryKeys.push(...page.keys);
        cursor = page.list_complete === false ? page.cursor : undefined;
    } while (cursor);
    const recentRecovery = recoveryKeys.sort((a, b) => b.name.localeCompare(a.name)).slice(0, 10);
    const keys = [...v1Keys, ...legacyOnlyKeys, ...recentRecovery];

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
            name: keyMeta?.name,
            note: keyMeta?.note,
            kind: key.name.startsWith(KV_RECOVERY_PREFIX) ? 'recovery' : getBackupTimestamp(key.name).startsWith('auto-') ? 'automatic' : undefined,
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

export async function handleApiSync(request: Request, env: Env): Promise<Response> {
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
                const passwordRequired = isWriteAuthConfigured(env);
                const viewPasswordRequired = !!(env.VIEW_PASSWORD && env.VIEW_PASSWORD.trim() !== '');
                const [writeAuth, viewAuth] = await Promise.all([
                    authenticateWritePassword(request, env),
                    viewPasswordRequired ? authenticateViewPassword(request, env) : Promise.resolve({ ok: false as const, rateLimited: false as const })
                ]);
                if (!writeAuth.ok && writeAuth.rateLimited) {
                    return rateLimitResponse(writeAuth.retryAfterSeconds);
                }
                if (!viewAuth.ok && viewAuth.rateLimited) {
                    return rateLimitResponse(viewAuth.retryAfterSeconds);
                }
                return jsonResponse({
                    success: true,
                    apiVersion: SYNC_API_VERSION,
                    passwordRequired,
                    canWrite: writeAuth.ok,
                    viewPasswordRequired,
                    canView: writeAuth.ok ? true : viewAuth.ok
                });
            }
            if (action === 'backups' || action === 'previewBackup' || action === 'backupLinks') {
                const writeAuth = await authenticateWritePassword(request, env);
                if (!writeAuth.ok) {
                    if (writeAuth.rateLimited) return rateLimitResponse(writeAuth.retryAfterSeconds);
                    return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
                }
                if (action === 'previewBackup' || action === 'backupLinks') {
                    const key = url.searchParams.get('backupKey');
                    if (!key || !isBackupKeyValid(key)) return jsonResponse({ success: false }, 400);
                    const raw = await env.YNAV_WORKER_KV.get(key, 'json');
                    if (!raw) return jsonResponse({ success: false }, 404);
                    const target = validateSyncDataShape(raw);
                    if (!target.ok) return jsonResponse({ success: false }, 400);
                    if (action === 'backupLinks') {
                        const { links, categories } = target.data;
                        const groups = new Map(categories.map(c => [c.id, c]));
                        const items = links.filter(link => link.categoryId !== '__private__').map(link => {
                            const group = groups.get(link.categoryId ?? '');
                            const parent = group?.parentId ? groups.get(group.parentId) : undefined;
                            return {
                                title: typeof link.title === 'string' ? link.title : '',
                                url: link.url, categoryId: link.categoryId,
                                description: link.description, note: link.note, tags: link.tags,
                                icon: link.icon, iconTone: link.iconTone, routes: link.routes, pinned: link.pinned,
                                hidden: Boolean(link.hidden || !group || group.hidden || (group.parentId && (!parent || parent.hidden)))
                            };
                        });
                        return jsonResponse({ success: true, items });
                    }
                    const current = await loadCurrentData(env);
                    try {
                        const preview = restorePreview(current, target.data);
                        return jsonResponse({ success: true, preview, fingerprint: await backupFingerprint(target.data) });
                    } catch {
                        return jsonResponse({ success: false }, 422);
                    }
                }
                return await handleListBackups(env);
            }
            return await handleGet(request, env);
        }

        if (request.method === 'POST' || request.method === 'DELETE') {
            const writeAuth = await authenticateWritePassword(request, env);
            let authorized = writeAuth.ok;
            if (!writeAuth.ok) {
                if (writeAuth.rateLimited) return rateLimitResponse(writeAuth.retryAfterSeconds);
                const tokenRecord = await authenticateApiToken(request, env);
                authorized = Boolean(tokenRecord && normalizeApiScopes(tokenRecord.scopes).includes('write'));
            }
            if (!authorized) {
                return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Unauthorized' }, 401);
            }

            if (request.method === 'POST') {
                if (action === 'backup') {
                    return await handleBackup(request, env);
                }
                if (action === 'restore') {
                    return await serializeSyncWrite(env, () => handleRestore(request, env));
                }
                return await serializeSyncWrite(env, () => handlePost(request, env));
            }

            if (action === 'backup') {
                return await handleDeleteBackup(request, env);
            }
            return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
        }

        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: 'Method not allowed' }, 405);
    } catch (error) {
        console.error('[api/sync] unhandled error:', error);
        return jsonResponse({ success: false, apiVersion: SYNC_API_VERSION, error: '服务器内部错误，请稍后重试' }, 500);
    }
}
