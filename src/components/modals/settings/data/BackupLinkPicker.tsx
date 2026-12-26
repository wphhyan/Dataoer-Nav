import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../../../i18n';
import { SYNC_API_ENDPOINT } from '../../../../utils/constants';
import { buildAuthHeaders } from '../../../../utils/authHeaders';
import { fetchSyncJson } from '../../../../utils/syncTransport';
import { matchesBookmark, readBackupLink, type BackupLink } from '../../../../utils/backupLinks';
import { useDialog } from '../../../ui/DialogProvider';

export default function BackupLinkPicker({ backupKey, onRecover, disabled }: {
    backupKey: string;
    onRecover: (link: BackupLink) => boolean;
    disabled: boolean;
}) {
    const { t } = useI18n();
    const { notify } = useDialog();
    const [links, setLinks] = useState<BackupLink[]>();
    const [failed, setFailed] = useState(false);
    const [query, setQuery] = useState('');
    const [limit, setLimit] = useState(20);
    const [copied, setCopied] = useState(new Set<BackupLink>());
    useEffect(() => {
        let ignore = false;
        fetchSyncJson(`${SYNC_API_ENDPOINT}?action=backupLinks&backupKey=${encodeURIComponent(backupKey)}`,
            { headers: buildAuthHeaders(), cache: 'no-store' })
            .then(({ response, result }) => {
                if (ignore) return;
                if (!response.ok || !result?.success || !Array.isArray(result.items)) {
                    setFailed(true);
                    return;
                }
                setLinks(result.items.map(readBackupLink).filter(Boolean));
            }).catch(() => { if (!ignore) setFailed(true); });
        return () => { ignore = true; };
    }, [backupKey]);
    const filtered = useMemo(() => links?.filter(link => matchesBookmark(link, query)) ?? [], [links, query]);
    if (failed) return <p role="alert" className="mt-2 text-xs text-red-500">{t('cloudSync.previewFailed')}</p>;
    if (!links) return <p className="mt-2 text-xs">{t('common.loading')}</p>;
    return <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-700">
        <p className="text-slate-500 dark:text-slate-400">{t('settings.data.copyHint')}</p>
        <input type="search" aria-label={t('settings.data.searchLinks')} placeholder={t('settings.data.searchLinks')}
            className="w-full rounded-lg border border-slate-200 bg-transparent px-3 py-2 dark:border-slate-600"
            value={query} onChange={e => { setQuery(e.target.value); setLimit(20); }} />
        <div className="max-h-56 overflow-y-auto overscroll-contain">
            {!filtered.length && <p className="py-2">{t('settings.data.noMatches')}</p>}
            {filtered.slice(0, limit).map((link, index) => <div key={index} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{link.title}</div>
                    <div className="truncate text-slate-500" title={link.url}>{link.url}</div>
                </div>
                <button type="button" className="text-accent disabled:opacity-50" disabled={disabled || copied.has(link)}
                    onClick={() => {
                        if (!onRecover(link)) return;
                        setCopied(new Set(copied).add(link));
                        notify(t('settings.data.copyDone'), 'success');
                    }}>{t(copied.has(link) ? 'settings.data.copyDone' : 'settings.data.copyLink')}</button>
            </div>)}
            {filtered.length > limit && <button type="button" className="w-full py-2 text-accent"
                onClick={() => setLimit(limit + 20)}>{t('settings.data.moreLinks')}</button>}
        </div>
    </div>;
}
