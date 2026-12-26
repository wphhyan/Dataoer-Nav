import { backupConflict } from '../utils/syncDiff';
import { useState, useCallback, useEffect, useRef } from 'react';
import {
  AIConfig,
  BackupLabel,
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
import { prepareAIConfigForCloudSync } from './useConfig';
import { useSyncEngine, buildSyncData } from './useSyncEngine';
import {
  SYNC_API_ENDPOINT,
  SYNC_META_KEY,
  SYNC_PASSWORD_KEY,
  VIEW_PASSWORD_KEY,
  getDeviceId
} from '../utils/constants';
import { safeGetJsonStorage, safeSetJsonStorage } from '../utils/storage';
import { getStoredCredential, removeStoredCredential, setStoredCredential } from '../utils/credentialStorage';
import { recordChangeLog } from '../utils/changeLog';
import { translate } from '../i18n';
import { buildAuthHeaders } from '../utils/authHeaders';
import { fetchSyncJson, getSyncRetryDelay, isRetryableSyncStatus } from '../utils/syncTransport';

interface UseCloudSyncOptions {
  isLoaded: boolean;
  hasPersistedData: boolean;
  hydratedSyncBase?: SyncMetadata | null;
  markBookmarkSyncBase: (meta: SyncMetadata) => void;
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
  updateData: (links: LinkItem[], categories: Category[], source?: 'local' | 'remote') => void;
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
  hydratedSyncBase,
  markBookmarkSyncBase,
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
  const [initialPullAttempts, setInitialPullAttempts] = useState(0);
  const [passwordRefreshing, setPasswordRefreshing] = useState(false);

  const hasInitialSyncRun = useRef(false);
  const initialPullInFlightRef = useRef(false);
  const suppressNextAutoSyncRef = useRef(false);
  const prevSyncDataRef = useRef<string | null>(null);
  const prevSyncedInputsRef = useRef<readonly unknown[] | null>(null);
  const syncPasswordRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncPasswordRefreshIdRef = useRef(0);
  const lastSyncPasswordRef = useRef(getStoredCredential(SYNC_PASSWORD_KEY).trim());
  const viewPasswordRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewPasswordRefreshIdRef = useRef(0);
  const lastViewPasswordRef = useRef(getStoredCredential(VIEW_PASSWORD_KEY).trim());
  const isSyncPasswordRefreshingRef = useRef(false);

  // This revision belongs to this tab's in-memory data. Other tabs may update
  // the shared diagnostic record without changing what this tab has loaded.
  const [initialMeta] = useState(() => safeGetJsonStorage<SyncMetadata | null>(SYNC_META_KEY, null));
  const tabMetaRef = useRef(initialMeta);
  const baseHydratedRef = useRef(false);
  if (isLoaded && !baseHydratedRef.current) {
    baseHydratedRef.current = true;
    if (hydratedSyncBase !== undefined) tabMetaRef.current = hydratedSyncBase;
  }
  const getLocalSyncMeta = useCallback(() => tabMetaRef.current, []);
  const saveLocalSyncMeta = useCallback((meta: SyncMetadata) => {
    tabMetaRef.current = meta;
    safeSetJsonStorage(SYNC_META_KEY, meta);
    markBookmarkSyncBase(meta);
  }, [markBookmarkSyncBase]);

  const buildCurrentSyncData = useCallback(() => buildSyncData(
    links,
    categories,
    {
      mode: searchMode,
      externalSources: externalSearchSources,
      ...(selectedSearchSourceId ? { selectedSourceId: selectedSearchSourceId } : {})
    },
    prepareAIConfigForCloudSync(aiConfig),
    siteSettings,
    privateVaultCipher || undefined
  ), [links, categories, searchMode, externalSearchSources, selectedSearchSourceId, aiConfig, siteSettings, privateVaultCipher]);
  const currentDataRef = useRef(buildCurrentSyncData);
  currentDataRef.current = buildCurrentSyncData;

  const handleSyncConflict = useCallback((_conflict: SyncConflict) => {
    setSyncConflictOpen(true);
  }, []);

  const updateRemoteMode = useCallback((data: YNavSyncData) => {
    if (data.siteSettings) setRemoteSiteMode(data.siteSettings.siteMode === 'webmaster' ? 'webmaster' : 'personal');
  }, [setRemoteSiteMode]);

  const handleSyncComplete = useCallback((data: YNavSyncData, source?: 'push') => {
    updateRemoteMode(data);
    if (source === 'push') return;
    saveLocalSyncMeta(data.meta);
    if (data.links && data.categories) {
      updateData(data.links, data.categories, 'remote');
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
      prevSyncedInputsRef.current = null;
    }
  }, [
    updateData,
    restoreSearchConfig,
    restoreAIConfig,
    restoreSiteSettings,
    updateRemoteMode,
    applyRemotePrivateVault,
    saveLocalSyncMeta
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
    getLastPullStatus,
    reconcileOutbox,
    getPendingOutbox,
    allowOutboxRetry,
    retryOutbox,
    discardOutbox
  } = useSyncEngine({
    autoSyncEnabled: initialCloudCheckDone && initialPullAttempts === 0 && !passwordRefreshing && !needsUnlock && !isReadOnly && !isSortingMode && !isSortingPinned,
    getLocalSyncMeta,
    saveLocalSyncMeta,
    onConflict: handleSyncConflict,
    onSyncComplete: handleSyncComplete,
    onError: handleSyncError
  });

  const checkCloudData = useCallback(async () => {
    if (initialPullInFlightRef.current) return;
    initialPullInFlightRef.current = true;
    try {
      const localMeta = getLocalSyncMeta();
      const localVersion = localMeta?.version ?? 0;
      const cloudData = await pullFromCloud();
      const status = getLastPullStatus();

      if (status !== null && isRetryableSyncStatus(status)) {
        setInitialPullAttempts(attempts => attempts + 1);
        return;
      }
      setInitialPullAttempts(0);
      if (!cloudData && !hasPersistedData && status === 401) {
        setNeedsUnlock(true);
        return;
      }

      const pending = getPendingOutbox();
      if (cloudData?.links && cloudData.categories) {
        updateRemoteMode(cloudData);
        const reconciliation = reconcileOutbox(cloudData);
        if (reconciliation === 'acknowledged') {
          handleSyncComplete(cloudData);
          return;
        }
        if (reconciliation === 'predecessor' && pending) {
          handleSyncComplete({ ...pending.data, meta: cloudData.meta });
          return;
        }
        if (cloudData.siteSettings?.siteMode === 'webmaster' && !cloudData.meta.deviceId) {
          handleSyncComplete(cloudData);
          return;
        }
        const localData = pending?.data ?? currentDataRef.current();
        if (!hasPersistedData && !pending && JSON.stringify(localData) === prevSyncDataRef.current) {
          handleSyncComplete(cloudData);
          return;
        }
        if (cloudData.meta.version !== (pending?.baseVersion ?? localVersion) ||
            ((pending ? pending.baseRevision : localMeta?.revision) !== undefined &&
             (pending ? pending.baseRevision : localMeta?.revision) !== cloudData.meta.revision)) {
          reportConflict({
            localData: { ...localData, meta: { updatedAt: localMeta?.updatedAt ?? 0, deviceId: localMeta?.deviceId || getDeviceId(), version: localVersion } },
            remoteData: cloudData
          });
        } else if (pending) {
          handleSyncComplete({ ...pending.data, meta: cloudData.meta });
        } else if (JSON.stringify(localData) === prevSyncDataRef.current) {
          handleSyncComplete(cloudData);
        } else {
          schedulePush(localData);
        }
      } else if (status === null && hasPersistedData && !pending) {
        schedulePush(currentDataRef.current());
      }
    } finally {
      initialPullInFlightRef.current = false;
      setInitialCloudCheckDone(true);
    }
  }, [getLocalSyncMeta, pullFromCloud, getLastPullStatus, hasPersistedData, getPendingOutbox, reconcileOutbox, handleSyncComplete, updateRemoteMode, reportConflict, schedulePush]);

  useEffect(() => {
    if (!isLoaded || hasInitialSyncRun.current) return;
    hasInitialSyncRun.current = true;
    prevSyncedInputsRef.current = [
      links,
      categories,
      searchMode,
      externalSearchSources,
      selectedSearchSourceId,
      aiConfig,
      siteSettings,
      privateVaultCipher
    ];
    prevSyncDataRef.current = JSON.stringify(currentDataRef.current());
    void checkCloudData();
  }, [isLoaded, checkCloudData, links, categories, searchMode, externalSearchSources, selectedSearchSourceId, aiConfig, siteSettings, privateVaultCipher]);

  useEffect(() => {
    if (!initialPullAttempts) return;
    const retry = () => { if (navigator.onLine) void checkCloudData(); };
    const timer = isOnline ? setTimeout(retry, getSyncRetryDelay(initialPullAttempts)) : null;
    window.addEventListener('online', retry);
    return () => {
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener('online', retry);
    };
  }, [initialPullAttempts, isOnline, checkCloudData]);

  const unlockWithPassword = useCallback(async (password: string): Promise<{ ok: boolean; error?: string }> => {
    const trimmed = password.trim();
    if (!trimmed) return { ok: false, error: translate('cloudSync.authRequired') };

    setStoredCredential(SYNC_PASSWORD_KEY, trimmed);
    lastSyncPasswordRef.current = trimmed;

    const cloudData = await pullFromCloud();
    if (cloudData && cloudData.links && cloudData.categories) {
      handleSyncComplete(cloudData);
      setInitialPullAttempts(0);
      setNeedsUnlock(false);
      void refreshRemoteAuth();
      return { ok: true };
    }

    const status = getLastPullStatus();
    if (status === null) {
      // 请求成功但云端还没有数据：密码正确，以空白站点开始
      setNeedsUnlock(false);
      setInitialPullAttempts(0);
      void refreshRemoteAuth();
      return { ok: true };
    }

    removeStoredCredential(SYNC_PASSWORD_KEY);
    lastSyncPasswordRef.current = '';
    if (status === 401) return { ok: false, error: translate('cloudSync.wrongPassword') };
    if (status === 0) return { ok: false, error: translate('cloudSync.unreachable') };
    return { ok: false, error: translate('cloudSync.unlockFailed', undefined, { status }) };
  }, [pullFromCloud, handleSyncComplete, getLastPullStatus, refreshRemoteAuth]);

  // Auto-sync on data change
  useEffect(() => {
    // 跳过初始加载阶段与排序预览阶段
    if (!isLoaded || !hasInitialSyncRun.current || currentConflict) return;
    if (isSyncPasswordRefreshingRef.current) return;
    if (needsUnlock) return;
    if (isReadOnly || isSortingMode || isSortingPinned) return;

    const currentInputs = [
      links,
      categories,
      searchMode,
      externalSearchSources,
      selectedSearchSourceId,
      aiConfig,
      siteSettings,
      privateVaultCipher
    ] as const;

    const prevInputs = prevSyncedInputsRef.current;
    if (
      !suppressNextAutoSyncRef.current
      && prevInputs
      && prevInputs.length === currentInputs.length
      && currentInputs.every((value, index) => Object.is(value, prevInputs[index]))
    ) {
      return;
    }

    const syncData = buildCurrentSyncData();
    const serialized = JSON.stringify(syncData);
    prevSyncedInputsRef.current = currentInputs;

    if (suppressNextAutoSyncRef.current) {
      suppressNextAutoSyncRef.current = false;
      prevSyncDataRef.current = serialized;
      return;
    }

    if (serialized !== prevSyncDataRef.current) {
      prevSyncDataRef.current = serialized;
      schedulePush(syncData, serialized);
    }
  }, [isLoaded, links, categories, searchMode, externalSearchSources, selectedSearchSourceId, aiConfig, siteSettings, privateVaultCipher, buildCurrentSyncData, schedulePush, currentConflict, isReadOnly, isSortingMode, isSortingPinned, needsUnlock, passwordRefreshing]);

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

  const resolvingRef = useRef(false);
  const activeConflict = useRef(currentConflict);
  activeConflict.current = currentConflict;
  const handleResolveConflict = useCallback(async (choice: 'local' | 'remote' | 'merge', cloudFields?: ReadonlySet<string>) => {
    if (!currentConflict || resolvingRef.current || !ensureEditable(translate('cloudSync.actionRetry'))) return;
    resolvingRef.current = true;
    try {
      const backedUp = await backupConflict(currentConflict, choice, cloudFields, createBackup,
        () => currentConflict === activeConflict.current);
      if (currentConflict !== activeConflict.current) return;
      if (!backedUp) {
        notify(translate('cloudSync.autoBackupFailed'), 'warning');
        return;
      }
      notify(translate('cloudSync.autoBackupDone'), 'info');
      if (choice !== 'remote') suppressNextAutoSyncRef.current = true;
      resolveSyncConflict(choice, cloudFields);
      setSyncConflictOpen(false);
    } finally {
      resolvingRef.current = false;
    }
  }, [currentConflict, ensureEditable, createBackup, notify, resolveSyncConflict]);

  const handleManualSync = useCallback(async () => {
    if (!ensureEditable(translate('cloudSync.actionRetry')) || currentConflict || needsUnlock) return;
    if (initialPullAttempts > 0) { await checkCloudData(); return; }
    if (getPendingOutbox()) await retryOutbox();
    else await pushToCloud(buildCurrentSyncData());
  }, [buildCurrentSyncData, pushToCloud, ensureEditable, currentConflict, needsUnlock, initialPullAttempts, checkCloudData, getPendingOutbox, retryOutbox]);

  const handleCreateBackup = useCallback(async (label?: BackupLabel) => {
    if (!ensureEditable(translate('cloudSync.actionCreateBackup'))) return false;
    const success = await createBackup(buildCurrentSyncData(), label);
    if (success) {
      notify(translate('cloudSync.backupCreated'), 'success');
    } else {
      notify(translate('cloudSync.backupFailed'), 'error');
    }
    return success;
  }, [ensureEditable, buildCurrentSyncData, createBackup, notify]);

  const handleManualPull = useCallback(async () => {
    const localMeta = getLocalSyncMeta();
    const localVersion = localMeta?.version ?? 0;
    const localUpdatedAt = typeof localMeta?.updatedAt === 'number' ? localMeta.updatedAt : 0;
    const localDeviceId = localMeta?.deviceId || getDeviceId();
    const cloudData = await pullFromCloud();
    if (getLastPullStatus() === null) setInitialPullAttempts(0);
    if (cloudData && cloudData.links && cloudData.categories) {
      updateRemoteMode(cloudData);
      const reconciliation = reconcileOutbox(cloudData);
      if (reconciliation === 'acknowledged' || (cloudData.siteSettings?.siteMode === 'webmaster' && !cloudData.meta.deviceId)) {
        handleSyncComplete(cloudData);
        return;
      }
      if (reconciliation === 'predecessor') {
        allowOutboxRetry();
        return;
      }
      const pending = getPendingOutbox();
      if (cloudData.meta.version !== (pending?.baseVersion ?? localVersion) ||
          ((pending ? pending.baseRevision : localMeta?.revision) !== undefined &&
           (pending ? pending.baseRevision : localMeta?.revision) !== cloudData.meta.revision)) {
        const localData = pending?.data ?? currentDataRef.current();
        reportConflict({
          localData: { ...localData, meta: { updatedAt: localUpdatedAt, deviceId: localDeviceId, version: localVersion } },
          remoteData: cloudData
        });
        return;
      }
      if (pending) {
        allowOutboxRetry();
        return;
      }
      handleSyncComplete(cloudData);
    } else if (getLastPullStatus() === null) {
      allowOutboxRetry();
    }
  }, [pullFromCloud, handleSyncComplete, updateRemoteMode, getLocalSyncMeta, reconcileOutbox, getPendingOutbox, allowOutboxRetry, getLastPullStatus, reportConflict]);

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
      setPasswordRefreshing(false);
      return;
    }

    isSyncPasswordRefreshingRef.current = true;
    setPasswordRefreshing(true);
    syncPasswordRefreshIdRef.current += 1;
    const refreshId = syncPasswordRefreshIdRef.current;
    syncPasswordRefreshTimerRef.current = setTimeout(() => {
      syncPasswordRefreshTimerRef.current = null;
      handleManualPull()
        .finally(() => {
          if (syncPasswordRefreshIdRef.current === refreshId) {
            isSyncPasswordRefreshingRef.current = false;
            setPasswordRefreshing(false);
            refreshRemoteAuth();
          }
        });
    }, 600);
  }, [handleManualPull, refreshRemoteAuth]);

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
    if (!ensureEditable(translate('cloudSync.actionRestoreBackup'))) return false;
    if (currentConflict || getPendingOutbox()) {
      notify(translate('syncEngine.restorePending'), 'warning');
      return false;
    }
    const base = getLocalSyncMeta();
    const snapshot = currentDataRef.current;
    const result = await fetchSyncJson(
      `${SYNC_API_ENDPOINT}?action=previewBackup&backupKey=${encodeURIComponent(backupKey)}`,
      { headers: buildAuthHeaders({}), cache: 'no-store' }
    ).catch(() => null);
    const preview = result?.result?.preview;
    const fingerprint = result?.result?.fingerprint;
    if (!result?.response.ok || !result.result?.success || !preview?.links || !preview.categories
        || typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)) {
      notify(translate('cloudSync.previewFailed'), 'error');
      return false;
    }
    const stale = () => currentDataRef.current !== snapshot || getLocalSyncMeta() !== base
      || preview.version !== (base?.version ?? 0) || preview.revision !== (base?.revision ?? null);
    if (stale()) {
      notify(translate('syncEngine.restoreVersionChanged'), 'warning');
      return false;
    }
    const confirmed = await confirm({
      title: translate('cloudSync.previewTitle'),
      message: [
        translate('cloudSync.previewLinks', undefined, preview.links),
        translate('cloudSync.previewCategories', undefined, preview.categories),
        preview.settingsChanged && translate('cloudSync.previewSettings'),
        preview.vaultChanged && translate('cloudSync.previewVault'),
        translate('cloudSync.restoreConfirmMessage')
      ].filter(Boolean).join('\n\n'),
      confirmText: translate('settings.data.restore'),
      cancelText: translate('common.cancel'),
      variant: 'danger'
    });
    if (!confirmed) return false;
    if (stale()) {
      notify(translate('syncEngine.restoreVersionChanged'), 'warning');
      return false;
    }
    const restoredData = await restoreBackup(backupKey, fingerprint);
    if (!restoredData) return false;
    recordChangeLog({ action: 'restore', summary: '' });
    if (!getPendingOutbox()) {
      handleSyncComplete(restoredData);
      notify(translate('cloudSync.restoreSuccess'), 'success');
    }
    return true;
  }, [ensureEditable, confirm, restoreBackup, getPendingOutbox, handleSyncComplete, notify, currentConflict, getLocalSyncMeta]);

  const handleDeleteBackup = useCallback(async (backupKey: string) => {
    if (!ensureEditable(translate('cloudSync.actionDeleteBackup'))) return false;
    const confirmed = await confirm({
      title: translate('cloudSync.deleteBackupTitle'),
      message: translate('cloudSync.deleteBackupMessage'),
      confirmText: translate('common.delete'),
      cancelText: translate('common.cancel'),
      variant: 'danger'
    });
    if (!confirmed) return false;

    const success = await deleteBackup(backupKey);
    if (!success) {
      notify(translate('cloudSync.deleteFailed'), 'error');
      return false;
    }

    notify(translate('cloudSync.backupDeleted'), 'success');
    return true;
  }, [ensureEditable, confirm, deleteBackup, notify]);

  const handleRetryOutbox = useCallback(async () => {
    if (!ensureEditable(translate('cloudSync.actionRetry'))) return false;
    if (needsUnlock || currentConflict) return false;
    if (initialPullAttempts > 0) {
      await checkCloudData();
      if (getLastPullStatus() !== null) return false;
    }
    const success = await retryOutbox();
    if (success) {
      notify(translate('cloudSync.retrySuccess'), 'success');
    } else {
      notify(translate('cloudSync.retryFailed'), 'error');
    }
    return success;
  }, [ensureEditable, retryOutbox, notify, needsUnlock, currentConflict, initialPullAttempts, checkCloudData, getLastPullStatus]);

  const handleDiscardOutbox = useCallback(async () => {
    if (!ensureEditable(translate('cloudSync.actionDiscard'))) return;
    if (!outbox) return;
    const confirmed = await confirm({
      title: translate('cloudSync.discardTitle'),
      message: translate('cloudSync.discardMessage'),
      confirmText: translate('cloudSync.discardConfirm'),
      cancelText: translate('common.cancel'),
      variant: 'danger'
    });
    if (!confirmed) return;
    discardOutbox();
    notify(translate('cloudSync.discardDone'), 'info');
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
