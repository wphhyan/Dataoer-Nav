import React, { useMemo, useState, useEffect } from 'react';
import { X, Download, Copy, CheckSquare, EyeOff, StickyNote, FileCode2, Globe } from 'lucide-react';
import { Category, LinkItem } from '../../types';
import { flattenCategoryTree, getChildCategories } from '../../utils/categoryTree';
import { buildSelectiveExportPayload, formatExportFilename } from '../../utils/exportData';
import { buildBookmarksHtml, formatBookmarkFilename } from '../../utils/bookmarkExport';
import { useDialog } from '../ui/DialogProvider';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

interface ExportModalProps {
    isOpen: boolean;
    onClose: () => void;
    links: LinkItem[];
    categories: Category[];
    canRevealHidden?: boolean;
    closeOnBackdrop?: boolean;
}

const ExportModal: React.FC<ExportModalProps> = ({
    isOpen,
    onClose,
    links,
    categories,
    canRevealHidden = false,
    closeOnBackdrop = true
}) => {
    const { notify } = useDialog();
    const { t } = useI18n();
    const [selectedCategoryIds, setSelectedCategoryIds] = useState<Set<string>>(new Set());
    const [includeNotes, setIncludeNotes] = useState(false);
    const [includeHidden, setIncludeHidden] = useState(false);
    const [format, setFormat] = useState<'json' | 'html'>('json');
    const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, onClose);

    const hiddenCategoryIds = useMemo(() => {
        const ids = new Set<string>();
        categories.forEach((cat) => {
            if (!cat.hidden) return;
            ids.add(cat.id);
            getChildCategories(categories, cat.id).forEach((child) => ids.add(child.id));
        });
        return ids;
    }, [categories]);

    const hasHiddenContent = useMemo(() => (
        hiddenCategoryIds.size > 0 || links.some((l) => Boolean(l.hidden))
    ), [hiddenCategoryIds, links]);

    const exportableCategories = useMemo(() => {
        if (canRevealHidden && includeHidden) return categories;
        return categories.filter((c) => !hiddenCategoryIds.has(c.id));
    }, [categories, canRevealHidden, includeHidden, hiddenCategoryIds]);

    const categoryTree = useMemo(
        () => flattenCategoryTree(exportableCategories),
        [exportableCategories]
    );

    const categoryLinkCounts = useMemo(() => {
        const counts = new Map<string, number>();
        links.forEach((link) => {
            if (!canRevealHidden || !includeHidden) {
                if (link.hidden || hiddenCategoryIds.has(link.categoryId)) return;
            }
            counts.set(link.categoryId, (counts.get(link.categoryId) || 0) + 1);
        });
        return counts;
    }, [links, canRevealHidden, includeHidden, hiddenCategoryIds]);

    useEffect(() => {
        if (isOpen) {
            setIncludeNotes(false);
            setIncludeHidden(false);
            setFormat('json');
            setSelectedCategoryIds(
                new Set(categories.filter((c) => !hiddenCategoryIds.has(c.id)).map((c) => c.id))
            );
        }
    }, [isOpen, categories, hiddenCategoryIds]);

    useEffect(() => {
        const allowed = new Set(exportableCategories.map((c) => c.id));
        setSelectedCategoryIds((prev) => {
            const next = new Set(Array.from(prev).filter((id) => allowed.has(id)));
            return next;
        });
    }, [exportableCategories]);

    const effectiveSelectedIds = useMemo(() => {
        const allowed = new Set(exportableCategories.map((c) => c.id));
        return Array.from(selectedCategoryIds).filter((id) => allowed.has(id));
    }, [exportableCategories, selectedCategoryIds]);

    const payload = useMemo(() => buildSelectiveExportPayload({
        links,
        categories,
        selectedCategoryIds: effectiveSelectedIds,
        includeHidden: canRevealHidden && includeHidden,
        includeNotes,
        appVersion: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : undefined
    }), [links, categories, effectiveSelectedIds, canRevealHidden, includeHidden, includeNotes]);

    const htmlCategories = useMemo(() => {
        const selected = new Set(effectiveSelectedIds);
        exportableCategories.forEach(cat => {
            if (cat.parentId && selected.has(cat.id)) selected.add(cat.parentId);
        });
        return exportableCategories.filter(cat => selected.has(cat.id));
    }, [exportableCategories, effectiveSelectedIds]);

    const htmlLinks = useMemo(() => (
        links.filter(link => effectiveSelectedIds.includes(link.categoryId))
    ), [links, effectiveSelectedIds]);

    if (!isOpen) return null;

    const allSelected = exportableCategories.length > 0
        && effectiveSelectedIds.length === exportableCategories.length;

    const handleToggleCategory = (catId: string) => {
        const children = getChildCategories(exportableCategories, catId);
        setSelectedCategoryIds((prev) => {
            const next = new Set(prev);
            const willSelect = !next.has(catId);
            if (willSelect) {
                next.add(catId);
                children.forEach((child) => next.add(child.id));
            } else {
                next.delete(catId);
                children.forEach((child) => next.delete(child.id));
            }
            return next;
        });
    };

    const handleToggleAll = () => {
        if (allSelected) {
            setSelectedCategoryIds(new Set());
        } else {
            setSelectedCategoryIds(new Set(exportableCategories.map((c) => c.id)));
        }
    };

    const handleCopyJson = async () => {
        if (effectiveSelectedIds.length === 0) return;
        try {
            await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
            notify(t('exportModal.copied', { count: payload.links.length }), 'success');
        } catch {
            notify(t('exportModal.copyFailed'), 'warning');
        }
    };

    const handleDownloadJson = () => {
        if (effectiveSelectedIds.length === 0) return;
        const json = JSON.stringify(payload, null, 2);
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = formatExportFilename();
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        notify(t('exportModal.exported', {
            categories: payload.categories.length,
            links: payload.links.length
        }), 'success');
    };

    const handleDownloadHtml = () => {
        if (effectiveSelectedIds.length === 0) return;
        const html = buildBookmarksHtml({
            links: htmlLinks,
            categories: htmlCategories,
            title: t('exportModal.bookmarkTitle'),
            includeHidden: canRevealHidden && includeHidden,
            includeNotes
        });
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = formatBookmarkFilename();
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        notify(t('exportModal.exportedHtml', { count: htmlLinks.length }), 'success');
    };

    const handleExportAll = () => {
        setSelectedCategoryIds(new Set(exportableCategories.map((c) => c.id)));
        if (canRevealHidden) setIncludeHidden(true);
        setIncludeNotes(true);
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={closeOnBackdrop ? onClose : undefined}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label={t('exportModal.dialogLabel')}
                tabIndex={-1}
                className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-200 dark:border-slate-700 flex flex-col max-h-[88vh] outline-none"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="modal-heading flex justify-between items-center px-5 py-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 shrink-0">
                    <h3 className="text-base font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <Download size={18} className="text-accent" />
                        {t('exportModal.title')}
                    </h3>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label={t('exportModal.close')}
                        className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors text-slate-500 dark:text-slate-400"
                    >
                        <X size={18} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto scrollbar-stable p-5 space-y-4">
                    <div className="flex items-center gap-2">
                        <div className="flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs">
                            <button
                                type="button"
                                onClick={() => setFormat('json')}
                                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${format === 'json' ? 'bg-white dark:bg-slate-700 text-accent shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}
                            >
                                {t('exportModal.formatJson')}
                            </button>
                            <button
                                type="button"
                                onClick={() => setFormat('html')}
                                className={`px-3 py-1.5 rounded-lg font-medium transition-colors inline-flex items-center gap-1 ${format === 'html' ? 'bg-white dark:bg-slate-700 text-accent shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}
                            >
                                <Globe size={12} /> {t('exportModal.formatHtml')}
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={handleExportAll}
                            className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/50 hover:text-accent transition-colors"
                            title={t('exportModal.exportAllTitle')}
                        >
                            {t('exportModal.exportAll')}
                        </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                            {t('exportModal.description')}
                        </div>
                        <button
                            type="button"
                            onClick={handleToggleAll}
                            className="shrink-0 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                        >
                            <CheckSquare size={13} />
                            <span>{allSelected ? t('exportModal.clear') : t('exportModal.selectAll')}</span>
                        </button>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                        {categoryTree.map(({ cat, depth }) => {
                            const count = categoryLinkCounts.get(cat.id) || 0;
                            const isChecked = selectedCategoryIds.has(cat.id);
                            return (
                                <label
                                    key={cat.id}
                                    className={`flex items-center justify-between py-2.5 pr-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                                        depth > 0 ? 'pl-8' : 'pl-3'
                                    }`}
                                >
                                    <span className="flex items-center gap-2.5 min-w-0">
                                        <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() => handleToggleCategory(cat.id)}
                                            className="rounded border-slate-300 text-accent focus:ring-accent/40"
                                        />
                                        {depth > 0 && <span className="text-slate-300 dark:text-slate-600 text-xs">└</span>}
                                        <span className="text-sm text-slate-700 dark:text-slate-200 truncate">
                                            {cat.name}
                                        </span>
                                        {cat.hidden && (
                                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-500">
                                                <EyeOff size={10} /> {t('exportModal.hidden')}
                                            </span>
                                        )}
                                    </span>
                                    <span className="text-xs font-mono text-slate-400 dark:text-slate-500 shrink-0">
                                        {count}
                                    </span>
                                </label>
                            );
                        })}
                    </div>

                    <div className="space-y-2 pt-1">
                        <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeNotes}
                                onChange={(e) => setIncludeNotes(e.target.checked)}
                                className="mt-0.5 rounded border-slate-300 text-accent focus:ring-accent/40"
                            />
                            <span>
                                <span className="font-medium inline-flex items-center gap-1">
                                    <StickyNote size={12} /> {t('exportModal.includeNotes')}
                                </span>
                                <span className="block text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                                    {t('exportModal.includeNotesHint')}
                                </span>
                            </span>
                        </label>

                        {canRevealHidden && hasHiddenContent && (
                            <label className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={includeHidden}
                                    onChange={(e) => setIncludeHidden(e.target.checked)}
                                    className="mt-0.5 rounded border-slate-300 text-accent focus:ring-accent/40"
                                />
                                <span>
                                    <span className="font-medium inline-flex items-center gap-1">
                                        <EyeOff size={12} /> {t('exportModal.includeHidden')}
                                    </span>
                                    <span className="block text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                                        {t('exportModal.includeHiddenHint')}
                                    </span>
                                </span>
                            </label>
                        )}
                    </div>
                </div>

                <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between gap-3 shrink-0">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                        {t('exportModal.selectedPrefix')} <span className="font-semibold text-slate-700 dark:text-slate-200">{payload.categories.length}</span> {t('exportModal.selectedMiddle')} <span className="font-semibold text-accent">{payload.links.length}</span> {t('exportModal.selectedSuffix')}
                    </div>
                    <div className="flex items-center gap-2">
                        {format === 'json' ? (
                            <>
                                <button
                                    type="button"
                                    onClick={handleCopyJson}
                                    disabled={effectiveSelectedIds.length === 0}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                >
                                    <Copy size={14} />
                                    {t('exportModal.copyJson')}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleDownloadJson}
                                    disabled={effectiveSelectedIds.length === 0}
                                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                                >
                                    <Download size={14} />
                                    {t('exportModal.downloadJson')}
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                onClick={handleDownloadHtml}
                                disabled={effectiveSelectedIds.length === 0}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                                <FileCode2 size={14} />
                                {t('exportModal.downloadHtml')}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ExportModal;
