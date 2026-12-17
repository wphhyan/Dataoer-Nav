import React from 'react';
import { ArchiveRestore, X } from 'lucide-react';
import { RecycleBinEntry } from '../../../../utils/recycleBin';
import { useDialog } from '../../../ui/DialogProvider';

interface RecycleBinCardProps {
    entries: RecycleBinEntry[];
    readOnly?: boolean;
    onRestore: (entryId: string) => void;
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
    const { confirm, notify } = useDialog();

    const handleEmpty = async () => {
        if (readOnly || entries.length === 0) return;
        const confirmed = await confirm({
            title: '清空回收站',
            message: `确定彻底删除回收站中的 ${entries.length} 条链接吗？此操作无法撤销。`,
            confirmText: '清空',
            cancelText: '取消',
            variant: 'danger'
        });
        if (confirmed) {
            onEmpty();
            notify('回收站已清空', 'info');
        }
    };

    const handleDeleteEntry = async (entry: RecycleBinEntry) => {
        if (readOnly) return;
        const confirmed = await confirm({
            title: '彻底删除链接',
            message: `确定彻底删除「${entry.link.title || entry.link.url}」吗？此操作无法撤销。`,
            confirmText: '彻底删除',
            cancelText: '取消',
            variant: 'danger'
        });
        if (confirmed) {
            onDeleteEntry(entry.id);
            notify('链接已彻底删除', 'info');
        }
    };

    return (
        <div className="mb-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/40">
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                    <ArchiveRestore size={14} className="text-slate-500" />
                    回收站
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
                        清空回收站
                    </button>
                )}
            </div>

            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                删除的公开链接会在这里保留 30 天，可随时恢复；隐私分组链接不会进入此处。
            </p>

            {entries.length === 0 ? (
                <div className="mt-3 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 px-3 py-4 text-center text-xs text-slate-400 dark:text-slate-500">
                    回收站是空的
                </div>
            ) : (
                <div className="mt-3 space-y-2 max-h-52 overflow-y-auto pr-1 scrollbar-stable">
                    {entries.slice(0, 30).map(entry => (
                        <div
                            key={entry.id}
                            className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2"
                        >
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
                                        onClick={() => onRestore(entry.id)}
                                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-accent hover:bg-accent/10 transition-colors"
                                        title="恢复链接"
                                    >
                                        <ArchiveRestore size={12} />
                                        恢复
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { void handleDeleteEntry(entry); }}
                                        className="rounded-md p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                                        aria-label={`彻底删除${entry.link.title || entry.link.url}`}
                                        title="彻底删除"
                                    >
                                        <X size={13} />
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                    {entries.length > 30 && (
                        <div className="text-center text-[10px] text-slate-400">
                            仅显示最近 30 条，共 {entries.length} 条
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default RecycleBinCard;
