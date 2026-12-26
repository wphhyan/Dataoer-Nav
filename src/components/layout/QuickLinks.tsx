import React, { Suspense } from 'react';
import { ArrowUpRight, GripVertical, History, Pin, Trash2 } from 'lucide-react';
import { LinkItem } from '../../types';
import { useI18n } from '../../i18n';
import { useDialog } from '../ui/DialogProvider';
import { resolveLinkActiveUrl } from '../../utils/linkRoutes';
import { getSafeHref } from '../../utils/urlSafety';
import { LAST_VISITS_KEY, RECENT_LINKS_KEY } from '../../utils/constants';
import { safeGetJsonStorage, safeRemoveStorage, safeSetJsonStorage } from '../../utils/storage';
import LazyIcon from '../ui/LazyIcon';

const loadSortableQuickList = () => import('./SortableQuickList');
const SortableQuickList = React.lazy(loadSortableQuickList);

interface QuickLinksProps {
  links: LinkItem[];
  trackableIds?: Set<string> | null;
  pinned: LinkItem[];
  route?: string | null;
  showRecent: boolean;
  onShowRecent: (value: boolean) => void;
  isSorting: boolean;
  onStartSorting?: () => void;
  onReorder: (activeId: string, overId: string) => void;
  onMoveToEdge?: (linkId: string, edge: 'top' | 'bottom') => void;
  readOnly?: boolean;
  disabled?: boolean;
}

