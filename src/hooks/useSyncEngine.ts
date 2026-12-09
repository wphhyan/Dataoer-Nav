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
    SYNC_API_ENDPOINT,
    SYNC_META_KEY,
    SYNC_PASSWORD_KEY,
    VIEW_PASSWORD_KEY,
    SYNC_DATA_SCHEMA_VERSION,
    getDeviceId,
    getDeviceInfo
} from '../utils/constants';
import { safeGetJsonStorage, safeGetStorage, safeSetJsonStorage } from '../utils/storage';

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

    // 操作
    pullFromCloud: () => Promise<YNavSyncData | null>;
    pushToCloud: (data: Omit<YNavSyncData, 'meta'>, force?: boolean) => Promise<boolean>;
    schedulePush: (data: Omit<YNavSyncData, 'meta'>) => void;
    createBackup: (data: Omit<YNavSyncData, 'meta'>) => Promise<boolean>;
    restoreBackup: (backupKey: string) => Promise<YNavSyncData | null>;
    deleteBackup: (backupKey: string) => Promise<boolean>;

    // 冲突解决
    resolveConflict: (choice: 'local' | 'remote') => void;
    reportConflict: (conflict: SyncConflict) => void;
    currentConflict: SyncConflict | null;

    // 工具
    cancelPendingSync: () => void;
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

export function useSyncEngine(options: UseSyncEngineOptions = {}): UseSyncEngineReturn {
    const { onConflict, onSyncComplete, onError } = options;

    // 状态
    const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
    const [lastSyncTime, setLastSyncTime] = useState<number | null>(null);
    const [currentConflict, setCurrentConflict] = useState<SyncConflict | null>(null);

    // Refs for debounce and serialized pushes
    const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingData = useRef<Omit<YNavSyncData, 'meta'> | null>(null);
    const isPushingRef = useRef(false);
    const queuedPushRef = useRef<{
        data: Omit<YNavSyncData, 'meta'>;
        force: boolean;
        preferKeepalive: boolean;
    } | null>(null);

    const reportConflict = useCallback((conflict: SyncConflict) => {
        setSyncStatus('conflict');
        setCurrentConflict(conflict);
        onConflict?.(conflict);
    }, [onConflict]);

    // 从云端拉取数据
    const pullFromCloud = useCallback(async (): Promise<YNavSyncData | null> => {
        setSyncStatus('syncing');

        try {
            const response = await fetch(SYNC_API_ENDPOINT, {
                headers: getAuthHeaders()
            });
            const result = await response.json();

            if (!result.success) {
                setSyncStatus('error');
                onError?.(result.error || '拉取失败');
                return null;
            }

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
            setSyncStatus('error');
            onError?.(error.message || '网络错误');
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
            expectedVersion: force ? undefined : localMeta?.version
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
                reportConflict({
                    localData: syncData,
                    remoteData: result.data
                });
                return 'conflict';
            }

            if (!result.success) {
                setSyncStatus('error');
                onError?.(result.error || '推送失败');
                return 'error';
            }

            // 成功，更新本地 meta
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
            setSyncStatus('error');
            onError?.(error.message || '网络错误');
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

        return allSynced;
    }, [executeSinglePush]);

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
        return pushToCloudInternal(data, force, false);
    }, [pushToCloudInternal]);

    // 带 debounce 的推送调度
    const schedulePush = useCallback((data: Omit<YNavSyncData, 'meta'>) => {
        // 存储待推送数据
        pendingData.current = data;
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
    }, [pushToCloudInternal]);

    // 取消待处理的同步
    const cancelPendingSync = useCallback(() => {
        if (debounceTimer.current) {
            clearTimeout(debounceTimer.current);
            debounceTimer.current = null;
        }
        pendingData.current = null;
        queuedPushRef.current = null;
        setSyncStatus('idle');
    }, []);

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
                setSyncStatus('error');
                onError?.(result.error || '备份失败');
                return false;
            }

            setSyncStatus('synced');
            return true;
        } catch (error: any) {
            setSyncStatus('error');
            onError?.(error.message || '网络错误');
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
                setSyncStatus('error');
                onError?.(result.error || '恢复失败');
                return null;
            }

            saveLocalSyncMeta(result.data.meta);
            setLastSyncTime(result.data.meta.updatedAt);
            setSyncStatus('synced');

            return result.data;
        } catch (error: any) {
            setSyncStatus('error');
            onError?.(error.message || '网络错误');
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
                onError?.(result.error || '删除失败');
                return false;
            }

            return true;
        } catch (error: any) {
            onError?.(error.message || '网络错误');
            return false;
        }
    }, [onError]);

    // 解决冲突
    const resolveConflict = useCallback((choice: 'local' | 'remote') => {
        if (!currentConflict) return;

        const conflictToResolve = currentConflict;
        setCurrentConflict(null);

        if (choice === 'local') {
            // 使用本地版本，强制推送
            const { meta: _meta, ...payload } = conflictToResolve.localData;
            void pushToCloud(payload, true);
        } else {
            // 使用云端版本
            saveLocalSyncMeta(conflictToResolve.remoteData.meta);
            setLastSyncTime(conflictToResolve.remoteData.meta.updatedAt);
            setSyncStatus('synced');
            onSyncComplete?.(conflictToResolve.remoteData);
        }
    }, [currentConflict, pushToCloud, onSyncComplete]);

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
        pullFromCloud,
        pushToCloud,
        schedulePush,
        createBackup,
        restoreBackup,
        deleteBackup,
        resolveConflict,
        reportConflict,
        currentConflict,
        cancelPendingSync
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
