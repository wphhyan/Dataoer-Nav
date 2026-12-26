/**
 * useSyncEngine - Dataoer Nav KV 同步引擎
 * 
 * 功能:
 *   - 页面加载时检测云端数据并处理冲突
 *   - 数据变更时 debounce 自动同步到 KV
 *   - 手动触发备份
 *   - 同步状态管理
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import {
    BackupLabel,
    YNavSyncData,
    SyncStatus,
    SyncConflict,
    SyncMetadata,
    LinkItem,
    Category,
    SearchConfig,
    AIConfig,
    SiteSettings
} from '../types';
import {
    SYNC_DEBOUNCE_MS,
    SYNC_OUTBOX_KEY,
    SYNC_API_ENDPOINT,
    SYNC_PASSWORD_KEY,
    SYNC_DATA_SCHEMA_VERSION,
    getDeviceId,
    getDeviceInfo
} from '../utils/constants';
import { buildAuthHeaders } from '../utils/authHeaders';
import { safeGetJsonStorage, safeGetSession, safeGetStorage, safeRemoveStorage, safeSetSession, safeSetStorage } from '../utils/storage';
import { getStoredCredential } from '../utils/credentialStorage';
import { serializeOutboxEntry } from '../utils/localPersistence';
import { mergeSyncData } from '../utils/syncDiff';
import { useDialog } from '../components/ui/DialogProvider';
import { translate } from '../i18n';
import { generateId } from '../utils/id';
import { fetchSyncJson, getSyncRetryDelay, isRetryableSyncStatus, parseSyncRetryAt, SyncTimeoutError } from '../utils/syncTransport';

export interface SyncOutboxEntry {
    data: Omit<YNavSyncData, 'meta'>;
    force: boolean;
    savedAt: number;
    attempts: number;
    mutationId: string;
    baseVersion: number;
    baseRevision?: string;
    attempted?: boolean;
    previousMutationId?: string;
    retryBlocked?: boolean;
    retryAt?: number;
}

const OUTBOX_SESSION_KEY = `${SYNC_OUTBOX_KEY}:active`;

function findOutboxKey(): string {
    const current = safeGetSession(OUTBOX_SESSION_KEY);
    if (current) return current;
    if (safeGetStorage(SYNC_OUTBOX_KEY)) return SYNC_OUTBOX_KEY;
    try {
        const keys = Object.keys(window.localStorage).filter(key => key.startsWith(`${SYNC_OUTBOX_KEY}:`));
        const pending = keys.map(key => ({ key, savedAt: safeGetJsonStorage<{ savedAt?: number }>(key, {})?.savedAt ?? 0 }));
        return pending.sort((a, b) => b.savedAt - a.savedAt)[0]?.key ?? SYNC_OUTBOX_KEY;
    } catch {
        return SYNC_OUTBOX_KEY;
    }
}

const readOutbox = (key: string): SyncOutboxEntry | null => {
    const stored = safeGetJsonStorage<SyncOutboxEntry | null>(key, null);
    if (!stored || typeof stored !== 'object' || !stored.data) return null;
    return {
        data: stored.data,
        // Legacy pending data cannot be safely rebased onto a newer shared version.
        baseVersion: Number.isSafeInteger(stored.baseVersion) ? stored.baseVersion : 0,
        baseRevision: stored.baseRevision,
        force: Boolean(stored.force),
        savedAt: typeof stored.savedAt === 'number' ? stored.savedAt : Date.now(),
        attempts: typeof stored.attempts === 'number' ? stored.attempts : 0,
        mutationId: typeof stored.mutationId === 'string' && stored.mutationId ? stored.mutationId : generateId(),
        attempted: typeof stored.attempted === 'boolean' ? stored.attempted : stored.attempts > 0,
        previousMutationId: stored.previousMutationId,
        retryBlocked: Boolean(stored.retryBlocked),
        retryAt: typeof stored.retryAt === 'number' ? stored.retryAt : undefined
    };
};

// 同步引擎配置
interface UseSyncEngineOptions {
    autoSyncEnabled?: boolean;
    getLocalSyncMeta: () => SyncMetadata | null;
    saveLocalSyncMeta: (meta: SyncMetadata) => void;
    onConflict?: (conflict: SyncConflict) => void;
    onSyncComplete?: (data: YNavSyncData, source?: 'push') => void;
    onError?: (error: string) => void;
}

// 同步引擎返回值
interface UseSyncEngineReturn {
    // 状态
    syncStatus: SyncStatus;
    lastSyncTime: number | null;
    lastError: string | null;
    outbox: SyncOutboxEntry | null;
    isOnline: boolean;

    // 操作
    pullFromCloud: () => Promise<YNavSyncData | null>;
    pushToCloud: (data: Omit<YNavSyncData, 'meta'>, force?: boolean, preSerializedData?: string) => Promise<boolean>;
    schedulePush: (data: Omit<YNavSyncData, 'meta'>, preSerializedData?: string) => void;
    createBackup: (data: Omit<YNavSyncData, 'meta'>, label?: BackupLabel) => Promise<boolean>;
    restoreBackup: (backupKey: string, fingerprint: string) => Promise<YNavSyncData | null>;
    deleteBackup: (backupKey: string) => Promise<boolean>;

    // 冲突解决
    resolveConflict: (choice: 'local' | 'remote' | 'merge', cloudFields?: ReadonlySet<string>) => void;
    reportConflict: (conflict: SyncConflict) => void;
    currentConflict: SyncConflict | null;

    // 待推送队列（outbox）
    retryOutbox: () => Promise<boolean>;
    discardOutbox: () => void;

    // 工具
    getLastPullStatus: () => number | null;
    reconcileOutbox: (data: YNavSyncData) => 'acknowledged' | 'predecessor' | null;
    getPendingOutbox: () => SyncOutboxEntry | null;
    allowOutboxRetry: () => void;
}

type PushOutcome = { type: 'synced'; data: YNavSyncData } | { type: 'conflict'; conflict: SyncConflict }
    | { type: 'error'; status: number; message: string; retryAt?: number };

const getAuthHeaders = (): HeadersInit => buildAuthHeaders({ includeJson: true, includeViewPassword: true });

const getNetworkErrorMessage = (error: unknown): string => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return translate('syncEngine.offline');
    }
    if (error instanceof SyncTimeoutError) return translate('syncEngine.timeout');
    if (error instanceof Error && error.message) return error.message;
    return translate('syncEngine.networkError');
};

const hasAutoSyncCredentials = (): boolean => {
    const host = typeof window === 'undefined' ? '' : window.location.hostname.toLowerCase();
    return Boolean(getStoredCredential(SYNC_PASSWORD_KEY).trim()) || ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);
};

export function useSyncEngine(options: UseSyncEngineOptions): UseSyncEngineReturn {
    const { notify } = useDialog();
    const { autoSyncEnabled = true, getLocalSyncMeta, saveLocalSyncMeta, onConflict, onSyncComplete, onError } = options;
    const [outboxKey] = useState(() => `${SYNC_OUTBOX_KEY}:${generateId()}`);
    const [previousOutboxKey] = useState(findOutboxKey);
    const [previousOutboxRaw] = useState(() => safeGetStorage(previousOutboxKey));
    const previousOutboxKeyRef = useRef(previousOutboxKey);

    // 状态
    const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
    const [lastSyncTime, setLastSyncTime] = useState<number | null>(null);
    const [currentConflict, setCurrentConflict] = useState<SyncConflict | null>(null);
    const [lastError, setLastError] = useState<string | null>(null);
    const [outbox, setOutbox] = useState<SyncOutboxEntry | null>(() => readOutbox(previousOutboxKey));
    const [isOnline, setIsOnline] = useState<boolean>(() => (
        typeof navigator === 'undefined' ? true : navigator.onLine !== false
    ));

    // Refs for debounce and serialized pushes
    const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const restoringRef = useRef(false);
    const outboxWriteFailedRef = useRef(false);
    const inFlightRef = useRef<Promise<boolean> | null>(null);
    const activeMutationRef = useRef<string | null>(null);
    const conflictRef = useRef<SyncConflict | null>(null);
    const autoSyncEnabledRef = useRef(autoSyncEnabled);
    autoSyncEnabledRef.current = autoSyncEnabled;
    const outboxRef = useRef<SyncOutboxEntry | null>(outbox);
    const outboxDataSignatureRef = useRef<string | null>(null);
    // 最近一次拉取结果：null=成功（含云端无数据），0=网络异常，其余为 HTTP 状态码
    const lastPullStatusRef = useRef<number | null>(null);

    useEffect(() => {
        if (!outboxRef.current) safeSetSession(OUTBOX_SESSION_KEY, outboxKey);
    }, [outboxKey]);

    const getOutboxDataSignature = useCallback((): string | null => {
        if (!outboxRef.current) return null;
        if (outboxDataSignatureRef.current === null) {
            outboxDataSignatureRef.current = JSON.stringify(outboxRef.current.data);
        }
        return outboxDataSignatureRef.current;
    }, []);

    const persistOutbox = useCallback((entry: SyncOutboxEntry | null, preSerializedData?: string) => {
        const isSameDataRef = Boolean(entry && outboxRef.current && entry.data === outboxRef.current.data);
        outboxRef.current = entry;
        setOutbox(entry);
        const signature = entry ? preSerializedData ?? (isSameDataRef ? outboxDataSignatureRef.current : null) : null;
        outboxDataSignatureRef.current = signature;
        const persisted = entry
            ? safeSetStorage(outboxKey, serializeOutboxEntry(entry, signature ?? undefined))
            : safeRemoveStorage(outboxKey);
        if (persisted) {
            safeSetSession(OUTBOX_SESSION_KEY, outboxKey);
            const previousKey = previousOutboxKeyRef.current;
            if (previousKey !== outboxKey && previousOutboxRaw !== null &&
                safeGetStorage(previousKey) === previousOutboxRaw) {
                safeRemoveStorage(previousKey);
            }
            previousOutboxKeyRef.current = outboxKey;
        }
        if (!persisted && (!outboxWriteFailedRef.current || !entry)) {
            notify(translate(entry ? 'syncEngine.outboxWriteFailed' : 'syncEngine.outboxClearFailed'), 'error');
        }
        outboxWriteFailedRef.current = !persisted;
    }, [notify, outboxKey, previousOutboxRaw]);

    const reportConflict = useCallback((conflict: SyncConflict) => {
        conflictRef.current = conflict;
        setSyncStatus('conflict');
        setCurrentConflict(conflict);
        onConflict?.(conflict);
    }, [onConflict]);

    const getLastPullStatus = useCallback(() => lastPullStatusRef.current, []);
    const getPendingOutbox = useCallback(() => outboxRef.current, []);
    const allowOutboxRetry = useCallback(() => {
        const latest = outboxRef.current;
        if (latest?.retryBlocked) persistOutbox({ ...latest, retryBlocked: false, retryAt: undefined, attempts: 0 });
    }, [persistOutbox]);

    const reconcileOutbox = useCallback((data: YNavSyncData): 'acknowledged' | 'predecessor' | null => {
        const entry = outboxRef.current;
        if (!entry || !data.meta?.mutationId || data.meta.deviceId !== getDeviceId()) return null;
        if (data.meta.mutationId === entry.mutationId) {
            saveLocalSyncMeta(data.meta);
            persistOutbox(null);
            setLastError(null);
            setSyncStatus('synced');
            return 'acknowledged';
        }
        if (data.meta.mutationId === entry.previousMutationId) {
            saveLocalSyncMeta(data.meta);
            persistOutbox({ ...entry, baseVersion: data.meta.version, baseRevision: data.meta.revision });
            return 'predecessor';
        }
        return null;
    }, [persistOutbox, saveLocalSyncMeta]);

    // 从云端拉取数据
    const pullFromCloud = useCallback(async (): Promise<YNavSyncData | null> => {
        setSyncStatus('syncing');

        try {
            const { response, result } = await fetchSyncJson(SYNC_API_ENDPOINT, {
                headers: getAuthHeaders()
            });

            if (!response.ok || !result?.success) {
                lastPullStatusRef.current = response.status;
                const message = response.status === 401
                    ? translate('syncEngine.authRequired')
                    : (result?.error || translate('syncEngine.pullFailed'));
                setLastError(message);
                setSyncStatus('error');
                onError?.(message);
                return null;
            }

            lastPullStatusRef.current = null;
            setLastError(null);

            if (!result.data) {
                // 云端无数据
                setSyncStatus(outboxRef.current ? 'pending' : 'idle');
                return null;
            }

            setSyncStatus(conflictRef.current ? 'conflict' : outboxRef.current ? 'pending' : 'synced');
            setLastSyncTime(result.data.meta.updatedAt);

            return result.data;
        } catch (error: unknown) {
            lastPullStatusRef.current = 0;
            setLastError(getNetworkErrorMessage(error));
            setSyncStatus('error');
            onError?.(getNetworkErrorMessage(error));
            return null;
        }
    }, [onError]);

    // 执行单次推送请求
    const executeSinglePush = useCallback(async (entry: SyncOutboxEntry, preferKeepalive = false): Promise<PushOutcome> => {
        setSyncStatus('syncing');
        const deviceInfo = getDeviceInfo();
        const syncData: YNavSyncData = {
            ...entry.data,
            meta: {
                updatedAt: Date.now(),
                deviceId: getDeviceId(),
                version: entry.baseVersion,
                browser: deviceInfo?.browser,
                os: deviceInfo?.os,
                mutationId: entry.mutationId
            }
        };
        const body = JSON.stringify({
            data: syncData,
            expectedVersion: entry.baseVersion,
            expectedRevision: entry.baseRevision,
            force: entry.force && !entry.attempted ? true : undefined
        });
        const keepalive = preferKeepalive && new TextEncoder().encode(body).length <= 60 * 1024;

        try {
            const { response, result } = await fetchSyncJson(SYNC_API_ENDPOINT, {
                method: 'POST',
                headers: getAuthHeaders(),
                body,
                ...(keepalive ? { keepalive: true } : {})
            });
            if (response.status === 409 && result?.conflict && result.data?.meta) {
                return { type: 'conflict', conflict: { localData: syncData, remoteData: result.data } };
            }
            if (!response.ok || !result?.success || !result.data?.meta || !Array.isArray(result.data.links) || !Array.isArray(result.data.categories)) {
                const message = response.status === 401 || response.status === 403
                    ? translate('syncEngine.authRequired')
                    : (result?.error || translate('syncEngine.pushFailed'));
                return { type: 'error', status: response.ok ? 0 : response.status, message, retryAt: parseSyncRetryAt(response.headers.get('Retry-After')) };
            }
            return { type: 'synced', data: result.data };
        } catch (error) {
            return { type: 'error', status: 0, message: getNetworkErrorMessage(error) };
        }
    }, []);

    const clearDebounce = useCallback(() => {
        if (debounceTimer.current) clearTimeout(debounceTimer.current);
        debounceTimer.current = null;
    }, []);

    const pushToCloudInternal = useCallback((preferKeepalive = false): Promise<boolean> => {
        if (conflictRef.current || restoringRef.current) return Promise.resolve(false);
        if (inFlightRef.current) return inFlightRef.current;
        if (!outboxRef.current) return Promise.resolve(true);

        const run = async () => {
            let rebased = false;
            while (outboxRef.current && !conflictRef.current) {
                const current = outboxRef.current;
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                    setLastError(translate('syncEngine.offline'));
                    setSyncStatus('pending');
                    return false;
                }
                activeMutationRef.current = current.mutationId;
                if (!current.attempted) persistOutbox({ ...current, attempted: true });
                const outcome = await executeSinglePush(current, preferKeepalive);
                const latest = outboxRef.current;
                if (outcome.type === 'synced') {
                    if (outcome.data.meta.version >= (getLocalSyncMeta()?.version ?? 0)) {
                        saveLocalSyncMeta(outcome.data.meta);
                        setLastSyncTime(outcome.data.meta.updatedAt);
                    }
                    if (!latest) return false;
                    if (latest.mutationId === current.mutationId) {
                        persistOutbox(null);
                        setLastError(null);
                        setSyncStatus('synced');
                        onSyncComplete?.(outcome.data, 'push');
                        return true;
                    }
                    if (latest.previousMutationId === current.mutationId) {
                        persistOutbox({ ...latest, baseVersion: outcome.data.meta.version, baseRevision: outcome.data.meta.revision });
                    }
                    setSyncStatus('pending');
                    if (debounceTimer.current || !autoSyncEnabledRef.current) return false;
                    rebased = false;
                    continue;
                }
                if (!latest) return false;
                if (outcome.type === 'conflict') {
                    const remote = outcome.conflict.remoteData;
                    if (!rebased && remote.meta.deviceId === getDeviceId()
                        && remote.meta.mutationId && remote.meta.mutationId === latest.previousMutationId) {
                        saveLocalSyncMeta(remote.meta);
                        persistOutbox({ ...latest, baseVersion: remote.meta.version, baseRevision: remote.meta.revision });
                        rebased = true;
                        continue;
                    }
                    clearDebounce();
                    setLastError(null);
                    reportConflict({ localData: { ...latest.data, meta: outcome.conflict.localData.meta }, remoteData: remote });
                    return false;
                }
                clearDebounce();
                persistOutbox({ ...latest, attempts: latest.attempts + 1,
                    retryBlocked: !isRetryableSyncStatus(outcome.status), retryAt: outcome.retryAt });
                setLastError(outcome.message);
                setSyncStatus('error');
                onError?.(outcome.message);
                return false;
            }
            return false;
        };

        const operation = typeof navigator !== 'undefined' && navigator.locks
            ? navigator.locks.request('ynav-cloud-write', preferKeepalive ? { ifAvailable: true } : {}, lock => lock ? run() : false)
            : run();
        const promise = operation.finally(() => {
            inFlightRef.current = null;
            activeMutationRef.current = null;
        });
        inFlightRef.current = promise;
        return promise;
    }, [clearDebounce, executeSinglePush, onError, onSyncComplete, persistOutbox, reportConflict, getLocalSyncMeta, saveLocalSyncMeta]);

    const createOutboxEntry = useCallback((data: Omit<YNavSyncData, 'meta'>, force = false): SyncOutboxEntry => {
        const previous = outboxRef.current;
        const base = getLocalSyncMeta();
        return {
            baseVersion: previous?.baseVersion ?? base?.version ?? 0,
            baseRevision: previous ? previous.baseRevision : base?.revision,
            data, force, savedAt: Date.now(), attempts: 0, mutationId: generateId(), attempted: false,
            previousMutationId: activeMutationRef.current || (previous?.attempted ? previous.mutationId : previous?.previousMutationId)
        };
    }, [getLocalSyncMeta]);

    const pushToCloud = useCallback(async (
        data: Omit<YNavSyncData, 'meta'>,
        force = false,
        preSerializedData?: string
    ): Promise<boolean> => {
        if (conflictRef.current) return false;
        clearDebounce();
        const previous = outboxRef.current;
        const nextSignature = preSerializedData ?? JSON.stringify(data);
        const samePayload = Boolean(previous && previous.force === force && getOutboxDataSignature() === nextSignature);
        persistOutbox(
            samePayload && previous
                ? { ...previous, retryBlocked: false, retryAt: undefined }
                : createOutboxEntry(data, force),
            nextSignature
        );
        return pushToCloudInternal();
    }, [clearDebounce, createOutboxEntry, getOutboxDataSignature, pushToCloudInternal, persistOutbox]);

    const schedulePush = useCallback((data: Omit<YNavSyncData, 'meta'>, preSerializedData?: string) => {
        if (conflictRef.current) return;
        const previous = outboxRef.current;
        const nextSignature = preSerializedData ?? JSON.stringify(data);
        if (previous && getOutboxDataSignature() === nextSignature) return;
        const entry = createOutboxEntry(data);
        clearDebounce();
        if (previous?.retryBlocked || previous?.attempts) {
            persistOutbox(
                { ...entry, attempts: previous.attempts, retryBlocked: previous.retryBlocked, retryAt: previous.retryAt },
                nextSignature
            );
            return;
        }
        persistOutbox(entry, nextSignature);
        if (!inFlightRef.current) setSyncStatus('pending');
        debounceTimer.current = setTimeout(() => {
            debounceTimer.current = null;
            if (autoSyncEnabledRef.current && hasAutoSyncCredentials()) void pushToCloudInternal();
        }, SYNC_DEBOUNCE_MS);
    }, [clearDebounce, createOutboxEntry, getOutboxDataSignature, pushToCloudInternal, persistOutbox]);

    // 创建备份
    const createBackup = useCallback(async (
        data: Omit<YNavSyncData, 'meta'>, label?: BackupLabel
    ): Promise<boolean> => {
        setSyncStatus('syncing');

        const deviceId = getDeviceId();
        const deviceInfo = getDeviceInfo();
        const syncData: YNavSyncData = {
            ...data,
            meta: {
                updatedAt: Date.now(),
                deviceId,
                version: getLocalSyncMeta()?.version || 0,
                browser: deviceInfo?.browser,
                os: deviceInfo?.os
            }
        };

        try {
            const { response, result } = await fetchSyncJson(`${SYNC_API_ENDPOINT}?action=backup`, {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ data: syncData, name: label?.name, note: label?.note })
            });

            if (!response.ok || !result?.success) {
                const message = response.status === 401
                    ? translate('syncEngine.authRequired')
                    : (result?.error || translate('syncEngine.backupFailed'));
                setLastError(message);
                setSyncStatus(conflictRef.current ? 'conflict' : 'error');
                onError?.(message);
                return false;
            }

            setLastError(null);
            setSyncStatus(conflictRef.current ? 'conflict' : outboxRef.current ? 'pending' : 'synced');
            return true;
        } catch (error: unknown) {
            setLastError(getNetworkErrorMessage(error));
            setSyncStatus(conflictRef.current ? 'conflict' : 'error');
            onError?.(getNetworkErrorMessage(error));
            return false;
        }
    }, [getLocalSyncMeta, onError]);

    // 从备份恢复（服务端会创建回滚点，并校验版本冲突）
    const restoreBackup = useCallback(async (backupKey: string, fingerprint: string): Promise<YNavSyncData | null> => {
        if (outboxRef.current || inFlightRef.current || restoringRef.current || conflictRef.current) {
            notify(translate('syncEngine.restorePending'), 'warning');
            return null;
        }
        restoringRef.current = true;
        setSyncStatus('syncing');
        const base = getLocalSyncMeta();
        const expectedVersion = base?.version;

        try {
            const payload = { backupKey, fingerprint, deviceId: getDeviceId(), expectedVersion: expectedVersion ?? 0, expectedRevision: base?.revision };
            const { response, result } = await fetchSyncJson(`${SYNC_API_ENDPOINT}?action=restore`, {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify(payload)
            });
            if (!response.ok || !result?.success || !result.data) {
                const message = response.status === 409
                    ? translate('syncEngine.restoreVersionChanged')
                    : response.status === 401
                        ? translate('syncEngine.authRequired')
                        : translate('syncEngine.restoreFailed');
                notify(message, 'error');
                setLastError(message);
                setSyncStatus(response.status === 409 && result?.conflict ? 'conflict' : 'error');
                onError?.(message);
                return null;
            }

            const pending = getPendingOutbox();
            if (pending) {
                reportConflict({
                    localData: { ...pending.data, meta: { version: expectedVersion ?? 0, deviceId: getDeviceId(), updatedAt: pending.savedAt } },
                    remoteData: result.data
                });
            } else {
                saveLocalSyncMeta(result.data.meta);
                setLastSyncTime(result.data.meta.updatedAt);
                setLastError(null);
                setSyncStatus('synced');
            }
            return result.data;
        } catch (error: unknown) {
            setLastError(getNetworkErrorMessage(error));
            setSyncStatus('error');
            onError?.(getNetworkErrorMessage(error));
            notify(getNetworkErrorMessage(error), 'error');
            return null;
        } finally {
            restoringRef.current = false;
            if (getPendingOutbox() && autoSyncEnabledRef.current && hasAutoSyncCredentials()) {
                void pushToCloudInternal();
            }
        }
    }, [getPendingOutbox, notify, onError, pushToCloudInternal, reportConflict, getLocalSyncMeta, saveLocalSyncMeta]);

    // 删除备份
    const deleteBackup = useCallback(async (backupKey: string): Promise<boolean> => {
        try {
            const { response, result } = await fetchSyncJson(`${SYNC_API_ENDPOINT}?action=backup`, {
                method: 'DELETE',
                headers: getAuthHeaders(),
                body: JSON.stringify({ backupKey })
            });
            if (!response.ok || !result?.success) {
                const message = result?.error || translate('syncEngine.deleteFailed');
                setLastError(message);
                onError?.(message);
                return false;
            }

            setLastError(null);
            return true;
        } catch (error: unknown) {
            setLastError(getNetworkErrorMessage(error));
            onError?.(getNetworkErrorMessage(error));
            return false;
        }
    }, [onError]);

    // 解决冲突
    const resolveConflict = useCallback((choice: 'local' | 'remote' | 'merge', cloudFields?: ReadonlySet<string>) => {
        if (!currentConflict) return;

        const conflictToResolve = currentConflict;
        conflictRef.current = null;
        setCurrentConflict(null);
        clearDebounce();
        persistOutbox(null);
        saveLocalSyncMeta(conflictToResolve.remoteData.meta);

        if (choice === 'local') {
            const { meta: _meta, ...payload } = conflictToResolve.localData;
            onSyncComplete?.({ ...payload, meta: conflictToResolve.remoteData.meta });
            void pushToCloud(payload);
        } else if (choice === 'merge') {
            const merged = mergeSyncData(conflictToResolve.localData, conflictToResolve.remoteData, cloudFields);
            const { meta: _meta, ...payload } = merged;
            onSyncComplete?.({ ...payload, meta: conflictToResolve.remoteData.meta });
            void pushToCloud(payload);
        } else {
            // 使用云端版本
            setLastSyncTime(conflictToResolve.remoteData.meta.updatedAt);
            setSyncStatus('synced');
            onSyncComplete?.(conflictToResolve.remoteData);
        }
    }, [currentConflict, clearDebounce, pushToCloud, onSyncComplete, persistOutbox, saveLocalSyncMeta]);

    // 页面隐藏时尝试提交已持久化的待同步快照
    useEffect(() => {
        const flushPendingSync = () => {
            const latest = outboxRef.current;
            if (!latest || latest.retryBlocked || (latest.retryAt ?? 0) > Date.now()
                || conflictRef.current || !autoSyncEnabledRef.current || !hasAutoSyncCredentials()
                || inFlightRef.current || !navigator.onLine) return;
            clearDebounce();
            void pushToCloudInternal(true);
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') flushPendingSync();
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('pagehide', flushPendingSync);
        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('pagehide', flushPendingSync);
        };
    }, [clearDebounce, pushToCloudInternal]);

    useEffect(() => {
        const handleOnline = () => {
            setIsOnline(true);
            const latest = outboxRef.current;
            if (!latest || latest.retryBlocked || (latest.retryAt ?? 0) > Date.now() || conflictRef.current
                || !autoSyncEnabledRef.current || !hasAutoSyncCredentials() || inFlightRef.current) return;
            clearDebounce();
            void pushToCloudInternal();
        };
        const handleOffline = () => {
            setIsOnline(false);
            if (outboxRef.current && !conflictRef.current && !inFlightRef.current) {
                setLastError(translate('syncEngine.offline'));
                setSyncStatus('pending');
            }
        };

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, [clearDebounce, pushToCloudInternal]);

    useEffect(() => {
        if (!outbox || outbox.retryBlocked || currentConflict || !isOnline || !autoSyncEnabled
            || !hasAutoSyncCredentials() || debounceTimer.current || inFlightRef.current) return;

        const delay = outbox.attempts > 0 ? getSyncRetryDelay(outbox.attempts, outbox.retryAt) : 0;
        const timer = setTimeout(() => {
            const latest = outboxRef.current;
            if (!latest || latest.retryBlocked || conflictRef.current || inFlightRef.current || debounceTimer.current
                || !autoSyncEnabledRef.current || !hasAutoSyncCredentials() || !navigator.onLine) return;
            void pushToCloudInternal();
        }, delay);
        return () => clearTimeout(timer);
    }, [outbox, currentConflict, isOnline, autoSyncEnabled, syncStatus, pushToCloudInternal]);

    const retryOutbox = useCallback(async (): Promise<boolean> => {
        const latest = outboxRef.current;
        if (!latest) return true;
        if (conflictRef.current) return false;
        clearDebounce();
        persistOutbox({ ...latest, retryBlocked: false, retryAt: undefined });
        return pushToCloudInternal();
    }, [clearDebounce, persistOutbox, pushToCloudInternal]);

    const discardOutbox = useCallback(() => {
        clearDebounce();
        persistOutbox(null);
        setLastError(null);
        setSyncStatus(conflictRef.current ? 'conflict' : 'idle');
    }, [clearDebounce, persistOutbox]);

    // 清理定时器
    useEffect(() => {
        return clearDebounce;
    }, [clearDebounce]);

    return {
        syncStatus,
        lastSyncTime,
        lastError,
        outbox,
        isOnline,
        pullFromCloud,
        pushToCloud,
        schedulePush,
        createBackup,
        restoreBackup,
        deleteBackup,
        resolveConflict,
        reportConflict,
        currentConflict,
        getLastPullStatus,
        reconcileOutbox,
        getPendingOutbox,
        allowOutboxRetry,
        retryOutbox,
        discardOutbox
    };
}

// 辅助函数：构建同步数据对象
export function buildSyncData(
    links: LinkItem[],
    categories: Category[],
    searchConfig?: SearchConfig,
    aiConfig?: AIConfig,
    siteSettings?: SiteSettings,
    privateVault?: string
): Omit<YNavSyncData, 'meta'> {
    return {
        links,
        categories,
        searchConfig,
        aiConfig,
        siteSettings,
        privateVault,
        schemaVersion: SYNC_DATA_SCHEMA_VERSION
    };
}
