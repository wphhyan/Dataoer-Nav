import { useState, useCallback, useEffect, useRef } from 'react';
import {
  AIConfig,
  Category,
  ExternalSearchSource,
  LinkItem,
  SearchConfig,
  SearchMode,
  SiteSettings,
  SyncConflict,
  SyncMetadata,
  YNavSyncData
} from '../types';
import { DialogContextValue } from '../components/ui/DialogProvider';
import { useSyncEngine, buildSyncData } from './useSyncEngine';
import {
  SYNC_META_KEY,
  SYNC_PASSWORD_KEY,
  VIEW_PASSWORD_KEY,
  getDeviceId
} from '../utils/constants';
import { safeGetJsonStorage, safeGetStorage, safeRemoveStorage, safeSetStorage } from '../utils/storage';

interface UseCloudSyncOptions {
  isLoaded: boolean;
  hasPersistedData: boolean;
  isReadOnly: boolean;
  isSortingMode: string | null;
  isSortingPinned: boolean;
  links: LinkItem[];
  categories: Category[];
  searchMode: SearchMode;
  externalSearchSources: ExternalSearchSource[];
  selectedSearchSourceId?: string | null;
  aiConfig: AIConfig;
  siteSettings: SiteSettings;
  privateVaultCipher: string | null;
  updateData: (links: LinkItem[], categories: Category[]) => void;
  restoreSearchConfig: (config: SearchConfig) => void;
  restoreAIConfig: (config: AIConfig) => void;
  restoreSiteSettings: (settings: SiteSettings) => void;
  setRemoteSiteMode: (mode: 'personal' | 'webmaster' | null) => void;
  applyRemotePrivateVault: (cipher: string) => void;
  refreshRemoteAuth: () => Promise<void>;
  ensureEditable: (actionName?: string) => boolean;
  notify: DialogContextValue['notify'];
  confirm: DialogContextValue['confirm'];
}

