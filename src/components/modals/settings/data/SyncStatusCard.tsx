import React from 'react';
import { Cloud, RefreshCw } from 'lucide-react';
import { SyncStatus } from '../../../../types';
import { SYNC_API_VERSION, SYNC_DATA_SCHEMA_VERSION } from '../../../../utils/constants';
import {
    LocalSyncMeta,
    RemoteAuthInfo,
    RemoteSyncInfo,
    formatDeviceLabel,
    formatSyncTime,
    getStatusLabel
} from './types';
import { useI18n } from '../../../../i18n';

interface SyncStatusCardProps {
    isWebmaster: boolean;
    isAdmin: boolean;
    canWrite: boolean;
    passwordRequired: boolean;
    canViewHidden: boolean;
    viewPasswordRequired: boolean;
    webmasterUnlocked: boolean;
    authError: string | null;
    isCheckingAuth: boolean;
    isLoadingRemote: boolean;
    remoteInfo: RemoteSyncInfo | null;
    remoteError: string | null;
    localMeta: LocalSyncMeta | null;
    syncStatus: SyncStatus;
    syncError?: string | null;
    lastSyncTime: number | null;
    outboxPendingCount?: number;
    outboxSavedAt?: number | null;
    outboxAttempts?: number;
    isOnline?: boolean;
    readOnly?: boolean;
    onRetryOutbox?: () => void | Promise<unknown>;
    onDiscardOutbox?: () => void;
    onRefreshRemote: () => void;
    onRefreshAuth: () => Promise<RemoteAuthInfo | null>;
    onWebmasterUnlockedChange?: (unlocked: boolean) => void;
    onSiteModeChange: (mode: 'personal' | 'webmaster') => void;
}

