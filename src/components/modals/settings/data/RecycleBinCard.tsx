import React, { useState } from 'react';
import { matchesBookmark } from '../../../../utils/backupLinks';
import { ArchiveRestore, X } from 'lucide-react';
import { RecycleBinEntry } from '../../../../utils/recycleBin';
import { useDialog } from '../../../ui/DialogProvider';
import { useI18n } from '../../../../i18n';

interface RecycleBinCardProps {
    entries: RecycleBinEntry[];
    readOnly?: boolean;
    onRestore: (entryIds: string[]) => void;
    onDeleteEntry: (entryId: string) => void;
    onEmpty: () => void;
}

const RecycleBinCard: React.FC<RecycleBinCardProps> = ({
    entries,
    readOnly = false,
    onRestore,
    onDeleteEntry,
    onEmpty
}) => {
    const { t } = useI18n();
    const { confirm, notify } = useDialog();

    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState(new Set<string>());
    const visible = entries.filter(entry => matchesBookmark(entry.link, query));
    const chosen = visible.filter(entry => selected.has(entry.id)).map(entry => entry.id);
    const allSelected = visible.length > 0 && visible.length === chosen.length;

    const handleEmpty = async () => {
        if (readOnly || entries.length === 0) return;
        const confirmed = await confirm({
            title: t('settings.data.emptyRecycleConfirmTitle'),
            message: t('settings.data.emptyRecycleConfirmMessage', { count: entries.length }),
            confirmText: t('settings.data.emptyRecycleConfirmButton'),
            cancelText: t('common.cancel'),
            variant: 'danger'
        });
        if (confirmed) {
            onEmpty();
            notify(t('settings.data.recycleEmptied'), 'info');
        }
    };

    const handleDeleteEntry = async (entry: RecycleBinEntry) => {
        if (readOnly) return;
        const confirmed = await confirm({
            title: t('settings.data.deleteForeverTitle'),
            message: t('settings.data.deleteForeverMessage', { name: entry.link.title || entry.link.url }),
            confirmText: t('settings.data.deleteForeverButton'),
            cancelText: t('common.cancel'),
            variant: 'danger'
        });
        if (confirmed) {
            onDeleteEntry(entry.id);
            notify(t('settings.data.linkDeletedForever'), 'info');
        }
    };

    return (
        <div className="mb-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/40">
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                    <ArchiveRestore size={14} className="text-slate-500" />
                    {t('settings.data.recycleTitle')}
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        {entries.length}
                    </span>
                </div>
                {!readOnly && entries.length > 0 && (
                    <button
                        type="button"
                        onClick={() => { void handleEmpty(); }}
                        className="text-xs text-slate-500 hover:text-red-500 transition-colors"
                    >
                        {t('settings.data.emptyRecycle')}
                    </button>
                )}
            </div>

            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                {t('settings.data.recycleHint')}
            </p>

            {entries.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <input type="search" value={query} aria-label={t('settings.data.searchLinks')}
                    placeholder={t('settings.data.searchLinks')}
                    className="min-w-0 flex-1 basis-40 rounded-lg border border-slate-200 bg-transparent px-3 py-2 dark:border-slate-600"
                    onChange={e => { setQuery(e.target.value); setSelected(new Set()); }} />
                {!readOnly && visible.length > 0 && <>
                    <label className="inline-flex items-center gap-1">
                        <input type="checkbox" checked={allSelected}
                            onChange={() => setSelected(new Set(allSelected ? [] : visible.map(entry => entry.id)))} />
                        {t('settings.data.selectMatches', { count: visible.length })}
                    </label>
                    <button type="button" disabled={!chosen.length} className="rounded-lg bg-accent px-3 py-2 text-white disabled:opacity-40"
                        onClick={() => { onRestore(chosen); setSelected(new Set()); }}>
                        {t('settings.data.batchRestore', { count: chosen.length })}
                    </button>
                </>}
            </div>}
            {visible.length === 0 ? (
                <div className="mt-3 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-3 py-4 text-center text-xs text-slate-400 dark:text-slate-500">
                    {t(entries.length ? 'settings.data.noMatches' : 'settings.data.recycleEmpty')}
                </div>
            ) : (
                <div className="mt-3 space-y-2 max-h-52 overflow-y-auto pr-1 scrollbar-stable">
                    {visible.map(entry => (
                        <div
                            key={entry.id}
                            className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2"
                        >
                            {!readOnly && <input type="checkbox" checked={selected.has(entry.id)}
                                aria-label={t('settings.data.selectEntry', { name: entry.link.title || entry.link.url })}
                                onChange={event => {
                                    const next = new Set(selected);
                                    if (event.target.checked) next.add(entry.id);
                                    else next.delete(entry.id);
                                    setSelected(next);
                                }} />}
                            <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                                    {entry.link.title || entry.link.url}
                                </div>
                                <div className="truncate text-[10px] text-slate-400 dark:text-slate-500">
                                    {entry.link.url}
                                </div>
                            </div>
                            {!readOnly && (
                                <div className="flex shrink-0 items-center gap-1">
                                    <button
                                        type="button"
                                        onClick={() => onRestore([entry.id])}
                                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-accent hover:bg-accent/10 transition-colors"
                                        title={t('settings.data.restoreLink')}
                                    >
                                        <ArchiveRestore size={12} />
                                        {t('settings.data.restore')}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { void handleDeleteEntry(entry); }}
                                        className="rounded-md p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                                        aria-label={t('settings.data.deleteForeverAria', { name: entry.link.title || entry.link.url })}
                                        title={t('settings.data.deleteForeverButton')}
                                    >
                                        <X size={13} />
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
};

export default RecycleBinCard;
