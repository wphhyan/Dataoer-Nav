import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import type { LinkItem } from '../../types';
import { planTags, type TagMode } from '../../utils/organizer';
import { useDialog } from '../ui/DialogProvider';

export default function OrganizerTags({ links, ids, apply }: {
  links: LinkItem[];
  ids: ReadonlySet<string>;
  apply: (links: LinkItem[]) => boolean;
}) {
  const { t } = useI18n();
  const { notify, confirm } = useDialog();
  const [mode, setMode] = useState<TagMode>('add');
  const [input, setInput] = useState('');
  const [target, setTarget] = useState('');
  const plan = useMemo(() => planTags(links, ids, mode, input, target), [links, ids, mode, input, target]);
  const summary = t('organizer.tagStats', { changed: plan.changed, unchanged: plan.unchanged, full: plan.full });
  const submit = async () => {
    if (!plan.changed) return;
    if (mode === 'replace' && !await confirm({ title: t('organizer.replace'), message: t('organizer.replaceHint', { count: plan.changed, tags: input }), variant: 'danger' })) return;
    if (apply(plan.next)) notify(summary, 'success');
  };
  const placeholder = mode === 'add' ? t('organizer.batchTagsPlaceholder') : mode === 'replace' ? t('organizer.newTags') : t('organizer.sourceTags');
  const styles = 'min-w-0 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5';
  return <div className="w-full flex flex-wrap items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
    <select className={styles} value={mode} aria-label={t('organizer.tagAction')}
      onChange={e => { setMode(e.target.value as TagMode); setInput(''); setTarget(''); }}>
      <option value="add">{t('organizer.addTags')}</option>
      <option value="remove">{t('organizer.remove')}</option>
      <option value="replace">{t('organizer.replace')}</option>
      <option value="rename">{t('organizer.rename')}</option>
    </select>
    <input className={styles + ' flex-1 basis-36'} value={input} placeholder={placeholder} aria-label={placeholder}
      onChange={e => setInput(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && mode === 'add') { e.preventDefault(); void submit(); } }} />
    {mode === 'rename' && <input className={styles + ' flex-1 basis-28'} value={target}
      placeholder={t('organizer.targetTag')} aria-label={t('organizer.targetTag')} onChange={e => setTarget(e.target.value)} />}
    <button type="button" onClick={submit} disabled={!plan.changed}
      className="px-3 py-1.5 rounded-lg bg-violet-500/15 text-violet-700 dark:text-violet-300 disabled:opacity-50">
      {mode === 'add' ? t('organizer.addTags') : t('organizer.apply')}
    </button>
    {plan.exceeded && <span role="alert" className="text-amber-600">{t('organizer.limits')}</span>}
    {plan.valid && <span role="status" className="text-slate-500 dark:text-slate-400">{summary}</span>}
  </div>;
}
