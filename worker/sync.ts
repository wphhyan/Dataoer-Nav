import {
    buildSafeData,
    getViewAuthStatus,
    getWriteAuthStatus,
    isPasswordAuthenticated,
    isWriteAuthenticated,
    loadCurrentData
} from './auth';
import { jsonResponse, parseBoundedJsonBody, parseJsonBody } from './http';
import {
    BACKUP_TTL_SECONDS,
    BackupKeyMetadata,
    Env,
    KV_BACKUP_PREFIX,
    KV_LEGACY_BACKUP_PREFIX,
    KV_MAIN_DATA_KEY,
    MAX_BACKUP_COUNT,
    SYNC_API_VERSION,
    SYNC_MAX_REQUEST_BODY_BYTES,
    SyncMetadata,
    YNavSyncData
} from './types';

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
