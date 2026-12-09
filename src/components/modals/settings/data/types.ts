import { SyncMetadata, SyncStatus } from '../../../../types';

export interface BackupItem {
    key: string;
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

export const formatBackupTime = (backup: BackupItem) => {
    if (backup.updatedAt) {
        return new Date(backup.updatedAt).toLocaleString('zh-CN', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    }
    if (backup.timestamp) {
        return backup.timestamp.replace('T', ' ');
    }
    return '未知时间';
};

export const formatDeviceLabel = (deviceId?: string, browser?: string, os?: string) => {
    if (browser && os) {
        return `${browser} • ${os}`;
    }

    if (!deviceId) return '未知设备';
    const parts = deviceId.split('_');
    if (parts.length >= 3 && parts[0] === 'device') {
        const timestamp = Number(parts[1]);
        if (!Number.isNaN(timestamp)) {
            return `设备 ${new Date(timestamp).toLocaleString('zh-CN', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            })}`;
        }
    }
    return deviceId;
};

export const formatSyncTime = (ts?: number | null) => {
    if (!ts) return '未同步';
    return new Date(ts).toLocaleString('zh-CN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    });
};

export const getStatusLabel = (status: SyncStatus) => {
    if (status === 'synced') return { text: '已同步', cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300' };
    if (status === 'syncing') return { text: '同步中', cls: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' };
    if (status === 'pending') return { text: '待同步', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' };
    if (status === 'conflict') return { text: '冲突', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' };
    if (status === 'error') return { text: '错误', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' };
    return { text: '空闲', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' };
};
