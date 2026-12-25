import React, { useState, useCallback } from 'react';
import { RefreshCw, Clock, Cpu, CloudUpload, CloudDownload, Trash2 } from 'lucide-react';
import { BackupItem, formatBackupTime, formatDeviceLabel } from './types';
import { useI18n } from '../../../../i18n';

interface BackupListCardProps {
    backups: BackupItem[];
    isLoadingBackups: boolean;
    backupError: string | null;
    canWrite: boolean;
    isAdmin: boolean;
    onCreateBackup: () => Promise<boolean>;
    onRestoreBackup: (backupKey: string) => Promise<boolean>;
    onDeleteBackup: (backupKey: string) => Promise<boolean>;
    onRefreshBackups: () => Promise<void>;
}

const BackupListCard: React.FC<BackupListCardProps> = ({
    backups,
    isLoadingBackups,
    backupError,
    canWrite,
    isAdmin,
    onCreateBackup,
    onRestoreBackup,
    onDeleteBackup,
    onRefreshBackups
}) => {
    const { t, language } = useI18n();
    const [isCreatingBackup, setIsCreatingBackup] = useState(false);
    const [createError, setCreateError] = useState<string | null>(null);
    const [restoringKey, setRestoringKey] = useState<string | null>(null);
    const [deletingKey, setDeletingKey] = useState<string | null>(null);

    const handleCreateBackup = useCallback(async () => {
        setIsCreatingBackup(true);
        setCreateError(null);
        try {
            const success = await onCreateBackup();
            if (!success) {
                setCreateError(t('settings.data.createBackupFailed'));
                return;
            }
            await onRefreshBackups();
        } finally {
            setIsCreatingBackup(false);
        }
    }, [onRefreshBackups, onCreateBackup, t]);

    const handleRestoreBackup = useCallback(async (backupKey: string) => {
        setRestoringKey(backupKey);
        try {
            const success = await onRestoreBackup(backupKey);
            if (success) {
                await onRefreshBackups();
            }
        } finally {
            setRestoringKey(null);
        }
    }, [onRefreshBackups, onRestoreBackup]);

    const handleDeleteBackup = useCallback(async (backupKey: string) => {
        setDeletingKey(backupKey);
        try {
            const success = await onDeleteBackup(backupKey);
            if (success) {
                await onRefreshBackups();
            }
        } finally {
            setDeletingKey(null);
        }
    }, [onRefreshBackups, onDeleteBackup]);

    return (
        <div className="mb-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/40">
            <div className="flex items-center justify-between mb-3">
                <div className="text-sm font-bold text-slate-700 dark:text-slate-200">{t('settings.data.backupsTitle')}</div>
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={handleCreateBackup}
                        disabled={isCreatingBackup || !isAdmin}
                        className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-300 hover:text-emerald-900 dark:hover:text-emerald-200 disabled:opacity-60"
                    >
                        <CloudUpload size={12} className={isCreatingBackup ? 'animate-spin' : ''} />
                        {t('settings.data.createBackup')}
                    </button>
                    <button
                        type="button"
                        onClick={() => { void onRefreshBackups(); }}
                        disabled={isLoadingBackups || !canWrite}
                        className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-60"
                    >
                        <RefreshCw size={12} className={isLoadingBackups ? 'animate-spin' : ''} />
                        {t('common.refresh')}
                    </button>
                </div>
            </div>

            {!canWrite && (
                <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t('settings.data.noWritePermission')}
                </div>
            )}

            {createError && (
                <div className="mb-2 text-xs text-red-600 dark:text-red-400">{createError}</div>
            )}

            {isLoadingBackups && (
                <div className="text-xs text-slate-500 dark:text-slate-400">{t('common.loading')}</div>
            )}

            {!isLoadingBackups && backupError && (
                <div className="text-xs text-red-600 dark:text-red-400">{backupError}</div>
            )}

            {!isLoadingBackups && !backupError && backups.length === 0 && (
                <div className="text-xs text-slate-500 dark:text-slate-400">{t('settings.data.noBackups')}</div>
            )}

            {!isLoadingBackups && !backupError && backups.length > 0 && (
                <div className="space-y-2">
                    {backups.map((backup) => {
                        const deviceLabel = formatDeviceLabel(backup.deviceId, backup.browser, backup.os, language);
                        const showDeviceId = backup.deviceId && !backup.browser && !backup.os && deviceLabel !== backup.deviceId;
                        return (
                            <div
                                key={backup.key}
                                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 px-3 py-2"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                                        <Clock size={12} />
                                        <span>{formatBackupTime(backup, language)}</span>
                                        {backup.kind && <span>{t(`settings.data.backupKind.${backup.kind}`)}</span>}
                                        {typeof backup.version === 'number' && (
                                            <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700/60 text-[10px] text-slate-600 dark:text-slate-300">
                                                rev {backup.version}
                                            </span>
                                        )}
                                        {backup.apiVersion && (
                                            <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700/60 text-[10px] text-slate-600 dark:text-slate-300">
                                                {backup.apiVersion}
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleRestoreBackup(backup.key)}
                                            disabled={!!restoringKey || !!deletingKey || !isAdmin}
                                            className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200 disabled:opacity-60"
                                        >
                                            <CloudDownload size={12} className={restoringKey === backup.key ? 'animate-spin' : ''} />
                                            {t('settings.data.restore')}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteBackup(backup.key)}
                                            disabled={!!restoringKey || !!deletingKey || !isAdmin}
                                            className="flex items-center gap-1.5 text-xs text-red-700 dark:text-red-300 hover:text-red-900 dark:hover:text-red-200 disabled:opacity-60"
                                        >
                                            <Trash2 size={12} className={deletingKey === backup.key ? 'animate-spin' : ''} />
                                            {t('common.delete')}
                                        </button>
                                    </div>
                                </div>
                                <div className="mt-1 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                                    <Cpu size={12} />
                                    <span className="break-all">{deviceLabel}</span>
                                </div>
                                {showDeviceId && (
                                    <div className="mt-1 pl-5 text-[10px] text-slate-500 dark:text-slate-400 break-all">
                                        {backup.deviceId}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default BackupListCard;
