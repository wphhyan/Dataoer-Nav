/**
 * SyncConflictModal - 数据同步冲突解决对话框
 *
 * 当检测到云端数据版本与本地不一致时弹出：
 * - 展示本地 / 云端版本信息与差异摘要（新增 / 删除 / 修改）
 * - 支持使用本地版本、使用云端版本、或合并两版（同 id 以本地为准）
 * - 解决前由 useCloudSync 自动把被覆盖的一侧存入云端备份
 */

import React, { useMemo } from 'react';
import { X, CloudOff, Smartphone, AlertTriangle, Clock, Link2, FolderOpen, Cpu, GitMerge } from 'lucide-react';
import { SyncConflict } from '../../types';
import { diffConflict } from '../../utils/syncDiff';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

interface SyncConflictModalProps {
    isOpen: boolean;
    conflict: SyncConflict | null;
    onResolve: (choice: 'local' | 'remote' | 'merge') => Promise<void>;
    onClose: () => void;
    closeOnBackdrop?: boolean;
}

const SyncConflictModal: React.FC<SyncConflictModalProps> = ({
    isOpen,
    conflict,
    onResolve: resolve,
    onClose: close,
    closeOnBackdrop = true
}) => {
    const { t, language } = useI18n();
    const [busy, setBusy] = React.useState(false);
    const onClose = () => { if (!busy) close(); };
    const onResolve = async (choice: 'local' | 'remote' | 'merge') => {
        if (busy) return;
        setBusy(true);
        try { await resolve(choice); } finally { setBusy(false); }
    };
    const dialogRef = useFocusTrap<HTMLDivElement>(isOpen && Boolean(conflict), onClose);
    const diff = useMemo(() => (conflict ? diffConflict(conflict) : null), [conflict]);

    if (!isOpen || !conflict) return null;

    const localTime = conflict.localData.meta.updatedAt;
    const remoteTime = conflict.remoteData.meta.updatedAt;
    const locale = language === 'en' ? 'en-US' : 'zh-CN';

    const formatTime = (timestamp?: number) => {
        if (!timestamp) return t('syncConflict.unknownTime');
        return new Date(timestamp).toLocaleString(locale, {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const formatDeviceLabel = (deviceId?: string) => {
        if (!deviceId) return t('syncConflict.unknownDevice');
        const parts = deviceId.split('_');
        if (parts.length >= 3 && parts[0] === 'device') {
            const timestamp = Number(parts[1]);
            if (!Number.isNaN(timestamp)) {
                return t('syncConflict.device', {
                    time: new Date(timestamp).toLocaleString(locale, {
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

    const localDeviceId = conflict.localData.meta.deviceId;
    const remoteDeviceId = conflict.remoteData.meta.deviceId;
    const localDeviceLabel = formatDeviceLabel(localDeviceId);
    const remoteDeviceLabel = formatDeviceLabel(remoteDeviceId);
    const isLocalNewer = (localTime || 0) > (remoteTime || 0);

    const linkChangeList = diff ? [
        ...diff.links.added.slice(0, 4).map(link => ({ id: `a-${link.id}`, tag: t('syncConflict.localAdded'), title: link.title })),
        ...diff.links.removed.slice(0, 4).map(link => ({ id: `r-${link.id}`, tag: t('syncConflict.localRemoved'), title: link.title })),
        ...diff.links.changed.slice(0, 4).map(item => ({ id: `c-${item.after.id}`, tag: t('syncConflict.localChanged'), title: item.after.title }))
    ].slice(0, 8) : [];

    const hasAnyDiff = Boolean(diff && diff.totalChanges > 0);

    return (
        <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={closeOnBackdrop ? onClose : undefined}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="ynav-conflict-title"
                tabIndex={-1}
                className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto scrollbar-stable border border-slate-200 dark:border-slate-700 animate-in zoom-in-95 duration-200 outline-none"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center gap-3 p-5 border-b border-slate-200 dark:border-slate-700 bg-amber-50 dark:bg-amber-900/20 sticky top-0 z-10">
                    <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-800/40 flex items-center justify-center">
                        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <h3 id="ynav-conflict-title" className="text-lg font-semibold text-slate-900 dark:text-white">
                            {t('syncConflict.title')}
                        </h3>
                        <p className="text-sm text-slate-600 dark:text-slate-400">
                            {busy ? t('syncConflict.backingUp') : t('syncConflict.subtitle')}
                        </p>
                    </div>
                    <button
                        type="button" disabled={busy}
                        onClick={onClose}
                        aria-label={t('syncConflict.close')}
                        className="p-2 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors"
                    >
                        <X className="w-5 h-5 text-slate-500" />
                    </button>
                </div>

                {/* 差异摘要 */}
                {diff && (
                    <div className="px-5 pt-4">
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 p-3">
                            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                                {t('syncConflict.localChanges')}
                            </div>
                            {hasAnyDiff ? (
                                <div className="flex flex-wrap gap-1.5 text-[11px]">
                                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                                        {t('syncConflict.added', { count: diff.links.added.length })}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">
                                        {t('syncConflict.removed', { count: diff.links.removed.length })}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                                        {t('syncConflict.changed', { count: diff.links.changed.length })}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                                        {t('syncConflict.categoryChanges', {
                                            count: diff.categories.added.length + diff.categories.removed.length + diff.categories.changed.length
                                        })}
                                    </span>
                                </div>
                            ) : (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {t('syncConflict.identical')}
                                </div>
                            )}
                            {linkChangeList.length > 0 && (
                                <ul className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                                    {linkChangeList.map(item => (
                                        <li key={item.id} className="flex items-center gap-2 min-w-0">
                                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px]">
                                                {item.tag}
                                            </span>
                                            <span className="truncate">{item.title}</span>
                                        </li>
                                    ))}
                                    {diff.totalChanges > linkChangeList.length && (
                                        <li className="text-slate-400 dark:text-slate-500">
                                            {t('syncConflict.moreChanges', { count: diff.totalChanges - linkChangeList.length })}
                                        </li>
                                    )}
                                </ul>
                            )}
                        </div>
                    </div>
                )}

                {/* Content: Two columns comparison */}
                <div className="p-5 grid grid-cols-2 gap-4">
                    {/* Local Version */}
                    <div
                        className={`relative p-4 rounded-xl border-2 transition-all cursor-pointer hover:shadow-lg group ${isLocalNewer
                                ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20'
                                : 'border-slate-200 dark:border-slate-600 hover:border-blue-400'
                            }`}
                        onClick={() => onResolve('local')}
                    >
                        {isLocalNewer && (
                            <span className="absolute -top-2.5 left-4 px-2 py-0.5 text-xs font-medium bg-blue-500 text-white rounded-full">
                                {t('syncConflict.newer')}
                            </span>
                        )}
                        <div className="flex items-center gap-2 mb-3">
                            <Smartphone className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                            <span className="font-medium text-slate-900 dark:text-white">{t('syncConflict.localVersion')}</span>
                        </div>

                        <div className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
                            <div className="flex items-center gap-2">
                                <Clock className="w-4 h-4" />
                                <span>{formatTime(localTime)}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <Cpu className="w-4 h-4" />
                                <span className="break-all text-xs">{localDeviceLabel}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <Link2 className="w-4 h-4" />
                                <span>{t('syncConflict.linkCount', { count: conflict.localData.links.length })}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <FolderOpen className="w-4 h-4" />
                                <span>{t('syncConflict.categoryCount', { count: conflict.localData.categories.length })}</span>
                            </div>
                        </div>

                        <button
                            type="button" disabled={busy}
                            className="mt-4 w-full py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors group-hover:ring-2 ring-blue-400 ring-offset-2 dark:ring-offset-slate-800"
                            onClick={(e) => {
                                e.stopPropagation();
                                onResolve('local');
                            }}
                        >
                            {t('syncConflict.useLocal')}
                        </button>
                    </div>

                    {/* Remote Version */}
                    <div
                        className={`relative p-4 rounded-xl border-2 transition-all cursor-pointer hover:shadow-lg group ${!isLocalNewer
                                ? 'border-purple-500 bg-purple-50 dark:bg-purple-900/20'
                                : 'border-slate-200 dark:border-slate-600 hover:border-purple-400'
                            }`}
                        onClick={() => onResolve('remote')}
                    >
                        {!isLocalNewer && (
                            <span className="absolute -top-2.5 left-4 px-2 py-0.5 text-xs font-medium bg-purple-500 text-white rounded-full">
                                {t('syncConflict.newer')}
                            </span>
                        )}
                        <div className="flex items-center gap-2 mb-3">
                            <CloudOff className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                            <span className="font-medium text-slate-900 dark:text-white">{t('syncConflict.remoteVersion')}</span>
                        </div>

                        <div className="space-y-2 text-sm text-slate-600 dark:text-slate-400">
                            <div className="flex items-center gap-2">
                                <Clock className="w-4 h-4" />
                                <span>{formatTime(remoteTime)}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <Cpu className="w-4 h-4" />
                                <span className="break-all text-xs">{remoteDeviceLabel}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <Link2 className="w-4 h-4" />
                                <span>{t('syncConflict.linkCount', { count: conflict.remoteData.links.length })}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                <FolderOpen className="w-4 h-4" />
                                <span>{t('syncConflict.categoryCount', { count: conflict.remoteData.categories.length })}</span>
                            </div>
                        </div>

                        <button
                            type="button" disabled={busy}
                            className="mt-4 w-full py-2 bg-purple-600 hover:bg-purple-700 text-white font-medium rounded-lg transition-colors group-hover:ring-2 ring-purple-400 ring-offset-2 dark:ring-offset-slate-800"
                            onClick={(e) => {
                                e.stopPropagation();
                                onResolve('remote');
                            }}
                        >
                            {t('syncConflict.useRemote')}
                        </button>
                    </div>
                </div>

                {/* Merge + Footer hint */}
                <div className="px-5 pb-5 space-y-3">
                    <button
                        type="button" disabled={busy}
                        onClick={() => onResolve('merge')}
                        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 hover:border-accent/50 hover:text-accent transition-colors"
                    >
                        <GitMerge className="w-4 h-4" />
                        {t('syncConflict.merge')}
                    </button>
                    <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-700/50 text-xs text-slate-500 dark:text-slate-400">
                        <strong>{t('syncConflict.tipLabel')}</strong>{t('syncConflict.tipBody')}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default SyncConflictModal;
