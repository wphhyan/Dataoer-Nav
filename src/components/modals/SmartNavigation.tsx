import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, FolderPlus, FolderSearch, Pencil, Pin, PinOff, Sparkles, X } from 'lucide-react';
import type { AIConfig, Category, LinkItem } from '../../types';
import type { HealthResultMap } from '../../utils/healthCheck';
import { useI18n } from '../../i18n';
import { LAST_VISITS_KEY, VISIT_COUNTS_KEY } from '../../utils/constants';
import { safeGetJsonStorage, safeSetJsonStorage } from '../../utils/storage';
import { safeRule, smartResults, storedRules, validatedAIQuery, visitCount } from '../../utils/smartNavigation';
import { resolveLinkActiveUrl } from '../../utils/linkRoutes';
import { ensurePinyinLoaded, queryNeedsPinyin } from '../../utils/search';
import { getSafeHref } from '../../utils/urlSafety';
import { isAIConfigReady, suggestSearchRule } from '../../services/geminiService';

interface Props {
  workspace: string;
  route: string | null;
  links: LinkItem[];
  categories: Category[];
  health: HealthResultMap;
  ignored: Set<string>;
  pinyin: boolean;
  includeTags: boolean;
  readOnly: boolean;
  config: AIConfig;
  initialQuery: string;
  onClose(): void;
  onEdit(link: LinkItem): void;
  onPin(id: string): void;
  onOrganize(ids: string[]): void;
}

const chip = 'rounded-lg border border-slate-200 px-2 py-1 hover:text-accent dark:border-slate-700';
const icon = 'rounded-lg p-2 hover:bg-slate-100 hover:text-accent dark:hover:bg-slate-700';
const presets = ['added:7d', 'is:untagged', 'is:frequent', 'is:dead', 'is:inactive', 'is:duplicate', 'is:pinned'];