const SyncStatusCard: React.FC<SyncStatusCardProps> = ({
    isWebmaster,
    isAdmin,
    canWrite,
    passwordRequired,
    canViewHidden,
    viewPasswordRequired,
    webmasterUnlocked,
    authError,
    isCheckingAuth,
    isLoadingRemote,
    remoteInfo,
    remoteError,
    localMeta,
    syncStatus,
    syncError = null,
    lastSyncTime,
    outboxPendingCount,
    outboxSavedAt,
    outboxAttempts,
    isOnline,
    readOnly = false,
    onRetryOutbox,
    onDiscardOutbox,
    onRefreshRemote,
    onRefreshAuth,
    onWebmasterUnlockedChange,
    onSiteModeChange
}) => {
    const { t, language } = useI18n();
    const statusBadge = getStatusLabel(syncStatus, language);
    const pendingCount = outboxPendingCount ?? 0;
    const retryAttempts = outboxAttempts ?? 0;

    return (
        <div className="mb-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/40">
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                    <Cloud size={14} className="text-slate-500" />
                    {t('settings.data.syncStatus')}
                </div>
                <button
                    type="button"
                    onClick={onRefreshRemote}
                    disabled={isLoadingRemote}
                    className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-accent transition-colors disabled:opacity-60"
                >
                    <RefreshCw size={12} className={isLoadingRemote ? 'animate-spin' : ''} />
                    {t('common.refresh')}
                </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {t('settings.data.siteMode', { mode: isWebmaster ? t('settings.data.modeWebmaster') : t('settings.data.modePersonal') })}
                </span>
                <span className="px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {t('settings.data.writePermission', {
                        value: canWrite ? t('settings.data.writeYes') : t('settings.data.writeNo'),
                        note: passwordRequired ? '' : t('settings.data.noSyncPassword')
                    })}
                </span>
                {isWebmaster && (
                    <span className="px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {t('settings.data.hiddenContent', {
                            value: canViewHidden ? t('settings.data.unlocked') : t('settings.data.locked'),
                            note: viewPasswordRequired ? '' : t('settings.data.noViewPassword')
                        })}
                    </span>
                )}
                {authError && (
                    <span className="text-red-600 dark:text-red-400 break-all">{authError}</span>
                )}
            </div>

            {syncError && (
                <div role="alert" className="mt-3 rounded-lg border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300 break-all">
                    {t('settings.data.lastSyncError', { error: syncError })}
                </div>
            )}

            <div className="mt-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className={isOnline === false ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-emerald-600 dark:text-emerald-400 font-semibold'}>
                        {t('settings.data.network', { state: isOnline === false ? t('settings.data.offline') : t('settings.data.online') })}
                    </span>
                    <span>
                        {t('settings.data.pending', {
                            value: pendingCount > 0 ? t('settings.data.pendingSnapshots', { count: pendingCount }) : t('settings.data.pendingNone')
                        })}
                    </span>
                    {pendingCount > 0 && retryAttempts > 0 && (
                        <span>{t('settings.data.attempts', { count: retryAttempts })}</span>
                    )}
                    {pendingCount > 0 && outboxSavedAt ? (
                        <span>{t('settings.data.savedAt', { time: formatSyncTime(outboxSavedAt, language) })}</span>
                    ) : null}
                </div>
                {pendingCount > 0 && canWrite && !readOnly && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => { void onRetryOutbox?.(); }}
                            className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-accent text-white hover:bg-accent/90 transition-colors"
                        >
                            {t('settings.data.retryNow')}
                        </button>
                        <button
                            type="button"
                            onClick={() => onDiscardOutbox?.()}
                            disabled={syncStatus === 'syncing'}
                            className="px-2.5 py-1 rounded-md text-[11px] font-medium border border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:text-red-500 hover:border-red-300 transition-colors disabled:opacity-50"
                        >
                            {t('settings.data.discardPending')}
                        </button>
                    </div>
                )}
            </div>

            {isWebmaster && !isAdmin && (
                <div className="mt-3 text-xs text-amber-700 dark:text-amber-300">
                    {t('settings.data.webmasterReadOnlyNotice')}
                </div>
            )}

            {isWebmaster && passwordRequired === false && (
                <div className="mt-2 text-xs text-red-600 dark:text-red-400">
                    {t('settings.data.missingPasswordWarningPrefix')}<code>SYNC_PASSWORD</code>{t('settings.data.missingPasswordWarningSuffix')}
                </div>
            )}

            <div className="mt-3 flex items-center gap-2">
                {isWebmaster && !webmasterUnlocked && (
                    <button
                        type="button"
                        onClick={async () => {
                            const result = await onRefreshAuth();
                            if (result?.canWrite && onWebmasterUnlockedChange) onWebmasterUnlockedChange(true);
                        }}
                        disabled={isCheckingAuth}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-accent text-white hover:bg-accent/90 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                        {isCheckingAuth ? t('settings.data.verifying') : t('settings.data.verifyWebmaster')}
                    </button>
                )}
                {isWebmaster && webmasterUnlocked && (
                    <button
                        type="button"
                        onClick={() => onWebmasterUnlockedChange?.(false)}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-600"
                    >
                        {t('settings.data.exitWebmaster')}
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => { void onRefreshAuth(); }}
                    disabled={isCheckingAuth}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/40 hover:text-accent disabled:opacity-60"
                >
                    {t('settings.data.refreshAuth')}
                </button>
                <div className="ml-auto text-[10px] text-slate-400">
                    API: {SYNC_API_VERSION} / Schema: v{SYNC_DATA_SCHEMA_VERSION}
                </div>
            </div>

            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-3">
                    <div className="flex items-center justify-between">
                        <div className="text-slate-600 dark:text-slate-400">{t('settings.data.local')}</div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusBadge.cls}`}>{statusBadge.text}</span>
                    </div>
                    <div className="mt-2 space-y-1 text-slate-700 dark:text-slate-200">
                        <div>{t('settings.data.lastSync', { time: formatSyncTime(lastSyncTime, language) })}</div>
                        <div>Revision: {typeof localMeta?.version === 'number' ? localMeta.version : '-'}</div>
                        <div>{t('settings.data.updatedAt', { time: formatSyncTime(localMeta?.updatedAt, language) })}</div>
                        <div>{t('settings.data.device', { device: formatDeviceLabel(localMeta?.deviceId, localMeta?.browser, localMeta?.os, language) })}</div>
                        <div>Schema: v{SYNC_DATA_SCHEMA_VERSION}</div>
                    </div>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 p-3">
                    <div className="flex items-center justify-between">
                        <div className="text-slate-600 dark:text-slate-400">{t('settings.data.cloud')}</div>
                        <span className="text-[10px] text-slate-400">
                            {remoteInfo?.apiVersion ? `API ${remoteInfo.apiVersion}` : ''}
                        </span>
                    </div>
                    <div className="mt-2 space-y-1 text-slate-700 dark:text-slate-200">
                        {remoteError ? (
                            <div className="text-red-600 dark:text-red-400 break-all">{remoteError}</div>
                        ) : (
                            <>
                                <div>Revision: {typeof remoteInfo?.meta?.version === 'number' ? remoteInfo.meta.version : '-'}</div>
                                <div>{t('settings.data.updatedAt', { time: formatSyncTime(remoteInfo?.meta?.updatedAt, language) })}</div>
                                <div>{t('settings.data.device', { device: formatDeviceLabel(remoteInfo?.meta?.deviceId, remoteInfo?.meta?.browser, remoteInfo?.meta?.os, language) })}</div>
                                <div>Schema: {typeof remoteInfo?.schemaVersion === 'number' ? `v${remoteInfo.schemaVersion}` : '-'}</div>
                            </>
                        )}
                    </div>
                </div>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700/60">
                <div className="flex items-center justify-between">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        {t('settings.data.ownerMode')}
                    </div>
                    <button
                        type="button"
                        disabled={!isAdmin}
                        onClick={() => onSiteModeChange(isWebmaster ? 'personal' : 'webmaster')}
                        className={`relative inline-flex h-5 w-10 items-center rounded-full transition-colors ${isWebmaster ? 'bg-accent' : 'bg-slate-200 dark:bg-slate-700'} ${!isAdmin ? 'opacity-60 cursor-not-allowed' : ''}`}
                        aria-pressed={isWebmaster}
                        title={!isAdmin ? t('settings.data.ownerModeNeedPassword') : undefined}
                    >
                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${isWebmaster ? 'translate-x-5' : 'translate-x-1'}`} />
                    </button>
                </div>
                <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {t('settings.data.ownerModeDesc')}
                </div>
                <div className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                    {t('settings.data.ownerModeSyncNote')}
                </div>
            </div>
        </div>
    );
};

export default SyncStatusCard;
