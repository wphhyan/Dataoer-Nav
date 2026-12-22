import React from 'react';
import { ArrowUpRight, ArrowUp, ArrowDown, History, Pin } from 'lucide-react';
import { LinkItem } from '../../types';
import { useI18n } from '../../i18n';
import { resolveLinkActiveUrl } from '../../utils/linkRoutes';
import { getSafeHref } from '../../utils/urlSafety';
import LazyIcon from '../ui/LazyIcon';

interface QuickLinksProps {
  links: LinkItem[];
  pinned: LinkItem[];
  route?: string | null;
  showRecent: boolean;
  onShowRecent: (value: boolean) => void;
  isSorting: boolean;
  onReorder: (activeId: string, overId: string) => void;
}

export default function QuickLinks({ links, pinned, route, showRecent, onShowRecent, isSorting, onReorder }: QuickLinksProps) {
  const { language } = useI18n();
  const [recent, setRecent] = React.useState<string[]>([]);
  const english = language === 'en';

  React.useEffect(() => {
    const record = (event: MouseEvent) => {
      if (event.button > 1 || !(event.target instanceof Element)) return;
      const id = event.target.closest<HTMLAnchorElement>('a[data-visit-id]')?.dataset.visitId;
      if (id) setRecent(ids => [id, ...ids.filter(key => key !== id)].slice(0, 20));
    };
    document.addEventListener('click', record);
    document.addEventListener('auxclick', record);
    return () => {
      document.removeEventListener('click', record);
      document.removeEventListener('auxclick', record);
    };
  }, []);

  const items = React.useMemo(() => {
    if (!showRecent) return pinned.length ? pinned : links.slice(0, 3);
    const visible = new Map(links.map(link => [link.id, link]));
    return recent.flatMap(id => visible.get(id) ?? []).slice(0, 3);
  }, [showRecent, recent, links, pinned]);

  return (
    <div className="quick-links">
      <div className="flex justify-between px-3 py-2 text-sm">
        <button aria-pressed={!showRecent} onClick={() => onShowRecent(false)}>
          <Pin size={15} />{english ? 'Quick links' : '常用链接'}
        </button>
        <button aria-pressed={showRecent} disabled={isSorting} onClick={() => onShowRecent(true)}>
          <History size={15} />{english ? 'Recent' : '最近访问'}
        </button>
      </div>
      <div className="quick-rows" aria-label={english ? "Quick access" : "快速访问"}>
        {!items.length && <p className="p-4 text-sm text-zinc-500">{english ? 'No recent links' : '暂无访问记录'}</p>}
        {items.map((link, index) => {
          const href = getSafeHref(resolveLinkActiveUrl(link, route ?? null).url);
          if (!href) return null;
          return (
            <div key={link.id} className="quick-row">
            <a data-visit-id={link.id} href={href} target="_blank" rel="noopener noreferrer">
              <LazyIcon src={link.icon} fallback={link.title.charAt(0)} />
              <b className="truncate">{link.title}</b>
              <span className="truncate">{link.description || href}</span>
              <ArrowUpRight size={16} className="ml-auto shrink-0 text-zinc-400" />
            </a>
            {isSorting && <div className="quick-sort-actions">
              <button type="button" disabled={index === 0} aria-label={`${english ? 'Move up' : '上移'} ${link.title}`} onClick={() => onReorder(link.id, items[index - 1].id)}><ArrowUp size={15} /></button>
              <button type="button" disabled={index === items.length - 1} aria-label={`${english ? 'Move down' : '下移'} ${link.title}`} onClick={() => onReorder(link.id, items[index + 1].id)}><ArrowDown size={15} /></button>
            </div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
