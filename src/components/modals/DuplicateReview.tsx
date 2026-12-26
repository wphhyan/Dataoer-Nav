import React, { useState } from 'react';
import type { LinkItem } from '../../types';
import { useI18n } from '../../i18n';
import { mergeDuplicateLinkGroup } from '../../utils/linkMerge';

import { MAX_LINK_TAGS } from '../../utils/tags';
import { MAX_LINK_ROUTES } from '../../utils/linkRoutes';

interface Props {
  groups: LinkItem[][];
  categories: ReadonlyMap<string, string>;
  hidden: ReadonlySet<string>;
  onMerge: (group: LinkItem[]) => void;
  onClose: () => void;
}

export default function DuplicateReview({ groups, categories, hidden, onMerge, onClose }: Props) {
  const { t } = useI18n();
  const [index, setIndex] = useState(0);
  const [primaryId, setPrimaryId] = useState('');
  const position = Math.min(index, groups.length - 1);
  const group = groups[position];
  if (!group) return null;
  const primary = group.find(item => item.id === primaryId) ?? group[0];
  const others = group.filter(item => item !== primary);
  const result = mergeDuplicateLinkGroup(primary, others, hidden);
  const overflow = (result.tags?.length ?? 0) > MAX_LINK_TAGS || (result.routes?.length ?? 0) > MAX_LINK_ROUTES;
  const button = 'rounded-lg px-3 py-1.5 bg-slate-100 dark:bg-slate-800 disabled:opacity-40';
  return (
    <section className="p-4 space-y-3 text-xs text-slate-700 dark:text-slate-200">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <strong className="text-sm">{t('organizer.review', { current: position + 1, count: groups.length })}</strong>
        <button type="button" onClick={onClose} className={button}>{t('organizer.back')}</button>
      </div>
      <div className="break-all text-slate-500 dark:text-slate-400">{primary.url}</div>
      <fieldset className="space-y-2">
        <legend className="mb-1">{t('organizer.choosePrimary')}</legend>
        {group.map(link => (
          <label key={link.id} className={`flex gap-3 cursor-pointer items-start rounded-xl border p-3 ${primary === link ? 'border-accent bg-accent/5' : 'border-slate-200 dark:border-slate-700'}`}>
            <input type="radio" name="primary" checked={primary === link} onChange={() => setPrimaryId(link.id)} />
            <span className="min-w-0 break-words">
              <strong>{link.title}</strong> · {categories.get(link.categoryId)}
              {(hidden.has(link.categoryId) || link.hidden) && <span className="ml-2 text-amber-600">{t('organizer.hidden')}</span>}
              <span className="block mt-1 text-slate-500 dark:text-slate-400">{link.tags?.join(' · ')}</span>
              {link.description && <span className="block mt-1">{link.description}</span>}
              {link.note && <span className="block whitespace-pre-wrap mt-1">{t('organizer.note')} {link.note}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="space-y-1 rounded-xl p-3 bg-slate-50 dark:bg-slate-800 break-words">
        <strong>{t('organizer.result')} · {result.title} · {categories.get(result.categoryId)}</strong>
        <p>{result.tags?.join(' · ')}</p>
        {result.description && <p>{result.description}</p>}
        {result.note && <p className="whitespace-pre-wrap">{t('organizer.note')} {result.note}</p>}
        <p>{t('organizer.routeCount', { count: result.routes?.length ?? 0 })} {result.pinned && t('organizer.pin')} {result.hidden && t('organizer.hidden')}</p>
        {overflow && <p role="alert" className="text-amber-600">{t('organizer.mergeLimit', { tags: MAX_LINK_TAGS, routes: MAX_LINK_ROUTES })}</p>}
        <p className="text-slate-500 dark:text-slate-400">{t('organizer.mergeHint', { count: others.length })}</p>
      </div>
      <div className="flex gap-2 flex-wrap">
        <button type="button" className={button} disabled={position === 0} onClick={() => setIndex(position - 1)}>{t('organizer.prev')}</button>
        <button type="button" className={button} disabled={position === groups.length - 1} onClick={() => setIndex(position + 1)}>{t('organizer.next')}</button>
        <button type="button" disabled={overflow} className="ml-auto disabled:opacity-40 px-3 py-1.5 bg-accent text-white rounded-lg" onClick={() => onMerge([primary, ...others])}>{t('organizer.mergeGroup')}</button>
      </div>
    </section>
  );
}
