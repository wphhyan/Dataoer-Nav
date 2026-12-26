import type { BackupLabel } from '../../../types';
import type { BackupLink } from '../../../utils/backupLinks';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Database, Upload, Download, HardDrive } from 'lucide-react';
import { SiteSettings, SyncStatus } from '../../../types';
import { SYNC_API_ENDPOINT, SYNC_META_KEY, SYNC_PASSWORD_KEY, VIEW_PASSWORD_KEY } from '../../../utils/constants';
import { buildAuthHeaders } from '../../../utils/authHeaders';
import { estimateLocalStorageUsage, formatStorageBytes, safeGetJsonStorage } from '../../../utils/storage';
import {
    getStoredCredential,
    isSessionOnlyCredentialsEnabled,
    setSessionOnlyCredentialsEnabled,
    setStoredCredential
} from '../../../utils/credentialStorage';
import { fetchSyncJson, SyncTimeoutError } from '../../../utils/syncTransport';
import { BackupItem, LocalSyncMeta, RemoteAuthInfo, RemoteSyncInfo } from './data/types';
import SyncCredentialsCard from './data/SyncCredentialsCard';
import SyncStatusCard from './data/SyncStatusCard';
import PrivacyGroupCard from './data/PrivacyGroupCard';
import BackupListCard from './data/BackupListCard';
import ChangeHistoryCard from './data/ChangeHistoryCard';
import RecycleBinCard from './data/RecycleBinCard';
import { RecycleBinEntry } from '../../../utils/recycleBin';
import { useI18n } from '../../../i18n';

interface DataTabProps {
    onOpenImport: () => void;
    onOpenExport: () => void;
    onClose: () => void;
    onCreateBackup: (label?: BackupLabel) => Promise<boolean>;
    onRecoverLink: (link: BackupLink) => boolean;
    onRestoreBackup: (backupKey: string) => Promise<boolean>;
    onDeleteBackup: (backupKey: string) => Promise<boolean>;
    onSyncPasswordChange: (password: string) => void;
    onViewPasswordChange: (password: string) => void;
    useSeparatePrivacyPassword: boolean;
    onMigratePrivacyMode: (payload: { useSeparatePassword: boolean; oldPassword: string; newPassword: string }) => Promise<boolean>;
    privacyGroupEnabled: boolean;
    onTogglePrivacyGroup: (enabled: boolean) => void;
    privacyAutoUnlockEnabled: boolean;
    onTogglePrivacyAutoUnlock: (enabled: boolean) => void;
    syncStatus?: SyncStatus;
    syncError?: string | null;
    lastSyncTime?: number | null;
    outboxPendingCount?: number;
    outboxSavedAt?: number | null;
    outboxAttempts?: number;
    isOnline?: boolean;
    onRetryOutbox?: () => void | Promise<unknown>;
    onDiscardOutbox?: () => void;
    recycleBin?: RecycleBinEntry[];
    onRestoreRecycleEntry?: (entryIds: string[]) => void;
    onDeleteRecycleEntry?: (entryId: string) => void;
    onEmptyRecycleBin?: () => void;
    readOnly?: boolean;
    siteSettings: SiteSettings;
    onSiteSettingChange: (key: keyof SiteSettings, value: any) => void;
    webmasterUnlocked?: boolean;
    onWebmasterUnlockedChange?: (unlocked: boolean) => void;
}

