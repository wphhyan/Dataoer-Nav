import React, { useEffect, useRef, useState } from 'react';
import { Activity, Server, X } from 'lucide-react';
import type { LinkItem } from '../../types';
import { useI18n } from '../../i18n';
import { getHealthStateLabel, HEALTH_RESULTS_TTL_DAYS, type HealthResultMap } from '../../utils/healthCheck';
import { getSafeHref } from '../../utils/urlSafety';
import { serviceRows, validDay, type ServiceDates } from '../../utils/services';

interface Props {
  rows: ReturnType<typeof serviceRows>;
  links: LinkItem[];
  dates: ServiceDates;
  health: HealthResultMap;
  ignored: Set<string>;
  busy: boolean;
  error: string | null;
  onCheck: (links: LinkItem[]) => void;
  onSave: (dates: ServiceDates) => boolean;
  onClose: () => void;
}

const button = 'rounded-lg border border-slate-200 px-3 py-2 hover:text-accent disabled:opacity-50 dark:border-slate-700';
export default function ServicesModal({ rows, links, dates, health, ignored, busy, error, onCheck, onSave, onClose }: Props) {
  const { t, language } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const existing = new Set(rows.map(r => r.link.id));
  const candidates = links.filter(l => !existing.has(l.id) && getSafeHref(l.url));
  const due = rows.filter(r => r.remaining <= 30);
  const shown = dueOnly ? due : rows;
  function save(id: string, date?: string) {
    if (date && !validDay(date)) return;
    const next = { ...dates, [id]: date ?? '' };
    if (date === undefined) delete next[id];
    setFailed(!onSave(next));
  }
  return <dialog ref={dialog} role="dialog" aria-modal="true" aria-label={t('services.title')}
    onCancel={onClose} onKeyDown={e => e.stopPropagation()}
    className="nav-dashboard-dialog m-auto w-[min(94vw,46rem)] rounded-2xl bg-white p-0 text-slate-800 shadow-xl backdrop:bg-black/40 dark:bg-slate-900 dark:text-slate-100">
    <div className="flex max-h-[88dvh] flex-col gap-3 overflow-auto p-4 text-sm">
      <header className="flex items-center gap-2">
        <Server size={18} className="text-accent"/><h2 className="flex-1 text-base font-semibold">{t('services.title')}</h2>
        <button className="p-2" aria-label={t('common.close')} onClick={onClose}><X size={18}/></button>
      </header>
      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('services.hint')}</p>
      <div className="flex gap-2">
        <select value={selected} onChange={e => setSelected(e.target.value)} aria-label={t('services.pick')}
          className="min-w-0 flex-1 rounded-lg border p-2">
          <option value="">{t('services.pick')}</option>
          {candidates.map(l => <option key={l.id} value={l.id}>{l.title} · {new URL(l.url).host}</option>)}
        </select>
        <button className={button} disabled={!candidates.some(l => l.id === selected)}
          onClick={() => { save(selected, ''); setSelected(''); setDueOnly(false); }}>{t('common.add')}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className={button} aria-pressed={!dueOnly} onClick={() => setDueOnly(false)}>{t('services.all', {count: rows.length})}</button>
        <button className={button + (due.length ? ' text-amber-600 dark:text-amber-400' : '')}
          aria-pressed={dueOnly} onClick={() => setDueOnly(true)}>{t('services.due', {count: due.length})}</button>
      </div>
      {(failed || error) && <p role="alert" className="text-rose-500">{failed ? t('smart.failed') : error}</p>}
      <div className="min-h-24 space-y-2 overflow-auto">
        {!shown.length && <p className="py-6 text-center text-slate-500">{t('services.empty')}</p>}
        {shown.map(({ link, date, remaining, local }) => {
          const cached = health[link.id];
          const result = cached && Date.now() - cached.checkedAt <= HEALTH_RESULTS_TTL_DAYS * 86400000 ? cached : null;
          const url = new URL(link.url);
          const restricted = local || !!(url.username || url.password || url.search || url.hash);
          const disabled = ignored.has(link.id) || restricted;
          const automatic = local || !!link.routes?.length;
          return <article key={link.id} className="rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <div className="flex flex-wrap items-center gap-2">
              <a href={link.url} target="_blank" rel="noopener noreferrer" data-visit-id={link.id}
                className="min-w-0 flex-1 truncate font-semibold hover:text-accent">{link.title}</a>
              {date && <span className={remaining <= 30 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500'}>
                {remaining === 0 ? t('services.today') : remaining < 0 ? t('services.overdue',{count:-remaining}) : t('services.left',{count:remaining})}
              </span>}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="max-w-full truncate">{url.host}</span>
              {link.routes?.map(route => getSafeHref(route.url) && <a key={route.id} href={route.url} target="_blank"
                data-visit-id={link.id} rel="noopener noreferrer" className="text-accent underline">{route.name}</a>)}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>{restricted ? t('services.manual') : ignored.has(link.id) ? t('services.ignored') :
                result ? [getHealthStateLabel(result.state, language), result.httpStatus, result.latencyMs != null ? result.latencyMs + ' ms' : '',
                  new Date(result.checkedAt).toLocaleString(language)].filter(Boolean).join(' · ') : t('services.unknown')}</span>
              {!disabled && <button className={button + ' flex items-center gap-1'} disabled={busy}
                onClick={() => onCheck([link])}><Activity size={14}/>{t('services.check')}</button>}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="flex flex-wrap items-center gap-2">{t('services.expiry')}
                <input type="date" className="rounded-md border bg-transparent p-1.5" value={date}
                  onChange={e => save(link.id, e.target.value)}/>
              </label>
              {!automatic && <button className={button} onClick={() => save(link.id)}>{t('services.remove')}</button>}
            </div>
          </article>;
        })}
      </div>
    </div>
  </dialog>;
}