export function useCloudSync({
  isLoaded,
  hasPersistedData,
  isReadOnly,
  isSortingMode,
  isSortingPinned,
  links,
  categories,
  searchMode,
  externalSearchSources,
  selectedSearchSourceId,
  aiConfig,
  siteSettings,
  privateVaultCipher,
  updateData,
  restoreSearchConfig,
  restoreAIConfig,
  restoreSiteSettings,
  setRemoteSiteMode,
  applyRemotePrivateVault,
  refreshRemoteAuth,
  ensureEditable,
  notify,
  confirm
}: UseCloudSyncOptions) {
  const [syncConflictOpen, setSyncConflictOpen] = useState(false);
  const [initialCloudCheckDone, setInitialCloudCheckDone] = useState(false);
  const [needsUnlock, setNeedsUnlock] = useState(false);

  const hasInitialSyncRun = useRef(false);
  const hasInitialCloudCheckCompletedRef = useRef(false);
  const suppressNextAutoSyncRef = useRef(false);
  const prevSyncDataRef = useRef<string | null>(null);
  const syncPasswordRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncPasswordRefreshIdRef = useRef(0);
  const lastSyncPasswordRef = useRef((safeGetStorage(SYNC_PASSWORD_KEY) || '').trim());
  const viewPasswordRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewPasswordRefreshIdRef = useRef(0);
  const lastViewPasswordRef = useRef((safeGetStorage(VIEW_PASSWORD_KEY) || '').trim());
  const isSyncPasswordRefreshingRef = useRef(false);

  const getLocalSyncMeta = useCallback((): SyncMetadata | null => {
    return safeGetJsonStorage<SyncMetadata | null>(SYNC_META_KEY, null);
  }, []);

  const buildCurrentSyncData = useCallback(() => buildSyncData(
    links,
    categories,
    {
      mode: searchMode,
      externalSources: externalSearchSources,
      ...(selectedSearchSourceId ? { selectedSourceId: selectedSearchSourceId } : {})
    },
    aiConfig,
    siteSettings,
    privateVaultCipher || undefined
  ), [links, categories, searchMode, externalSearchSources, selectedSearchSourceId, aiConfig, siteSettings, privateVaultCipher]);

  const handleSyncConflict = useCallback((_conflict: SyncConflict) => {
    setSyncConflictOpen(true);
  }, []);

  const handleSyncComplete = useCallback((data: YNavSyncData) => {
    if (data.links && data.categories) {
      updateData(data.links, data.categories);
      suppressNextAutoSyncRef.current = true;
    }
    if (data.searchConfig) {
      restoreSearchConfig(data.searchConfig);
    }
    if (data.aiConfig) {
      restoreAIConfig(data.aiConfig);
    }
    if (data.siteSettings) {
      restoreSiteSettings(data.siteSettings);
      const mode = (data.siteSettings as any)?.siteMode;
      if (mode === 'webmaster' || mode === 'personal') {
        setRemoteSiteMode(mode);
      } else if (mode === undefined) {
        setRemoteSiteMode('personal');
      }
    }
    if (typeof data.privateVault === 'string') {
      applyRemotePrivateVault(data.privateVault);
    }

    if (data.links && data.categories) {
      const resolvedSelectedId = data.searchConfig
        ? (data.searchConfig.selectedSourceId || data.searchConfig.selectedSource?.id)
        : undefined;
      const normalizedSearchConfig = data.searchConfig
        ? {
            mode: data.searchConfig.mode,
            externalSources: data.searchConfig.externalSources || [],
            ...(resolvedSelectedId ? { selectedSourceId: resolvedSelectedId } : {})
          }
        : undefined;
      prevSyncDataRef.current = JSON.stringify(buildSyncData(
        data.links,
        data.categories,
        normalizedSearchConfig,
        data.aiConfig,
        data.siteSettings,
        data.privateVault
      ));
    }
  }, [
    updateData,
    restoreSearchConfig,
    restoreAIConfig,
    restoreSiteSettings,
    setRemoteSiteMode,
    applyRemotePrivateVault
  ]);

  const handleSyncError = useCallback((error: string) => {
    console.error('[Sync Error]', error);
  }, []);

  const {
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
    resolveConflict: resolveSyncConflict,
    reportConflict,
    currentConflict,
    cancelPendingSync,
    getLastPullStatus,
    retryOutbox,
    discardOutbox
  } = useSyncEngine({
    onConflict: handleSyncConflict,
    onSyncComplete: handleSyncComplete,
    onError: handleSyncError
  });

  // Initial Load Check
  useEffect(() => {
    if (!isLoaded || hasInitialSyncRun.current) return;
    hasInitialSyncRun.current = true;
    hasInitialCloudCheckCompletedRef.current = false;

    const checkCloudData = async () => {
      const localMeta = getLocalSyncMeta();
      const localVersion = localMeta?.version ?? 0;
      const localUpdatedAt = typeof localMeta?.updatedAt === 'number' ? localMeta.updatedAt : 0;
      const localDeviceId = localMeta?.deviceId || getDeviceId();
      const cloudData = await pullFromCloud();

      // 新设备（本地没有任何数据）遇到 401：进入同步密码解锁引导，而不是展示示例数据
      if (!cloudData && !hasPersistedData && getLastPullStatus() === 401) {
        setNeedsUnlock(true);
        return;
      }

      if (cloudData && cloudData.links && cloudData.categories) {
        // Webmaster mode: always use remote data for visitors (read-only public site)
        if ((cloudData as any).siteSettings?.siteMode === 'webmaster') {
          handleSyncComplete(cloudData);
          return;
        }
        // 版本不一致时提示用户选择
        if (cloudData.meta.version !== localVersion) {
          const localData = buildCurrentSyncData();
          reportConflict({
            localData: { ...localData, meta: { updatedAt: localUpdatedAt, deviceId: localDeviceId, version: localVersion } },
            remoteData: cloudData
          });
        }
      }
    };

    checkCloudData().finally(() => {
      hasInitialCloudCheckCompletedRef.current = true;
      setInitialCloudCheckDone(true);
    });
  }, [isLoaded, hasPersistedData, pullFromCloud, buildCurrentSyncData, reportConflict, getLocalSyncMeta, handleSyncComplete, getLastPullStatus]);

  const unlockWithPassword = useCallback(async (password: string): Promise<{ ok: boolean; error?: string }> => {
    const trimmed = password.trim();
    if (!trimmed) return { ok: false, error: '请输入同步密码' };

    safeSetStorage(SYNC_PASSWORD_KEY, trimmed);
    lastSyncPasswordRef.current = trimmed;

    const cloudData = await pullFromCloud();
    if (cloudData && cloudData.links && cloudData.categories) {
      handleSyncComplete(cloudData);
      setNeedsUnlock(false);
      void refreshRemoteAuth();
      return { ok: true };
    }

    const status = getLastPullStatus();
    if (status === null) {
      // 请求成功但云端还没有数据：密码正确，以空白站点开始
      setNeedsUnlock(false);
      void refreshRemoteAuth();
      return { ok: true };
    }

    safeRemoveStorage(SYNC_PASSWORD_KEY);
    lastSyncPasswordRef.current = '';
    if (status === 401) return { ok: false, error: '密码不正确，请重新输入' };
    if (status === 0) return { ok: false, error: '无法连接到服务器，请检查网络后重试' };
    return { ok: false, error: `解锁失败（HTTP ${status}），请稍后重试` };
  }, [pullFromCloud, handleSyncComplete, getLastPullStatus, refreshRemoteAuth]);

  // Auto-sync on data change
  useEffect(() => {
    // 跳过初始加载阶段与排序预览阶段
    if (!isLoaded || !hasInitialSyncRun.current || currentConflict) return;
    if (!hasInitialCloudCheckCompletedRef.current) return;
    if (isSyncPasswordRefreshingRef.current) return;
    if (needsUnlock) return;
    if (isReadOnly || isSortingMode || isSortingPinned) return;

    const syncData = buildCurrentSyncData();
    const serialized = JSON.stringify(syncData);

    if (suppressNextAutoSyncRef.current) {
      suppressNextAutoSyncRef.current = false;
      prevSyncDataRef.current = serialized;
      return;
    }

    if (serialized !== prevSyncDataRef.current) {
      prevSyncDataRef.current = serialized;
      schedulePush(syncData);
    }
  }, [isLoaded, buildCurrentSyncData, schedulePush, currentConflict, isReadOnly, isSortingMode, isSortingPinned, needsUnlock]);

  useEffect(() => {
    return () => {
      if (syncPasswordRefreshTimerRef.current) {
        clearTimeout(syncPasswordRefreshTimerRef.current);
      }
      if (viewPasswordRefreshTimerRef.current) {
        clearTimeout(viewPasswordRefreshTimerRef.current);
      }
    };
  }, []);

  const handleResolveConflict = useCallback(async (choice: 'local' | 'remote' | 'merge') => {
    if (!currentConflict) return;
    // 解决前自动把即将被覆盖的一侧存入云端备份，避免误选后无法找回
    if (!isReadOnly) {
      const overwritten = choice === 'remote' ? currentConflict.localData : currentConflict.remoteData;
      const { meta: _meta, ...payload } = overwritten;
      const backedUp = await createBackup(payload);
      if (backedUp) {
        notify('已自动备份被覆盖的版本到云端备份', 'info');
      } else {
        notify('自动备份未成功，仍会继续解决冲突；建议解决后手动创建一次备份', 'warning');
      }
    }
    if (choice === 'local' && currentConflict) {
      suppressNextAutoSyncRef.current = true;
    }
    if (choice === 'merge') {
      suppressNextAutoSyncRef.current = true;
    }
    resolveSyncConflict(choice);
    setSyncConflictOpen(false);
  }, [currentConflict, isReadOnly, createBackup, notify, resolveSyncConflict]);

  const handleManualSync = useCallback(async () => {
    await pushToCloud(buildCurrentSyncData());
  }, [buildCurrentSyncData, pushToCloud]);

  const handleCreateBackup = useCallback(async () => {
    if (!ensureEditable('创建备份')) return false;
    const success = await createBackup(buildCurrentSyncData());
    if (success) {
      notify('备份已创建', 'success');
    } else {
      notify('备份失败，请稍后重试', 'error');
    }
    return success;
  }, [ensureEditable, buildCurrentSyncData, createBackup, notify]);

  const handleManualPull = useCallback(async () => {
    const localMeta = getLocalSyncMeta();
    const localVersion = localMeta?.version ?? 0;
    const localUpdatedAt = typeof localMeta?.updatedAt === 'number' ? localMeta.updatedAt : 0;
    const localDeviceId = localMeta?.deviceId || getDeviceId();
    const cloudData = await pullFromCloud();
    if (cloudData && cloudData.links && cloudData.categories) {
      if ((cloudData as any).siteSettings?.siteMode === 'webmaster') {
        handleSyncComplete(cloudData);
        return;
      }
      if (cloudData.meta.version !== localVersion) {
        const localData = buildCurrentSyncData();
        reportConflict({
          localData: { ...localData, meta: { updatedAt: localUpdatedAt, deviceId: localDeviceId, version: localVersion } },
          remoteData: cloudData
        });
        return;
      }
      handleSyncComplete(cloudData);
    }
  }, [pullFromCloud, handleSyncComplete, getLocalSyncMeta, buildCurrentSyncData, reportConflict]);

  const handleSyncPasswordChange = useCallback((nextPassword: string) => {
    const trimmed = nextPassword.trim();
    if (trimmed === lastSyncPasswordRef.current) return;
    lastSyncPasswordRef.current = trimmed;

    if (syncPasswordRefreshTimerRef.current) {
      clearTimeout(syncPasswordRefreshTimerRef.current);
      syncPasswordRefreshTimerRef.current = null;
    }

    if (!trimmed) {
      isSyncPasswordRefreshingRef.current = false;
      return;
    }

    cancelPendingSync();
    isSyncPasswordRefreshingRef.current = true;
    syncPasswordRefreshIdRef.current += 1;
    const refreshId = syncPasswordRefreshIdRef.current;
    syncPasswordRefreshTimerRef.current = setTimeout(() => {
      syncPasswordRefreshTimerRef.current = null;
      handleManualPull()
        .finally(() => {
          if (syncPasswordRefreshIdRef.current === refreshId) {
            isSyncPasswordRefreshingRef.current = false;
            refreshRemoteAuth();
          }
        });
    }, 600);
  }, [cancelPendingSync, handleManualPull, refreshRemoteAuth]);

  const handleViewPasswordChange = useCallback((nextPassword: string) => {
    const trimmed = nextPassword.trim();
    if (trimmed === lastViewPasswordRef.current) return;
    lastViewPasswordRef.current = trimmed;

    if (viewPasswordRefreshTimerRef.current) {
      clearTimeout(viewPasswordRefreshTimerRef.current);
      viewPasswordRefreshTimerRef.current = null;
    }

    viewPasswordRefreshIdRef.current += 1;
    const refreshId = viewPasswordRefreshIdRef.current;
    viewPasswordRefreshTimerRef.current = setTimeout(() => {
      viewPasswordRefreshTimerRef.current = null;
      handleManualPull().finally(() => {
        if (viewPasswordRefreshIdRef.current === refreshId) {
          refreshRemoteAuth();
        }
      });
    }, 600);
  }, [handleManualPull, refreshRemoteAuth]);

  const handleRestoreBackup = useCallback(async (backupKey: string) => {
    if (!ensureEditable('恢复备份')) return false;
    const confirmed = await confirm({
      title: '恢复云端备份',
      message: '此操作将用所选备份覆盖本地数据，并在云端创建一个回滚点。',
      confirmText: '恢复',
      cancelText: '取消',
      variant: 'danger'
    });
    if (!confirmed) return false;

    const restoredData = await restoreBackup(backupKey);
    if (!restoredData) {
      notify('恢复失败，请稍后重试', 'error');
      return false;
    }

    handleSyncComplete(restoredData);
    notify('已恢复到所选备份，并创建回滚点', 'success');
    return true;
  }, [ensureEditable, confirm, restoreBackup, handleSyncComplete, notify]);

  const handleDeleteBackup = useCallback(async (backupKey: string) => {
    if (!ensureEditable('删除备份')) return false;
    const confirmed = await confirm({
      title: '删除备份',
      message: '确定要删除此备份吗?此操作无法撤销。',
      confirmText: '删除',
      cancelText: '取消',
      variant: 'danger'
    });
    if (!confirmed) return false;

    const success = await deleteBackup(backupKey);
    if (!success) {
      notify('删除失败，请稍后重试', 'error');
      return false;
    }

    notify('备份已删除', 'success');
    return true;
  }, [ensureEditable, confirm, deleteBackup, notify]);

  const handleRetryOutbox = useCallback(async () => {
    if (!ensureEditable('重试同步')) return false;
    const success = await retryOutbox();
    if (success) {
      notify('待同步数据已推送', 'success');
    } else {
      notify('重试失败，请检查网络或同步密码', 'error');
    }
    return success;
  }, [ensureEditable, retryOutbox, notify]);

  const handleDiscardOutbox = useCallback(async () => {
    if (!ensureEditable('丢弃待同步数据')) return;
    if (!outbox) return;
    const confirmed = await confirm({
      title: '丢弃待同步数据',
      message: '本地尚未成功推送到云端的最新改动将被放弃。确定继续吗？',
      confirmText: '丢弃',
      cancelText: '取消',
      variant: 'danger'
    });
    if (!confirmed) return;
    discardOutbox();
    notify('已丢弃待同步快照', 'info');
  }, [ensureEditable, outbox, confirm, discardOutbox, notify]);

  return {
    syncStatus,
    syncError: lastError,
    lastSyncTime,
    outbox,
    outboxPendingCount: outbox ? 1 : 0,
    outboxSavedAt: outbox?.savedAt ?? null,
    outboxAttempts: outbox?.attempts ?? 0,
    isOnline,
    handleRetryOutbox,
    handleDiscardOutbox,
    syncConflictOpen,
    setSyncConflictOpen,
    currentConflict,
    initialCloudCheckDone,
    needsUnlock,
    unlockWithPassword,
    handleResolveConflict,
    handleManualSync,
    handleManualPull,
    handleCreateBackup,
    handleRestoreBackup,
    handleDeleteBackup,
    handleSyncPasswordChange,
    handleViewPasswordChange
  };
}
