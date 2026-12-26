import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import type { Category, LinkItem, SyncConflict } from '../../types';
import { fieldKey, selectableFields, type CollectionDiff, type SyncDiffSummary } from '../../utils/syncDiff';

type Props = {
    diff: SyncDiffSummary;
    conflict: SyncConflict;
    selected: ReadonlySet<string>;
    disabled: boolean;
    onChange: (keys: Set<string>) => void;
};

function rows<T extends LinkItem | Category>(group: CollectionDiff<T>) {
    return [
        ...group.changed.map(({ before, after, fields }) => ({ item: after, before, fields, status: 'localChanged' })),
        ...group.added.map(item => ({ item, before: undefined, fields: [], status: 'onlyLocal' })),
        ...group.removed.map(item => ({ item, before: undefined, fields: [], status: 'onlyRemote' })),
    ];
}

export default function ConflictDetails({ diff, conflict, selected, disabled, onChange }: Props) {
    const { t } = useI18n();
    const [limit, setLimit] = useState(10);
    const changes = useMemo(() => [...rows(diff.links), ...rows(diff.categories)], [diff]);
    const names = useMemo(() => [conflict.localData, conflict.remoteData].map(data =>
        new Map(data.categories.map(c => [c.id, c.name]))), [conflict]);

    const display = (value: unknown, field: string, side: number) => {
        if (value == null || value === '') return '—';
        if (typeof value === 'boolean') return t(value ? 'syncConflict.yes' : 'syncConflict.no');
        if (typeof value === 'string') {
            if (field === 'categoryId' || field === 'parentId') return names[side].get(value) || value;
            if (value.startsWith('data:')) return t('syncConflict.image');
            return value;
        }
        if (Array.isArray(value)) return value.map(v => typeof v === 'string' ? v : [v?.name, v?.url].join(' · ')).join('\n') || '—';
        return String(value);
    };

    return <details className="mt-3 text-xs text-slate-700 dark:text-slate-200">
        <summary className="cursor-pointer font-medium text-blue-700 dark:text-blue-300">
            {t('syncConflict.details', { count: changes.length })}
        </summary>
        <p className="my-2 leading-relaxed">{t('syncConflict.instructions')}</p>
        <div className="max-h-64 overflow-y-auto overscroll-contain space-y-2">
            {changes.slice(0, limit).map(({ item, before, fields, status }) => {
                const link = 'title' in item;
                const kind = link ? 'bookmark' : 'category';
                return <section key={JSON.stringify([kind, item.id])} className="rounded-lg border border-slate-200 bg-white p-2.5 dark:bg-slate-800 dark:border-slate-700">
                    <div className="text-slate-500 dark:text-slate-400">{t(`syncConflict.${kind}`)} · {t(`syncConflict.${status}`)}</div>
                    <strong className="block break-all mt-1">{link ? item.title : item.name}</strong>
                    {before && fields.map(field => {
                        const key = fieldKey(item.id, field);
                        const pick = link && selectableFields.some(f => f === field);
                        const label = t(`syncConflict.field.${field}`);
                        return <div key={field} className="mt-2 border-t border-slate-100 dark:border-slate-700 pt-2">
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-medium">{label}</span>
                                {pick && <label className="inline-flex items-center gap-1 py-1 cursor-pointer">
                                    <input type="checkbox" disabled={disabled} checked={selected.has(key)}
                                        aria-label={t('syncConflict.select', { title: item.title, field: label })}
                                        onChange={event => {
                                            const next = new Set(selected);
                                            if (event.target.checked) next.add(key);
                                            else next.delete(key);
                                            onChange(next);
                                        }} />
                                    {t('syncConflict.takeCloud')}
                                </label>}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1">
                                {[item, before].map((source, side) => <div key={side} className={`rounded-md p-2 min-w-0 ${Number(selected.has(key) && pick) === side ? 'bg-blue-50 dark:bg-blue-900/40' : 'bg-slate-50 dark:bg-slate-900/50'}`}>
                                    <div className="mb-1 text-slate-500 dark:text-slate-400">{t(side ? 'syncConflict.remoteVersion' : 'syncConflict.localVersion')}</div>
                                    <div className="break-all whitespace-pre-wrap max-h-24 overflow-auto">{display(Reflect.get(source, field), field, side)}</div>
                                </div>)}
                            </div>
                        </div>;
                    })}
                </section>;
            })}
            {changes.length > limit && <button type="button" className="w-full py-2 text-blue-600 dark:text-blue-300"
                onClick={() => setLimit(n => n + 10)}>{t('syncConflict.moreChanges', { count: changes.length - limit })}</button>}
        </div>
    </details>;
}
