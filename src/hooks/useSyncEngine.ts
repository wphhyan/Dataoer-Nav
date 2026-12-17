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
    SYNC_META_KEY,
    SYNC_PASSWORD_KEY,
    VIEW_PASSWORD_KEY,
    SYNC_DATA_SCHEMA_VERSION,
    getDeviceId,
    getDeviceInfo
} from '../utils/constants';
import { safeGetJsonStorage, safeGetStorage, safeRemoveStorage, safeSetJsonStorage } from '../utils/storage';
import { mergeSyncData } from '../utils/syncDiff';
import { translate } from '../i18n';

export interface SyncOutboxEntry {
    data: Omit<YNavSyncData, 'meta'>;
    force: boolean;
    savedAt: number;
    attempts: number;
}

const readOutbox = (): SyncOutboxEntry | null => {
    const stored = safeGetJsonStorage<SyncOutboxEntry | null>(SYNC_OUTBOX_KEY, null);
    if (!stored || typeof stored !== 'object' || !stored.data) return null;
    return {
        data: stored.data,
        force: Boolean(stored.force),
        savedAt: typeof stored.savedAt === 'number' ? stored.savedAt : Date.now(),
        attempts: typeof stored.attempts === 'number' ? stored.attempts : 0
    };
};

// 同步引擎配置
interface UseSyncEngineOptions {
    onConflict?: (conflict: SyncConflict) => void;
    onSyncComplete?: (data: YNavSyncData) => void;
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
    pushToCloud: (data: Omit<YNavSyncData, 'meta'>, force?: boolean) => Promise<boolean>;
    schedulePush: (data: Omit<YNavSyncData, 'meta'>) => void;
    createBackup: (data: Omit<YNavSyncData, 'meta'>) => Promise<boolean>;
    restoreBackup: (backupKey: string) => Promise<YNavSyncData | null>;
    deleteBackup: (backupKey: string) => Promise<boolean>;

    // 冲突解决
    resolveConflict: (choice: 'local' | 'remote' | 'merge') => void;
    reportConflict: (conflict: SyncConflict) => void;
    currentConflict: SyncConflict | null;

    // 待推送队列（outbox）
    retryOutbox: () => Promise<boolean>;
    discardOutbox: () => void;

    // 工具
    cancelPendingSync: () => void;
    getLastPullStatus: () => number | null;
}

// 获取当前本地的 sync meta
const getLocalSyncMeta = (): SyncMetadata | null => {
    return safeGetJsonStorage<SyncMetadata | null>(SYNC_META_KEY, null);
};

// 保存 sync meta 到本地
const saveLocalSyncMeta = (meta: SyncMetadata): void => {
    safeSetJsonStorage(SYNC_META_KEY, meta);
};

const getAuthHeaders = (): HeadersInit => {
    const password = safeGetStorage(SYNC_PASSWORD_KEY);
    const viewPassword = safeGetStorage(VIEW_PASSWORD_KEY);
    return {
        'Content-Type': 'application/json',
        ...(password ? { 'X-Sync-Password': password } : {}),
        ...(viewPassword ? { 'X-View-Password': viewPassword } : {})
    };
};

const getNetworkErrorMessage = (error: unknown): string => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return translate('syncEngine.offline');
    }
    if (error instanceof Error && error.message) return error.message;
    return translate('syncEngine.networkError');
};

