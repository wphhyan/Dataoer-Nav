import React from 'react';
import { Globe, Loader2, Plus, X } from 'lucide-react';
import { Category } from '../../../types';
import { flattenCategoryTree } from '../../../utils/categoryTree';
import { useI18n } from '../../../i18n';

export type BatchFetchedMeta = Record<string, { title: string; icon: string; status: 'idle' | 'fetching' | 'done' | 'error' }>;

interface BatchPastePanelProps {
  batchText: string;
  onBatchTextChange: (value: string) => void;
  batchUrls: string[];
  batchFetched: BatchFetchedMeta;
  batchTitles: Record<string, string>;
  onBatchTitleChange: (url: string, title: string) => void;
  isBatchFetching: boolean;
  onFetchMetadata: () => void | Promise<void>;
  onBatchAdd: () => void;
  categoryId: string;
  onCategoryChange: (value: string) => void;
  categories: Category[];
  tagsText: string;
  onTagsTextChange: (value: string) => void;
  showTags?: boolean;
}

const BatchPastePanel: React.FC<BatchPastePanelProps> = ({
  batchText,
  onBatchTextChange,
  batchUrls,
  batchFetched,
  batchTitles,
  onBatchTitleChange,
  isBatchFetching,
  onFetchMetadata,
  onBatchAdd,
  categoryId,
  onCategoryChange,
  categories,
  tagsText,
  onTagsTextChange,
  showTags = true
}) => {
  const { t } = useI18n();
  return (
  <>
    <div className="flex-1 overflow-y-auto scrollbar-stable p-6 space-y-4">
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300" htmlFor="ynav-batch-urls">
          {t('linkModal.batchPasteLabel')}
        </label>
        <textarea
          id="ynav-batch-urls"
          value={batchText}
          onChange={(event) => onBatchTextChange(event.target.value)}
          rows={5}
          placeholder={t('linkModal.batchPastePlaceholder')}
          className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all text-xs font-mono min-h-[120px] resize-y"
        />
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>{t('linkModal.batchDetected', { count: batchUrls.length })}</span>
          <button
            type="button"
            onClick={() => void onFetchMetadata()}
            disabled={batchUrls.length === 0 || isBatchFetching}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/50 hover:text-accent disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {isBatchFetching ? <Loader2 size={12} className="animate-spin" /> : <Globe size={12} />}
            {isBatchFetching ? t('linkModal.batchFetching') : t('linkModal.batchFetchMeta')}
          </button>
        </div>
      </div>

      <div className={`grid grid-cols-1 gap-3 ${showTags ? 'sm:grid-cols-2' : ''}`}>
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">{t('linkModal.batchCategory')}</label>
          <select
            value={categoryId}
            onChange={(event) => onCategoryChange(event.target.value)}
            className="w-full px-3 py-2 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-slate-300 dark:focus:ring-slate-600"
          >
            {flattenCategoryTree(categories).map(({ cat, depth }) => (
              <option key={cat.id} value={cat.id}>
                {depth > 0 ? `\u00A0\u00A0\u00A0└ ${cat.name}` : cat.name}
              </option>
            ))}
          </select>
        </div>
        {showTags && (
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">{t('linkModal.batchTags')}</label>
          <input
            type="text"
            value={tagsText}
            onChange={(event) => onTagsTextChange(event.target.value)}
            placeholder={t('linkModal.batchTagsPlaceholder')}
            className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-500 outline-none"
          />
        </div>
        )}
      </div>

      {batchUrls.length > 0 && (
        <ul className="rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
          {batchUrls.map(targetUrl => {
            const meta = batchFetched[targetUrl];
            let host = targetUrl;
            try { host = new URL(targetUrl).hostname.replace(/^www\./, ''); } catch { /* keep url */ }
            return (
              <li key={targetUrl} className="px-3 py-2 space-y-1">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={batchTitles[targetUrl] ?? ''}
                    onChange={(event) => onBatchTitleChange(targetUrl, event.target.value)}
                    placeholder={meta?.title || host}
                    aria-label={t('linkModal.batchTitleAria', { host })}
                    className="flex-1 min-w-0 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    onClick={() => onBatchTextChange(batchText.split(/\s+/).filter(token => token !== targetUrl).join('\n'))}
                    aria-label={t('linkModal.batchRemoveAria', { host })}
                    className="p-1 rounded text-slate-400 hover:text-red-500"
                  >
                    <X size={13} />
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                  <span className="truncate font-mono">{targetUrl}</span>
                  <span className="shrink-0">
                    {meta?.status === 'fetching' ? t('linkModal.batchFetching') : meta?.status === 'done' ? t('linkModal.batchMetaDone') : meta?.status === 'error' ? t('linkModal.batchMetaError') : ''}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
    <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800/50 shrink-0">
      <button
        type="button"
        onClick={onBatchAdd}
        disabled={batchUrls.length === 0 || isBatchFetching}
        className="w-full bg-slate-900 dark:bg-accent text-white font-bold py-3.5 px-4 rounded-xl hover:bg-slate-800 dark:hover:bg-accent/90 disabled:opacity-50 disabled:cursor-not-allowed transition-all text-sm flex items-center justify-center gap-2"
      >
        <Plus size={16} />
        {t('linkModal.batchSubmit', { count: batchUrls.length })}
      </button>
    </div>
  </>
  );
};

export default BatchPastePanel;
