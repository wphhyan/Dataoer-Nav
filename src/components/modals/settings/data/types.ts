import { SyncMetadata, SyncStatus } from '../../../../types';
import { getLanguage, translate, type Language } from '../../../../i18n';

export interface BackupItem {
    key: string;
    name?: string;
    note?: string;
    kind?: 'recovery' | 'automatic';
    timestamp?: string;
    expiration?: number;
    deviceId?: string;
    updatedAt?: number;
    version?: number;
    browser?: string;
    os?: string;
    apiVersion?: string;
    schemaVersion?: number;
}

export interface RemoteAuthInfo {
    passwordRequired: boolean;
    canWrite: boolean;
    viewPasswordRequired?: boolean;
    canView?: boolean;
}

export type LocalSyncMeta = Partial<SyncMetadata>;

export interface RemoteSyncInfo {
    apiVersion?: string;
    schemaVersion?: number;
    meta?: LocalSyncMeta;
}

const localeForLanguage = (language: Language) => (language === 'en' ? 'en-US' : 'zh-CN');

export const formatBackupTime = (backup: BackupItem, language: Language = getLanguage()) => {
    if (backup.updatedAt) {
        return new Date(backup.updatedAt).toLocaleString(localeForLanguage(language), {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }
    if (backup.timestamp) {
        return backup.timestamp.replace('T', ' ');
    }
    return translate('settings.data.unknownTime', language);
};

export const formatDeviceLabel = (
    deviceId?: string,
    browser?: string,
    os?: string,
    language: Language = getLanguage()
) => {
    if (browser && os) {
        return `${browser} • ${os}`;
    }

    if (!deviceId) return translate('settings.data.unknownDevice', language);
    const parts = deviceId.split('_');
    if (parts.length >= 3 && parts[0] === 'device') {
        const timestamp = Number(parts[1]);
        if (!Number.isNaN(timestamp)) {
            return translate('settings.data.deviceAt', language, {
                time: new Date(timestamp).toLocaleString(localeForLanguage(language), {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                })
            });
        }
    }
    return deviceId;
};

export const formatSyncTime = (ts?: number | null, language: Language = getLanguage()) => {
    if (!ts) return translate('settings.data.notSynced', language);
    return new Date(ts).toLocaleString(localeForLanguage(language), {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
};

export const getStatusLabel = (status: SyncStatus, language: Language = getLanguage()) => {
    const text = translate(`settings.data.status.${status}`, language);
    if (status === 'synced') return { text, cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' };
    if (status === 'syncing') return { text, cls: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' };
    if (status === 'pending') return { text, cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' };
    if (status === 'conflict') return { text, cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' };
    if (status === 'error') return { text, cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' };
    return { text: translate('settings.data.status.idle', language), cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' };
};
