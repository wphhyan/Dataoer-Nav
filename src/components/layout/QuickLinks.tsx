import React from 'react';
import { ArrowUpRight, ArrowUp, ArrowDown, History, Pin, Trash2 } from 'lucide-react';
import { LinkItem } from '../../types';
import { useI18n } from '../../i18n';
import { useDialog } from '../ui/DialogProvider';
import { resolveLinkActiveUrl } from '../../utils/linkRoutes';
import { getSafeHref } from '../../utils/urlSafety';
import { RECENT_LINKS_KEY } from '../../utils/constants';
import { safeGetJsonStorage, safeSetJsonStorage } from '../../utils/storage';
import LazyIcon from '../ui/LazyIcon';

interface QuickLinksProps {
  links: LinkItem[];
  trackableIds?: Set<string> | null;
  pinned: LinkItem[];
  route?: string | null;
  showRecent: boolean;
  onShowRecent: (value: boolean) => void;
  isSorting: boolean;
  onReorder: (activeId: string, overId: string) => void;
  disabled?: boolean;
}

export default function QuickLinks({ links, trackableIds = null, pinned, route, showRecent, onShowRecent, isSorting, onReorder, disabled = false }: QuickLinksProps) {
  const { t } = useI18n();
  const { confirm } = useDialog();
  const [recent, setRecent] = React.useState<string[]>(() => {
    const stored = safeGetJsonStorage<unknown>(RECENT_LINKS_KEY, []);
    const ids = Array.isArray(stored)
      ? stored.filter((id): id is string => typeof id === 'string')
      : [];
    return [...new Set(ids)].slice(0, 20);
  });
  const updateRecent = React.useCallback((id: string) => {
    setRecent(current => {
      const next = [id, ...current.filter(key => key !== id)].slice(0, 20);
      safeSetJsonStorage(RECENT_LINKS_KEY, next);
      return next;
    });
  }, []);

  React.useEffect(() => {
    const record = (event: MouseEvent) => {
      if (disabled || event.button > 1 || !(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>('a[data-visit-id]');
      if (!anchor || anchor.dataset.privateVisit === 'true') return;
      const id = anchor.dataset.visitId;
      if (!id) return;
      if (trackableIds && !trackableIds.has(id)) return;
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

  React.useEffect(() => {
    if (disabled || !trackableIds) return;
    setRecent(current => {
      const cleaned = current.filter(id => trackableIds.has(id));
      if (cleaned.length !== current.length) safeSetJsonStorage(RECENT_LINKS_KEY, cleaned);
      return cleaned;
    });
  }, [disabled, trackableIds]);

  const clearRecent = async () => {
    const shouldClear = await confirm({
      title: t('quickLinks.clearVisitsConfirmTitle'),
      message: t('quickLinks.clearVisitsConfirmMessage'),
      confirmText: t('quickLinks.clearVisitsConfirm'),
      cancelText: t('common.cancel'),
    });
    if (!shouldClear) return;
    setRecent([]);
    safeSetJsonStorage(RECENT_LINKS_KEY, []);
  };

  return (
    <div className="quick-links">
      <div className="flex justify-between px-3 py-2 text-sm">
        <button aria-pressed={!showRecent} onClick={() => onShowRecent(false)}>
          <Pin size={15} />{t('quickLinks.pinned')}
        </button>
        <div className="flex items-center gap-2">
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
        {!items.length && <p className="p-4 text-sm text-zinc-500">{t('quickLinks.emptyVisits')}</p>}
        {items.map((link, index) => {
          const href = getSafeHref(resolveLinkActiveUrl(link, route ?? null).url);
          if (!href) return null;
          const canTrack = !disabled && !link.hidden && (!trackableIds || trackableIds.has(link.id));
          return (
            <div key={link.id} className="quick-row">
            <a data-visit-id={canTrack ? link.id : undefined} data-private-visit={canTrack ? undefined : 'true'} href={href} target="_blank" rel="noopener noreferrer">
              <LazyIcon src={link.icon} fallback={link.title.charAt(0)} />
              <b className="truncate">{link.title}</b>
              <span className="truncate">{link.description || href}</span>
              <ArrowUpRight size={16} className="ml-auto shrink-0 text-zinc-400" />
            </a>
            {isSorting && <div className="quick-sort-actions">
              <button type="button" disabled={index === 0} aria-label={`${t('quickLinks.moveUp')} ${link.title}`} onClick={() => onReorder(link.id, items[index - 1].id)}><ArrowUp size={15} /></button>
              <button type="button" disabled={index === items.length - 1} aria-label={`${t('quickLinks.moveDown')} ${link.title}`} onClick={() => onReorder(link.id, items[index + 1].id)}><ArrowDown size={15} /></button>
            </div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