const DataTab: React.FC<DataTabProps> = ({
    onOpenImport,
    onOpenExport,
    onClose,
    onRecoverLink,
    onCreateBackup,
    onRestoreBackup,
    onDeleteBackup,
    onSyncPasswordChange,
    onViewPasswordChange,
    useSeparatePrivacyPassword,
    onMigratePrivacyMode,
    privacyGroupEnabled,
    onTogglePrivacyGroup,
    privacyAutoUnlockEnabled,
    onTogglePrivacyAutoUnlock,
    syncStatus = 'idle' as SyncStatus,
    syncError = null,
    lastSyncTime = null,
    outboxPendingCount,
    outboxSavedAt,
    outboxAttempts,
    isOnline,
    onRetryOutbox,
    onDiscardOutbox,
    recycleBin,
    onRestoreRecycleEntry,
    onDeleteRecycleEntry,
    onEmptyRecycleBin,
    readOnly = false,
    siteSettings,
    onSiteSettingChange,
    webmasterUnlocked = false,
    onWebmasterUnlockedChange
}) => {
    const { t } = useI18n();
    const [password, setPassword] = useState(() => getStoredCredential(SYNC_PASSWORD_KEY));
    const [viewPassword, setViewPassword] = useState(() => getStoredCredential(VIEW_PASSWORD_KEY));
    const [sessionOnlyCredentials, setSessionOnlyCredentials] = useState(() => isSessionOnlyCredentialsEnabled());
    const [backups, setBackups] = useState<BackupItem[]>([]);
    const [isLoadingBackups, setIsLoadingBackups] = useState(false);
    const [backupError, setBackupError] = useState<string | null>(null);
    const [localMeta, setLocalMeta] = useState<LocalSyncMeta | null>(null);
    const [storageUsage, setStorageUsage] = useState(() => estimateLocalStorageUsage());
    const [remoteInfo, setRemoteInfo] = useState<RemoteSyncInfo | null>(null);
    const [remoteError, setRemoteError] = useState<string | null>(null);
    const [isLoadingRemote, setIsLoadingRemote] = useState(false);
    const [authInfo, setAuthInfo] = useState<RemoteAuthInfo | null>(null);
    const [authError, setAuthError] = useState<string | null>(null);
    const [isCheckingAuth, setIsCheckingAuth] = useState(false);
    const authCheckSeqRef = useRef(0);
    const hasCheckedInitialAuthRef = useRef(false);

    useEffect(() => {
        setLocalMeta(safeGetJsonStorage<LocalSyncMeta | null>(SYNC_META_KEY, null));
        setStorageUsage(estimateLocalStorageUsage());
    }, [syncStatus, lastSyncTime, recycleBin]);

    const handlePasswordChange = (newVal: string) => {
        setPassword(newVal);
        setStoredCredential(SYNC_PASSWORD_KEY, newVal);
        onSyncPasswordChange(newVal);
    };

    const handleViewPasswordChange = (newVal: string) => {
        setViewPassword(newVal);
        setStoredCredential(VIEW_PASSWORD_KEY, newVal);
        onViewPasswordChange(newVal);
    };

    const handleSessionOnlyChange = (enabled: boolean) => {
        setSessionOnlyCredentials(enabled);
        setSessionOnlyCredentialsEnabled(enabled);
    };

    const getAuthHeaders = useCallback(() => buildAuthHeaders({ includeJson: true, includeViewPassword: true }), []);

    const fetchRemoteInfo = useCallback(async () => {
        setIsLoadingRemote(true);
        setRemoteError(null);
        try {
            const { response, result } = await fetchSyncJson(SYNC_API_ENDPOINT, { headers: getAuthHeaders() });
            if (!response.ok || !result?.success) {
                setRemoteInfo(null);
                setRemoteError(result?.error || t('settings.data.remoteStatusFailed'));
                return;
            }
            const data = result.data || null;
            setRemoteInfo({
                apiVersion: result.apiVersion,
                schemaVersion: data?.schemaVersion,
                meta: data?.meta
            });
        } catch (error: any) {
            setRemoteInfo(null);
            setRemoteError(error instanceof SyncTimeoutError ? t('syncEngine.timeout') : error.message || t('settings.data.networkError'));
        } finally {
            setIsLoadingRemote(false);
        }
    }, [getAuthHeaders, t]);

    const fetchAuthInfo = useCallback(async (): Promise<RemoteAuthInfo | null> => {
        const seq = ++authCheckSeqRef.current;
        setIsCheckingAuth(true);
        setAuthError(null);
        try {
            const { response, result } = await fetchSyncJson(`${SYNC_API_ENDPOINT}?action=whoami`, { headers: getAuthHeaders() });
            if (seq !== authCheckSeqRef.current) return null;
            if (!response.ok || !result?.success) {
                setAuthInfo(null);
                setAuthError(result?.error || t('settings.data.authCheckFailed'));
                return null;
            }
            const next = {
                passwordRequired: !!result.passwordRequired,
                canWrite: !!result.canWrite,
                viewPasswordRequired: !!result.viewPasswordRequired,
                canView: !!result.canView
            };
            setAuthInfo(next);
            return next;
        } catch (error: any) {
            if (seq !== authCheckSeqRef.current) return null;
            setAuthInfo(null);
            setAuthError(error instanceof SyncTimeoutError ? t('syncEngine.timeout') : error.message || t('settings.data.networkError'));
            return null;
        } finally {
            if (seq === authCheckSeqRef.current) {
                setIsCheckingAuth(false);
            }
        }
    }, [getAuthHeaders, t]);

    const fetchBackups = useCallback(async () => {
        setIsLoadingBackups(true);
        setBackupError(null);
        try {
            const { response, result } = await fetchSyncJson(`${SYNC_API_ENDPOINT}?action=backups`, {
                headers: getAuthHeaders()
            });
            if (!response.ok || !result?.success) {
                setBackupError(result?.error || t('settings.data.backupListFailed'));
                setBackups([]);
                return;
            }
            setBackups(Array.isArray(result.backups) ? result.backups : []);
        } catch (error: any) {
            setBackupError(error.message || t('settings.data.networkError'));
        } finally {
            setIsLoadingBackups(false);
        }
    }, [getAuthHeaders, t]);

    const isSyncPasswordReady = password.trim().length > 0;
    const isWebmaster = siteSettings?.siteMode === 'webmaster';
    const canWrite = authInfo?.canWrite ?? false;
    const passwordRequired = authInfo?.passwordRequired ?? false;
    const canViewHidden = authInfo?.canView ?? false;
    const viewPasswordRequired = authInfo?.viewPasswordRequired ?? false;
    const isAdmin = !readOnly && canWrite && (!isWebmaster || webmasterUnlocked);

    useEffect(() => {
        if (!isAdmin) {
            setBackups([]);
            setBackupError(null);
            return;
        }
        fetchBackups();
    }, [fetchBackups, isAdmin]);

    useEffect(() => {
        fetchRemoteInfo();
    }, [fetchRemoteInfo]);

    useEffect(() => {
        if (!hasCheckedInitialAuthRef.current) {
            hasCheckedInitialAuthRef.current = true;
            void fetchAuthInfo();
            return;
        }
        const timer = setTimeout(() => {
            void fetchAuthInfo();
        }, 450);
        return () => clearTimeout(timer);
    }, [fetchAuthInfo, password, viewPassword]);

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <div>
                <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200 mb-4 flex items-center gap-2">
                    <Database size={16} className="text-slate-500" />
                    {t('settings.data.title')}
                </h4>

                <SyncCredentialsCard
                    password={password}
                    viewPassword={viewPassword}
                    sessionOnly={sessionOnlyCredentials}
                    onPasswordChange={handlePasswordChange}
                    onViewPasswordChange={handleViewPasswordChange}
                    onSessionOnlyChange={handleSessionOnlyChange}
                />

                <SyncStatusCard
                    isWebmaster={isWebmaster}
                    isAdmin={isAdmin}
                    canWrite={canWrite}
                    passwordRequired={passwordRequired}
                    canViewHidden={canViewHidden}
                    viewPasswordRequired={viewPasswordRequired}
                    webmasterUnlocked={webmasterUnlocked}
                    authError={authError}
                    isCheckingAuth={isCheckingAuth}
                    isLoadingRemote={isLoadingRemote}
                    remoteInfo={remoteInfo}
                    remoteError={remoteError}
                    localMeta={localMeta}
                    syncStatus={syncStatus}
                    syncError={syncError}
                    lastSyncTime={lastSyncTime}
                    outboxPendingCount={outboxPendingCount}
                    outboxSavedAt={outboxSavedAt}
                    outboxAttempts={outboxAttempts}
                    isOnline={isOnline}
                    readOnly={readOnly}
                    onRetryOutbox={onRetryOutbox}
                    onDiscardOutbox={onDiscardOutbox}
                    onRefreshRemote={fetchRemoteInfo}
                    onRefreshAuth={fetchAuthInfo}
                    onWebmasterUnlockedChange={onWebmasterUnlockedChange}
                    onSiteModeChange={(mode) => onSiteSettingChange('siteMode', mode)}
                />

                <PrivacyGroupCard
                    privacyGroupEnabled={privacyGroupEnabled}
                    onTogglePrivacyGroup={onTogglePrivacyGroup}
                    privacyAutoUnlockEnabled={privacyAutoUnlockEnabled}
                    onTogglePrivacyAutoUnlock={onTogglePrivacyAutoUnlock}
                    useSeparatePrivacyPassword={useSeparatePrivacyPassword}
                    isSyncPasswordReady={isSyncPasswordReady}
                    onMigratePrivacyMode={onMigratePrivacyMode}
                />

                <BackupListCard
                    backups={isAdmin ? backups : []}
                    isLoadingBackups={isLoadingBackups}
                    backupError={backupError}
                    canWrite={canWrite}
                    isAdmin={isAdmin}
                    onRecoverLink={onRecoverLink}
                    onCreateBackup={onCreateBackup}
                    onRestoreBackup={onRestoreBackup}
                    onDeleteBackup={onDeleteBackup}
                    onRefreshBackups={fetchBackups}
                />

                <ChangeHistoryCard />

                <RecycleBinCard
                    entries={recycleBin ?? []}
                    readOnly={readOnly}
                    onRestore={(ids) => onRestoreRecycleEntry?.(ids)}
                    onDeleteEntry={(entryId) => onDeleteRecycleEntry?.(entryId)}
                    onEmpty={() => onEmptyRecycleBin?.()}
                />

                <div className={`mb-6 p-4 rounded-xl border ${
                    storageUsage.level === 'critical'
                        ? 'bg-red-50/70 dark:bg-red-950/20 border-red-200 dark:border-red-900/60'
                        : storageUsage.level === 'warning'
                            ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60'
                            : 'bg-slate-50/80 dark:bg-slate-800/50 border-slate-200/80 dark:border-slate-700/70'
                }`}>
                    <div className="flex items-center justify-between gap-2 text-xs mb-2">
                        <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                            <HardDrive size={14} className="text-slate-500" />
                            {t('settings.data.localStorageTitle')}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                            {t('settings.data.localStorageUsage', {
                                used: formatStorageBytes(storageUsage.totalBytes),
                                quota: formatStorageBytes(storageUsage.quotaBytes)
                            })}
                        </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-700 overflow-hidden">
                        <div
                            className={`h-full rounded-full transition-all ${
                                storageUsage.level === 'critical'
                                    ? 'bg-red-500'
                                    : storageUsage.level === 'warning'
                                        ? 'bg-amber-500'
                                        : 'bg-accent'
                            }`}
                            style={{ width: `${Math.max(2, Math.round(storageUsage.ratio * 100))}%` }}
                        />
                    </div>
                    {storageUsage.level !== 'ok' && (
                        <p className={`mt-2 text-xs ${
                            storageUsage.level === 'critical'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-300'
                        }`}>
                            {t(storageUsage.level === 'critical' ? 'settings.data.localStorageCritical' : 'settings.data.localStorageWarning')}
                        </p>
                    )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <button
                        onClick={() => {
                            onOpenImport();
                            onClose();
                        }}
                        disabled={!isAdmin}
                        title={!isAdmin ? t('settings.data.importLocked') : undefined}
                        className="flex flex-col items-center justify-center gap-3 p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 hover:border-accent hover:bg-accent/5 dark:hover:bg-accent/10 transition-all group disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                        <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 group-hover:text-accent group-hover:bg-white dark:group-hover:bg-slate-700 transition-colors shadow-sm">
                            <Upload size={24} />
                        </div>
                        <div className="text-center">
                            <div className="font-bold text-slate-700 dark:text-slate-200 group-hover:text-accent">{t('settings.data.importTitle')}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('settings.data.importHint')}</div>
                        </div>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            onOpenExport();
                            onClose();
                        }}
                        className="flex flex-col items-center justify-center gap-3 p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 hover:border-accent hover:bg-accent/5 dark:hover:bg-accent/10 transition-all group"
                    >
                        <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 dark:text-slate-400 group-hover:text-accent group-hover:bg-white dark:group-hover:bg-slate-700 transition-colors shadow-sm">
                            <Download size={24} />
                        </div>
                        <div className="text-center">
                            <div className="font-bold text-slate-700 dark:text-slate-200 group-hover:text-accent">{t('settings.data.exportTitle')}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('settings.data.exportHint')}</div>
                        </div>
                    </button>
                </div>
            </div>
        </div>
    );
};

export default DataTab;