export default function QuickLinks({
  links,
  trackableIds = null,
  pinned,
  route,
  showRecent,
  onShowRecent,
  isSorting,
  onStartSorting,
  onReorder,
  onMoveToEdge,
  readOnly = false,
  disabled = false
}: QuickLinksProps) {
  const { t } = useI18n();
  const { confirm } = useDialog();
  const [recent, setRecent] = React.useState<string[]>(() => {
    const stored = safeGetJsonStorage<unknown>(RECENT_LINKS_KEY, []);
    const ids = Array.isArray(stored)
      ? stored.filter((id): id is string => typeof id === 'string')
      : [];
    return [...new Set(ids)].slice(0, 20);
  });
  const recentRef = React.useRef(recent);
  const saveRecent = React.useCallback((next: string[]) => {
    recentRef.current = next;
    safeSetJsonStorage(RECENT_LINKS_KEY, next);
    setRecent(next);
  }, []);
  const updateRecent = React.useCallback((id: string) => {
    saveRecent([id, ...recentRef.current.filter(key => key !== id)].slice(0, 20));
  }, [saveRecent]);

  // A rendered bookmark can be clicked before passive effects have run.
  React.useLayoutEffect(() => {
    const record = (event: MouseEvent) => {
      if (disabled || event.button > 1 || !(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>('a[data-visit-id]');
      if (!anchor || anchor.dataset.privateVisit === 'true') return;
      const id = anchor.dataset.visitId;
      if (!id) return;
      if (trackableIds && !trackableIds.has(id)) return;
      if (trackableIds?.has(id)) {
        const visits = safeGetJsonStorage<Record<string, number>>(LAST_VISITS_KEY, {});
        safeSetJsonStorage(LAST_VISITS_KEY, { ...visits, [id]: Date.now() });
      }
      updateRecent(id);
    };
    document.addEventListener('click', record);
    document.addEventListener('auxclick', record);
    return () => {
      document.removeEventListener('click', record);
      document.removeEventListener('auxclick', record);
    };
  }, [disabled, trackableIds, updateRecent]);

  const items = React.useMemo(() => {
    if (!showRecent) return pinned.length ? pinned : links.slice(0, 3);
    const visible = new Map(
      links
        .filter(link => !link.hidden && (!trackableIds || trackableIds.has(link.id)))
        .map(link => [link.id, link])
    );
    return recent.flatMap(id => visible.get(id) ?? []);
  }, [showRecent, recent, links, pinned, trackableIds]);

  const entries = React.useMemo(() => items.flatMap((link) => {
    const href = getSafeHref(resolveLinkActiveUrl(link, route ?? null).url);
    return href ? [{ link, href }] : [];
  }), [items, route]);

  React.useEffect(() => {
    if (disabled || !trackableIds) return;
    const visits = safeGetJsonStorage<Record<string, number>>(LAST_VISITS_KEY, {});
    const retained = Object.entries(visits ?? {}).filter(([id]) => trackableIds.has(id));
    if (retained.length !== Object.keys(visits ?? {}).length) safeSetJsonStorage(LAST_VISITS_KEY, Object.fromEntries(retained));
    const current = recentRef.current;
    const cleaned = current.filter(id => trackableIds.has(id));
    if (cleaned.length !== current.length) saveRecent(cleaned);
  }, [disabled, trackableIds, saveRecent]);

  const clearRecent = async () => {
    const shouldClear = await confirm({
      title: t('quickLinks.clearVisitsConfirmTitle'),
      message: t('quickLinks.clearVisitsConfirmMessage'),
      confirmText: t('quickLinks.clearVisitsConfirm'),
      cancelText: t('common.cancel'),
    });
    if (!shouldClear) return;
    safeRemoveStorage(LAST_VISITS_KEY);
    saveRecent([]);
  };

  const canEnterInlineSort = !showRecent && !isSorting && !readOnly && !disabled && pinned.length > 1 && Boolean(onStartSorting);

  return (
    <div className="quick-links">
      <div className="flex justify-between px-3 py-2 text-sm">
        <button aria-pressed={!showRecent} onClick={() => onShowRecent(false)}>
          <Pin size={15} />{t('quickLinks.pinned')}
        </button>
        <div className="flex items-center gap-2">
          {canEnterInlineSort && (
            <button
              type="button"
              onMouseEnter={() => { void loadSortableQuickList(); }}
              onFocus={() => { void loadSortableQuickList(); }}
              onClick={onStartSorting}
              aria-label={t('header.sortPinned')}
              title={t('header.sortPinned')}
              className="text-xs px-1.5 py-0.5 rounded-md hover:bg-black/5 dark:hover:bg-white/10"
            >
              <GripVertical size={13} />
              <span className="hidden sm:inline">{t('dashboard.sort')}</span>
            </button>
          )}
          {showRecent && items.length > 0 && (
            <button type="button" onClick={clearRecent} disabled={disabled} aria-label={t('quickLinks.clearVisits')} title={t('quickLinks.clearVisits')}>
              <Trash2 size={14} />
            </button>
          )}
          <button aria-pressed={showRecent} disabled={isSorting} onClick={() => onShowRecent(true)}>
            <History size={15} />{t('quickLinks.recent')}
          </button>
        </div>
      </div>
      <div className={`quick-rows${showRecent ? ' quick-rows-recent' : ''}`} aria-label={t('quickLinks.ariaLabel')}>
        {!entries.length && <p className="p-4 text-sm text-zinc-500">{t('quickLinks.emptyVisits')}</p>}
        {isSorting && !showRecent ? (
          <Suspense fallback={
            entries.map(({ link, href }) => (
              <div key={link.id} className="quick-row quick-row-sorting opacity-80">
                <div className="flex items-center gap-2.5 flex-1 min-w-0 px-3 py-2.5">
                  <LazyIcon src={link.icon} fallback={link.title.charAt(0)} />
                  <b className="truncate">{link.title}</b>
                  <span className="truncate text-xs text-slate-400">{link.description || href}</span>
                </div>
              </div>
            ))
          }>
            <SortableQuickList entries={entries} onReorder={onReorder} onMoveToEdge={onMoveToEdge} />
          </Suspense>
        ) : entries.map(({ link, href }) => {
          const canTrack = !disabled && !link.hidden && (!trackableIds || trackableIds.has(link.id));
          return (
            <div key={link.id} className="quick-row">
              <a data-visit-id={canTrack ? link.id : undefined} data-private-visit={canTrack ? undefined : 'true'} href={href} target="_blank" rel="noopener noreferrer">
                <LazyIcon src={link.icon} fallback={link.title.charAt(0)} />
                <b className="truncate">{link.title}</b>
                <span className="truncate">{link.description || href}</span>
                <ArrowUpRight size={16} className="ml-auto shrink-0 text-zinc-400" />
              </a>
            </div>
          );
        })}
      </div>
      {isSorting && !showRecent && (
        <p className="px-3 pt-1.5 pb-0.5 text-[11px] text-slate-400 dark:text-slate-500">
          {t('quickLinks.sortHint')}
        </p>
      )}
    </div>
  );
}