export function useSyncEngine(options: UseSyncEngineOptions = {}): UseSyncEngineReturn {
    const { onConflict, onSyncComplete, onError } = options;

    // 状态
    const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
    const [lastSyncTime, setLastSyncTime] = useState<number | null>(null);
    const [currentConflict, setCurrentConflict] = useState<SyncConflict | null>(null);
    const [lastError, setLastError] = useState<string | null>(null);
    const [outbox, setOutbox] = useState<SyncOutboxEntry | null>(() => readOutbox());
    const [isOnline, setIsOnline] = useState<boolean>(() => (
        typeof navigator === 'undefined' ? true : navigator.onLine !== false
    ));

    // Refs for debounce and serialized pushes
    const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingData = useRef<Omit<YNavSyncData, 'meta'> | null>(null);
    const isPushingRef = useRef(false);
    const outboxRef = useRef<SyncOutboxEntry | null>(outbox);
    // 最近一次拉取结果：null=成功（含云端无数据），0=网络异常，其余为 HTTP 状态码
    const lastPullStatusRef = useRef<number | null>(null);
    const queuedPushRef = useRef<{
        data: Omit<YNavSyncData, 'meta'>;
        force: boolean;
        preferKeepalive: boolean;
    } | null>(null);

    const persistOutbox = useCallback((entry: SyncOutboxEntry | null) => {
        outboxRef.current = entry;
        setOutbox(entry);
        if (entry) {
            safeSetJsonStorage(SYNC_OUTBOX_KEY, entry);
        } else {
            safeRemoveStorage(SYNC_OUTBOX_KEY);
        }
    }, []);

    const reportConflict = useCallback((conflict: SyncConflict) => {
        setSyncStatus('conflict');
        setCurrentConflict(conflict);
        onConflict?.(conflict);
    }, [onConflict]);

    const getLastPullStatus = useCallback(() => lastPullStatusRef.current, []);

    // 从云端拉取数据
    const pullFromCloud = useCallback(async (): Promise<YNavSyncData | null> => {
        setSyncStatus('syncing');

        try {
            const response = await fetch(SYNC_API_ENDPOINT, {
                headers: getAuthHeaders()
            });
            const result = await response.json();

            if (!result.success) {
                lastPullStatusRef.current = response.status;
                const message = response.status === 401
                    ? translate('syncEngine.authRequired')
                    : (result.error || translate('syncEngine.pullFailed'));
                setLastError(message);
                setSyncStatus('error');
                onError?.(message);
                return null;
            }

            lastPullStatusRef.current = null;
            setLastError(null);

            if (!result.data) {
                // 云端无数据
                setSyncStatus('idle');
                return null;
            }

            setSyncStatus('synced');
            setLastSyncTime(result.data.meta.updatedAt);

            // 仅在版本一致或站长公开只读模式时直接写入本地 meta，避免未解决冲突前覆盖版本号
            const prevLocalMeta = getLocalSyncMeta();
            if (
                prevLocalMeta?.version === result.data.meta.version
                || (result.data as any)?.siteSettings?.siteMode === 'webmaster'
            ) {
                saveLocalSyncMeta(result.data.meta);
            }

            return result.data;
        } catch (error: any) {
            lastPullStatusRef.current = 0;
            setLastError(getNetworkErrorMessage(error));
            setSyncStatus('error');
            onError?.(getNetworkErrorMessage(error));
            return null;
        }
    }, [onError]);

    // 执行单次推送请求
    const executeSinglePush = useCallback(async (
        data: Omit<YNavSyncData, 'meta'>,
        force: boolean = false,
        preferKeepalive: boolean = false
    ): Promise<'synced' | 'conflict' | 'error'> => {
        setSyncStatus('syncing');

        const localMeta = getLocalSyncMeta();
        const deviceId = getDeviceId();
        const deviceInfo = getDeviceInfo();

        // 构建完整的同步数据
        const syncData: YNavSyncData = {
            ...data,
            meta: {
                updatedAt: Date.now(),
                deviceId,
                version: localMeta?.version || 0,
                browser: deviceInfo?.browser,
                os: deviceInfo?.os
            }
        };

        const bodyStr = JSON.stringify({
            data: syncData,
            // 没有本地 meta 时以 0 作为基线，避免服务端把“缺省”当成跳过冲突检查
            expectedVersion: force ? undefined : (localMeta?.version ?? 0),
            force: force ? true : undefined
        });
        // Fetch 规范要求 keepalive 请求体不超过 64 KiB
        const canUseKeepalive = preferKeepalive && new TextEncoder().encode(bodyStr).length <= 60 * 1024;

        try {
            const response = await fetch(SYNC_API_ENDPOINT, {
                method: 'POST',
                headers: getAuthHeaders(),
                body: bodyStr,
                ...(canUseKeepalive ? { keepalive: true } : {})
            });

            const result = await response.json();

            // 处理冲突
            if (result.conflict && result.data) {
                setLastError(null);
                reportConflict({
                    localData: syncData,
                    remoteData: result.data
                });
                return 'conflict';
            }

            if (!result.success) {
                const message = response.status === 401
                    ? translate('syncEngine.authRequired')
                    : (result.error || translate('syncEngine.pushFailed'));
                setLastError(message);
                setSyncStatus('error');
                onError?.(message);
                return 'error';
            }

            // 成功，更新本地 meta
            setLastError(null);
            if (result.data?.meta) {
                saveLocalSyncMeta(result.data.meta);
                setLastSyncTime(result.data.meta.updatedAt);
            }

            const hasMorePending = Boolean(pendingData.current || queuedPushRef.current);
            if (hasMorePending) {
                setSyncStatus('pending');
            } else {
                setSyncStatus('synced');
                onSyncComplete?.(result.data);
            }
            return 'synced';
        } catch (error: any) {
            setLastError(getNetworkErrorMessage(error));
            setSyncStatus('error');
            onError?.(getNetworkErrorMessage(error));
            return 'error';
        }
    }, [reportConflict, onSyncComplete, onError]);

    // 串行化推送队列，避免并发产生版本号自冲突
    const pushToCloudInternal = useCallback(async (
        data: Omit<YNavSyncData, 'meta'>,
        force: boolean = false,
        preferKeepalive: boolean = false
    ): Promise<boolean> => {
        if (isPushingRef.current) {
            queuedPushRef.current = {
                data,
                force: force || Boolean(queuedPushRef.current?.force),
                preferKeepalive: preferKeepalive || Boolean(queuedPushRef.current?.preferKeepalive)
            };
            return true;
        }

        isPushingRef.current = true;
        let current: {
            data: Omit<YNavSyncData, 'meta'>;
            force: boolean;
            preferKeepalive: boolean;
        } | null = { data, force, preferKeepalive };
        let allSynced = true;

        try {
            while (current) {
                const outcome = await executeSinglePush(
                    current.data,
                    current.force,
                    current.preferKeepalive
                );
                if (outcome !== 'synced') {
                    if (outcome === 'error') {
                        const latest = outboxRef.current;
                        if (latest) {
                            // 记录失败次数，由指数退避 effect 或 online 事件触发重试
                            persistOutbox({ ...latest, attempts: latest.attempts + 1 });
                        } else {
                            persistOutbox({
                                data: current.data,
                                force: current.force,
                                savedAt: Date.now(),
                                attempts: 1
                            });
                        }
                    }
                    queuedPushRef.current = null;
                    allSynced = false;
                    break;
                }
                current = queuedPushRef.current;
                queuedPushRef.current = null;
            }
        } finally {
            isPushingRef.current = false;
        }

        if (allSynced && !pendingData.current && !queuedPushRef.current) {
            persistOutbox(null);
        }

        return allSynced;
    }, [executeSinglePush, persistOutbox]);

    // 推送数据到云端
    const pushToCloud = useCallback(async (
        data: Omit<YNavSyncData, 'meta'>,
        force: boolean = false
    ): Promise<boolean> => {
        if (debounceTimer.current) {
            clearTimeout(debounceTimer.current);
            debounceTimer.current = null;
        }
        pendingData.current = null;
        persistOutbox({
            data,
            force,
            savedAt: Date.now(),
            attempts: outboxRef.current?.attempts ?? 0
        });
        return pushToCloudInternal(data, force, false);
    }, [pushToCloudInternal, persistOutbox]);

    // 带 debounce 的推送调度
    const schedulePush = useCallback((data: Omit<YNavSyncData, 'meta'>) => {
        // 存储待推送数据
        pendingData.current = data;
        persistOutbox({
            data,
            force: false,
            savedAt: Date.now(),
            attempts: 0
        });
        if (!isPushingRef.current) {
            setSyncStatus('pending');
        }

        // 清除之前的定时器
        if (debounceTimer.current) {
            clearTimeout(debounceTimer.current);
        }

        // 设置新的定时器（先取出数据并清空暂存，防止异步等待期间吃掉新变更）
        debounceTimer.current = setTimeout(() => {
            debounceTimer.current = null;
            const dataToPush = pendingData.current;
            pendingData.current = null;
            if (dataToPush) {
                void pushToCloudInternal(dataToPush, false, false);
            }
        }, SYNC_DEBOUNCE_MS);
    }, [pushToCloudInternal, persistOutbox]);

    // 取消待处理的同步
    const cancelPendingSync = useCallback(() => {
        if (debounceTimer.current) {
            clearTimeout(debounceTimer.current);
            debounceTimer.current = null;
        }
        pendingData.current = null;
        queuedPushRef.current = null;
        persistOutbox(null);
        setSyncStatus('idle');
    }, [persistOutbox]);

    // 创建备份
    const createBackup = useCallback(async (
        data: Omit<YNavSyncData, 'meta'>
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
            const response = await fetch(`${SYNC_API_ENDPOINT}?action=backup`, {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ data: syncData })
            });

            const result = await response.json();

            if (!result.success) {
                const message = response.status === 401
                    ? translate('syncEngine.authRequired')
                    : (result.error || translate('syncEngine.backupFailed'));
                setLastError(message);
                setSyncStatus('error');
                onError?.(message);
                return false;
            }

            setLastError(null);
            setSyncStatus('synced');
            return true;
        } catch (error: any) {
            setLastError(getNetworkErrorMessage(error));
            setSyncStatus('error');
            onError?.(getNetworkErrorMessage(error));
            return false;
        }
    }, [onError]);

    // 从备份恢复（服务端会创建回滚点）
    const restoreBackup = useCallback(async (backupKey: string): Promise<YNavSyncData | null> => {
        setSyncStatus('syncing');

        try {
            const response = await fetch(`${SYNC_API_ENDPOINT}?action=restore`, {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ backupKey, deviceId: getDeviceId() })
            });
            const result = await response.json();

            if (!result.success || !result.data) {
                const message = response.status === 401
                    ? translate('syncEngine.authRequired')
                    : (result.error || translate('syncEngine.restoreFailed'));
                setLastError(message);
                setSyncStatus('error');
                onError?.(message);
                return null;
            }

            saveLocalSyncMeta(result.data.meta);
            setLastSyncTime(result.data.meta.updatedAt);
            setLastError(null);
            setSyncStatus('synced');

            return result.data;
        } catch (error: any) {
            setLastError(getNetworkErrorMessage(error));
            setSyncStatus('error');
            onError?.(getNetworkErrorMessage(error));
            return null;
        }
    }, [onError]);

    // 删除备份
    const deleteBackup = useCallback(async (backupKey: string): Promise<boolean> => {
        try {
            const response = await fetch(`${SYNC_API_ENDPOINT}?action=backup`, {
                method: 'DELETE',
                headers: getAuthHeaders(),
                body: JSON.stringify({ backupKey })
            });
            const result = await response.json();

            if (!result.success) {
                const message = result.error || translate('syncEngine.deleteFailed');
                setLastError(message);
                onError?.(message);
                return false;
            }

            setLastError(null);
            return true;
        } catch (error: any) {
            setLastError(getNetworkErrorMessage(error));
            onError?.(getNetworkErrorMessage(error));
            return false;
        }
    }, [onError]);

    // 解决冲突
    const resolveConflict = useCallback((choice: 'local' | 'remote' | 'merge') => {
        if (!currentConflict) return;

        const conflictToResolve = currentConflict;
        setCurrentConflict(null);

        if (choice === 'local') {
            // 使用本地版本，强制推送
            const { meta: _meta, ...payload } = conflictToResolve.localData;
            void pushToCloud(payload, true);
        } else if (choice === 'merge') {
            // 合并两版（同 id 以本地为准，云端独有链接/分类补入），强制推送合并结果
            const merged = mergeSyncData(conflictToResolve.localData, conflictToResolve.remoteData);
            const { meta: _meta, ...payload } = merged;
            void pushToCloud(payload, true);
        } else {
            // 使用云端版本
            persistOutbox(null);
            saveLocalSyncMeta(conflictToResolve.remoteData.meta);
            setLastSyncTime(conflictToResolve.remoteData.meta.updatedAt);
            setSyncStatus('synced');
            onSyncComplete?.(conflictToResolve.remoteData);
        }
    }, [currentConflict, pushToCloud, onSyncComplete, persistOutbox]);

    // 页面隐藏或离开时尽量刷出尚在防抖期的待同步数据
    useEffect(() => {
        const flushPendingSync = () => {
            if (debounceTimer.current) {
                clearTimeout(debounceTimer.current);
                debounceTimer.current = null;
            }
            if (pendingData.current) {
                const dataToPush = pendingData.current;
                pendingData.current = null;
                void pushToCloudInternal(dataToPush, false, true);
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                flushPendingSync();
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('pagehide', flushPendingSync);

        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('pagehide', flushPendingSync);
        };
    }, [pushToCloudInternal]);

    // 网络状态跟踪 + 恢复在线后立即重试 outbox
    useEffect(() => {
        const canAutoRetry = () => {
            if (typeof window === 'undefined') return false;
            const hasPassword = Boolean((safeGetStorage(SYNC_PASSWORD_KEY) || '').trim());
            const host = window.location.hostname.toLowerCase();
            const isLocalDev = host === 'localhost' || host === '127.0.0.1' || host === '::1';
            return hasPassword || isLocalDev;
        };

        const handleOnline = () => {
            setIsOnline(true);
            const latest = outboxRef.current;
            if (!latest || !canAutoRetry() || isPushingRef.current || debounceTimer.current) return;
            void pushToCloudInternal(latest.data, latest.force, false);
        };
        const handleOffline = () => setIsOnline(false);

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, [pushToCloudInternal]);

    // outbox 指数退避自动重试（5s → 10s → 20s → 40s → 80s → 160s → 300s 封顶）
    useEffect(() => {
        if (!outbox || currentConflict || !isOnline) return;
        if (syncStatus === 'syncing' || syncStatus === 'pending') return;
        if (debounceTimer.current) return;
        if (typeof window === 'undefined') return;

        const hasPassword = Boolean((safeGetStorage(SYNC_PASSWORD_KEY) || '').trim());
        const host = window.location.hostname.toLowerCase();
        const isLocalDev = host === 'localhost' || host === '127.0.0.1' || host === '::1';
        if (!hasPassword && !isLocalDev) return;

        const delay = Math.min(5000 * (2 ** Math.min(outbox.attempts, 6)), 5 * 60 * 1000);
        const timer = setTimeout(() => {
            if (isPushingRef.current || debounceTimer.current) return;
            const latest = outboxRef.current;
            if (!latest) return;
            void pushToCloudInternal(latest.data, latest.force, false);
        }, delay);
        return () => clearTimeout(timer);
    }, [outbox, currentConflict, isOnline, syncStatus, pushToCloudInternal]);

    const retryOutbox = useCallback(async (): Promise<boolean> => {
        const latest = outboxRef.current;
        if (!latest) return true;
        if (debounceTimer.current) {
            clearTimeout(debounceTimer.current);
            debounceTimer.current = null;
        }
        pendingData.current = null;
        return pushToCloudInternal(latest.data, latest.force, false);
    }, [pushToCloudInternal]);

    const discardOutbox = useCallback(() => {
        if (debounceTimer.current) {
            clearTimeout(debounceTimer.current);
            debounceTimer.current = null;
        }
        pendingData.current = null;
        queuedPushRef.current = null;
        persistOutbox(null);
        setLastError(null);
        setSyncStatus('idle');
    }, [persistOutbox]);

    // 清理定时器
    useEffect(() => {
        return () => {
            if (debounceTimer.current) {
                clearTimeout(debounceTimer.current);
            }
        };
    }, []);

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
        cancelPendingSync,
        getLastPullStatus,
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