export default function SmartNavigation(props: Props) {
  const { t } = useI18n();
  const { workspace, links, categories, health, ignored, includeTags, config, readOnly, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState(props.initialQuery.slice(0, 160));
  const [pinyin, setPinyin] = useState(props.pinyin);
  useEffect(() => {
    if (!pinyin && queryNeedsPinyin(query)) void ensurePinyinLoaded().then(() => setPinyin(true));
  }, [pinyin, query]);
  const [scope, setScope] = useState('');
  const [index, setIndex] = useState(0);
  const [limit, setLimit] = useState(50);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const historyKey = 'ynav_search_history:' + workspace;
  const rulesKey = 'ynav_smart_rules:' + workspace;
  const [history, setHistory] = useState(() => storedRules(safeGetJsonStorage(historyKey, []), 10));
  const [rules, setRules] = useState(() => storedRules(safeGetJsonStorage(rulesKey, []), 30));
  const counts = useMemo(() => safeGetJsonStorage<Record<string, number>>(VISIT_COUNTS_KEY, {}) ?? {}, [revision]);
  const visits = useMemo(() => safeGetJsonStorage<Record<string, number>>(LAST_VISITS_KEY, {}) ?? {}, [revision]);
  const rows = useMemo(() => smartResults(scope ? links.filter(l => l.categoryId === scope) : links, query,
    { categories, health, ignored, visits, counts, pinyin, includeTags }),
    [links, scope, query, categories, health, ignored, visits, counts, pinyin, includeTags]);
  const active = Math.min(index, rows.length - 1);
  useEffect(() => {
    const current = dialog.current!;
    current.showModal();
    input.current?.focus();
    return () => current.close();
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  function choose(value: string) {
    setQuery(value);
    setIndex(0);
    setLimit(50);
    setMessage('');
    list.current?.scrollTo(0, 0);
  }
  function persist(key: string, next: string[]) {
    if (!safeSetJsonStorage(key, next)) return setMessage(t('smart.failed'));
    if (key === rulesKey) setRules(next);
    else setHistory(next);
  }
  function record() {
    if (safeRule(query)) persist(historyKey, storedRules([query.trim(), ...history], 10));
    window.setTimeout(() => refresh(v => v + 1), 0);
  }
  async function convert() {
    setBusy(true);
    try {
      const rule = validatedAIQuery(await suggestSearchRule(query, config));
      if (rule) choose(rule);
      else setMessage(t('smart.aiError'));
    } catch { setMessage(t('smart.aiError')); }
    finally { setBusy(false); }
  }
  function navigate(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (!rows.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      list.current?.querySelector<HTMLAnchorElement>('a[aria-current="true"]')?.click();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = Math.max(0, Math.min(rows.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)));
      setIndex(next);
      setLimit(n => Math.max(n, next + 1));
    }
  }
  const canAI = !readOnly && config.provider === 'openai' && isAIConfigReady(config) && !!config.model.trim();
  return <dialog role="dialog" aria-modal="true" ref={dialog} aria-label={t('smart.title')} onCancel={onClose} onKeyDown={e => e.stopPropagation()}
    className="nav-dashboard-dialog m-auto w-[min(94vw,46rem)] rounded-2xl bg-white p-0 text-slate-800 shadow-xl backdrop:bg-black/40 dark:bg-slate-900 dark:text-slate-100">
    <div className="flex max-h-[88dvh] flex-col gap-3 overflow-auto p-4 text-sm">
      <header className="flex items-center gap-2">
        <FolderSearch className="text-accent" size={20}/><h2 className="flex-1 font-semibold">{t('smart.title')}</h2>
        {!readOnly && <button className={chip} disabled={!rows.length || busy} onClick={() => { onClose(); props.onOrganize(rows.map(l => l.id)); }}>{t('aiBatch.title')}</button>}
        <button className={icon} aria-label={t('common.close')} onClick={onClose}><X size={18}/></button>
      </header>
      <div className="flex flex-wrap gap-1.5">
        {presets.filter(q => includeTags || q !== 'is:untagged').map(q => <button key={q} disabled={busy} aria-pressed={q === query}
          className={chip + (q === query ? ' bg-accent/10 text-accent' : '')}
          onClick={() => choose(q)}>{t(`smart.${q}`)}</button>)}
      </div>
      <div className="flex items-center gap-1">
        <select className="max-w-[28%] truncate bg-transparent" aria-label={t('smart.scope')} value={scope}
          onChange={e => { setScope(e.target.value); choose(query); }}>
          <option value="">{t('smart.scope')}</option>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input ref={input} type="search" aria-label={t('smart.search')} disabled={busy} value={query} maxLength={160}
          placeholder={includeTags ? '#AI @Tools domain:github.com' : '@Tools domain:github.com'} onChange={e => choose(e.target.value)} onKeyDown={navigate}
          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-transparent p-2 dark:border-slate-700"/>
        <button className={icon} title={t('smart.save')} aria-label={t('smart.save')}
          disabled={!safeRule(query) || !!scope || rules.length >= 30 || rules.includes(query.trim())}
          onClick={() => persist(rulesKey, [query.trim(), ...rules])}><FolderPlus size={18}/></button>
        {canAI && <button className={icon} title={t('smart.ai')} aria-label={t('smart.ai')} disabled={busy || !safeRule(query)}
          onClick={convert}><Sparkles className={busy ? 'animate-pulse' : ''} size={18}/></button>}
      </div>
      <div className="text-xs text-slate-500 dark:text-slate-400">{scope ? t('smart.scopeHint') : includeTags ? t('smart.hint') : t('smart.basicHint')} {canAI && t('smart.ai')}</div>
      {rules.length > 0 && <div className="flex max-h-24 shrink-0 flex-wrap gap-2 overflow-auto">
        {rules.map(q => <span key={q} className={chip + ' flex max-w-full items-center gap-2'}>
          <button className="truncate" disabled={busy} onClick={() => { setScope(''); choose(q); }}>{q}</button>
          <button aria-label={t('common.delete') + ' ' + q} onClick={() => persist(rulesKey, rules.filter(v => v !== q))}><X size={14}/></button>
        </span>)}
      </div>}
      {!query && history.length > 0 && <div className="flex items-center gap-2 text-xs">
        <span className="shrink-0">{t('smart.history')}</span>
        <div className="flex flex-1 gap-2 overflow-x-auto">{history.map(q => <button className="shrink-0" key={q} onClick={() => choose(q)}>{q}</button>)}</div>
        <button className="shrink-0 text-accent" onClick={() => persist(historyKey, [])}>{t('common.clear')}</button>
      </div>}
      <div role="status" className="text-xs text-accent">{message || (rows.length ? t('smart.results', { count: rows.length }) : t('dashboard.noResults'))}</div>
      <div ref={list} className="min-h-32 overflow-y-auto">
        {rows.slice(0, limit).map((l, i) => {
          const href = getSafeHref(resolveLinkActiveUrl(l, props.route).url);
          const count = visitCount(counts, l.id);
          return <div key={l.id} className={'flex items-center rounded-lg px-2 ' + (active === i ? 'bg-accent/10' : '')}>
            <a href={href} target="_blank" rel="noopener noreferrer" data-visit-id={l.id} aria-current={active === i}
              onClick={record} onAuxClick={e => { if (e.button === 1) record(); }} className="min-w-0 flex-1 py-2">
              <div className="truncate font-medium">{l.title}</div>
              <div className="truncate text-xs text-slate-500 dark:text-slate-400">{href && new URL(href).hostname}</div>
            </a>
            {count > 0 && <span className="text-xs text-slate-500">×{count}</span>}
            <button className={icon} aria-label={t('common.copy')} onClick={async () => {
              try { await navigator.clipboard.writeText(href || l.url); setMessage(t('common.copied')); }
              catch { setMessage(t('common.copyFailed')); }
            }}><Copy size={15}/></button>
            {!readOnly && <>
              <button className={icon} aria-label={l.pinned ? t('organizer.unpin') : t('organizer.pin')}
                onClick={() => props.onPin(l.id)}>{l.pinned ? <PinOff size={15}/> : <Pin size={15}/>}</button>
              <button className={icon} aria-label={t('common.edit')} onClick={() => { onClose(); props.onEdit(l); }}><Pencil size={15}/></button>
            </>}
          </div>;
        })}
        {rows.length > limit && <button className={chip} onClick={() => setLimit(limit + 50)}>{t('smart.more')}</button>}
      </div>
    </div>
  </dialog>;
}
