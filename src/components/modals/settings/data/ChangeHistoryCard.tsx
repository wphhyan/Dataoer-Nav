import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { useI18n } from '../../../../i18n';
import { CHANGE_LOG_STORAGE_KEY, CHANGE_LOG_UPDATED_EVENT, readChangeLog } from '../../../../utils/changeLog';

export default function ChangeHistoryCard() {
    const { t, language } = useI18n();
    const [entries, setEntries] = useState(() => readChangeLog());

    useEffect(() => {
        const refresh = () => setEntries(readChangeLog());
        const onStorage = (event: StorageEvent) => {
            if (event.key === CHANGE_LOG_STORAGE_KEY || event.key === null) refresh();
        };
        window.addEventListener(CHANGE_LOG_UPDATED_EVENT, refresh);
        window.addEventListener('storage', onStorage);
        return () => {
            window.removeEventListener(CHANGE_LOG_UPDATED_EVENT, refresh);
            window.removeEventListener('storage', onStorage);
        };
    }, []);

    return (
        <details className="mb-4 p-4 rounded-xl border border-slate-200 dark:border-slate-800">
            <summary className="cursor-pointer text-sm font-semibold">
                <History size={15} className="inline me-2" />
                {t('settings.data.history')}
            </summary>
            {entries.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">{t('settings.data.historyEmpty')}</p>
            ) : (
                <ul className="mt-2 max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {entries.map(entry => (
                        <li key={entry.id} className="py-2 flex justify-between gap-3 text-xs">
                            <span>{t(`settings.data.historyAction.${entry.action}`)}
                                {entry.count !== undefined && <span> · {entry.count}</span>}
                            </span>
                            <time dateTime={new Date(entry.timestamp).toISOString()} className="text-slate-500 whitespace-nowrap">
                                {new Date(entry.timestamp).toLocaleString(language === 'en' ? 'en-US' : 'zh-CN')}
                            </time>
                        </li>
                    ))}
                </ul>
            )}
        </details>
    );
}
