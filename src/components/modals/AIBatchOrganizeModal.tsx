import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, X, Loader2, PauseCircle, Check, AlertCircle } from 'lucide-react';
import { AIConfig, Category, LinkItem } from '../../types';
import { isAIConfigReady, organizeLinkWithAI } from '../../services/geminiService';
import { LinkOrganizeSuggestion } from '../../utils/aiOrganize';
import { normalizeTags } from '../../utils/tags';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

interface AIBatchOrganizeModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AIConfig;
  links: LinkItem[];
  categories: Category[];
  onApply: (accepted: Record<string, LinkOrganizeSuggestion>) => void;
  closeOnBackdrop?: boolean;
  showTags?: boolean;
}

interface SuggestionRow {
  linkId: string;
  selected: boolean;
  description: string;
  tagsText: string;
  categoryId: string;
}

const MAX_BATCH_LINKS = 30;

const AIBatchOrganizeModal: React.FC<AIBatchOrganizeModalProps> = ({
  isOpen,
  onClose,
  config,
  links,
  categories,
  onApply,
  closeOnBackdrop = false,
  showTags = true
}) => {
  const { t } = useI18n();
  const [scope, setScope] = useState<'missing' | 'all'>('missing');
  const [rows, setRows] = useState<SuggestionRow[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [error, setError] = useState('');
  const stopRef = useRef(false);
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, onClose);
  const ready = isAIConfigReady(config) && (config.provider === 'gemini' || Boolean(config.model.trim()));
  const categoryNameMap = useMemo(() => new Map(categories.map(cat => [cat.id, cat.name])), [categories]);

  const candidates = useMemo(() => {
    const base = scope === 'missing'
      ? links.filter(link => !link.description?.trim() || (showTags && !(link.tags && link.tags.length > 0)))
      : links;
    return base.slice(0, MAX_BATCH_LINKS);
  }, [links, scope, showTags]);

  useEffect(() => {
    if (!isOpen) {
      setRows([]);
      setRunning(false);
      setError('');
      stopRef.current = false;
    }
  }, [isOpen]);

  // Stop the queue on close or changes to the eligible workspace data.
  useEffect(() => () => { stopRef.current = true; }, [links, categories]);

  const handleStart = async () => {
    if (!ready) return;
    setRunning(true);
    setError('');
    stopRef.current = false;
    setRows([]);
    setProgress({ current: 0, total: candidates.length });
    const nextRows: SuggestionRow[] = [];
    const categoryOptions = categories.map(cat => ({ id: cat.id, name: cat.name }));

    for (let index = 0; index < candidates.length; index += 1) {
      if (stopRef.current) break;
      const link = candidates[index];
      const suggestion = await organizeLinkWithAI(link, categoryOptions, config);
      if (stopRef.current) break;
      if (suggestion) {
        nextRows.push({
          linkId: link.id,
          selected: true,
          description: suggestion.description || link.description || '',
          tagsText: showTags ? (suggestion.tags || link.tags || []).join(', ') : '',
          categoryId: suggestion.categoryId || link.categoryId
        });
        setRows([...nextRows]);
      }
      setProgress({ current: index + 1, total: candidates.length });
    }

    if (nextRows.length === 0 && !stopRef.current) {
      setError(t('aiBatch.noSuggestions'));
    }
    setRunning(false);
  };

  const handleApply = () => {
    const accepted: Record<string, LinkOrganizeSuggestion> = {};
    rows.forEach(row => {
      if (!row.selected) return;
      const tags = showTags ? normalizeTags(row.tagsText) : [];
      accepted[row.linkId] = {
        ...(row.description.trim() ? { description: row.description.trim() } : {}),
        ...(tags.length > 0 ? { tags } : {}),
        ...(categories.some(cat => cat.id === row.categoryId) ? { categoryId: row.categoryId } : {})
      };
    });
    if (Object.keys(accepted).length === 0) return;
    onApply(accepted);
    onClose();
  };

  if (!isOpen) return null;

  const selectedCount = rows.filter(row => row.selected).length;
  const linkMap = new Map<string, LinkItem>(links.map(link => [link.id, link]));

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('aiBatch.dialogLabel')}
        tabIndex={-1}
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden border border-slate-100 dark:border-slate-800 outline-none"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-heading flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div>
            <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
              <Sparkles size={18} className="text-accent" />
              {t('aiBatch.title')}
            </h3>
            <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
              {showTags ? t('aiBatch.subtitle') : t('aiBatch.subtitleNoTags')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('aiBatch.close')}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
          >
            <X size={20} strokeWidth={2} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {!ready && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 text-xs text-amber-700 dark:text-amber-300">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{t('aiBatch.notReady')}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={scope}
              onChange={(event) => setScope(event.target.value as 'missing' | 'all')}
              disabled={running}
              aria-label={t('aiBatch.scopeAria')}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-accent disabled:opacity-50"
            >
              <option value="missing">{showTags ? t('aiBatch.scopeMissing') : t('aiBatch.scopeMissingNoTags')}</option>
              <option value="all">{t('aiBatch.scopeAll')}</option>
            </select>
            <span className="text-[11px] text-slate-400 dark:text-slate-500">
              {t('aiBatch.limit', { max: MAX_BATCH_LINKS, count: candidates.length })}
            </span>
            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={!ready || running || candidates.length === 0}
              className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90 disabled:opacity-50 transition-colors"
            >
              {running ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
              {running
                ? t('aiBatch.analyzing', { current: progress.current, total: progress.total })
                : t('aiBatch.start')}
            </button>
          </div>

          {running && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 px-3 py-2">
              <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-300"
                  style={{ width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 0}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  stopRef.current = true;
                }}
                className="inline-flex items-center gap-1 text-xs text-red-500 hover:text-red-600"
              >
                <PauseCircle size={13} /> {t('aiBatch.stop')}
              </button>
            </div>
          )}

          {error && (
            <div role="alert" className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800/40 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {rows.length > 0 && (
            <ul className="space-y-2.5">
              {rows.map(row => {
                const link = linkMap.get(row.linkId);
                if (!link) return null;
                return (
                  <li key={row.linkId} className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setRows(prev => prev.map(item => item.linkId === row.linkId ? { ...item, selected: !item.selected } : item))}
                        aria-pressed={row.selected}
                        aria-label={t('aiBatch.selectLink', { title: link.title })}
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          row.selected ? 'bg-accent border-accent text-white' : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {row.selected && <Check size={12} />}
                      </button>
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{link.title}</span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono truncate ml-auto">{link.url}</span>
                    </div>
                    <div className={`grid grid-cols-1 gap-2 ${showTags ? 'sm:grid-cols-2' : ''}`}>
                      <input
                        type="text"
                        value={row.description}
                        onChange={(event) => setRows(prev => prev.map(item => item.linkId === row.linkId ? { ...item, description: event.target.value } : item))}
                        placeholder={t('aiBatch.descriptionPlaceholder')}
                        aria-label={t('aiBatch.descriptionAria', { title: link.title })}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-accent"
                      />
                      {showTags && (
                      <input
                        type="text"
                        value={row.tagsText}
                        onChange={(event) => setRows(prev => prev.map(item => item.linkId === row.linkId ? { ...item, tagsText: event.target.value } : item))}
                        placeholder={t('aiBatch.tagsPlaceholder')}
                        aria-label={t('aiBatch.tagsAria', { title: link.title })}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-accent"
                      />
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{t('aiBatch.categoryLabel')}</span>
                      <select
                        value={row.categoryId}
                        onChange={(event) => setRows(prev => prev.map(item => item.linkId === row.linkId ? { ...item, categoryId: event.target.value } : item))}
                        aria-label={t('aiBatch.categoryAria', { title: link.title })}
                        className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 outline-none focus:border-accent"
                      >
                        {categories.map(cat => (
                          <option key={cat.id} value={cat.id}>{cat.name}</option>
                        ))}
                      </select>
                      <span className="ml-auto text-slate-400 dark:text-slate-500">
                        {t('aiBatch.originalCategory', { name: categoryNameMap.get(link.categoryId) || link.categoryId })}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {!running && rows.length === 0 && !error && ready && (
            <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-400 dark:text-slate-500">
              {t('aiBatch.emptyHint')}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-400 dark:text-slate-500">
            {t('aiBatch.selectedCount', { selected: selectedCount, total: rows.length })}
          </span>
          <button
            type="button"
            onClick={handleApply}
            disabled={selectedCount === 0 || running}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90 disabled:opacity-40 transition-colors"
          >
            {t('aiBatch.apply')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default AIBatchOrganizeModal;
