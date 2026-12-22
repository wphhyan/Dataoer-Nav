import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { applyAppUpdate, startAppUpdateMonitor } from '../../utils/appUpdate';

const AppUpdateBanner: React.FC = () => {
  const { t } = useI18n();
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    return startAppUpdateMonitor(() => {
      setUpdateAvailable(true);
    });
  }, []);

  if (!updateAvailable) return null;

  const handleRefresh = () => {
    if (reloading) return;
    setReloading(true);
    void applyAppUpdate();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-40 flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-accent/30 shadow-lg text-sm text-slate-800 dark:text-slate-100"
    >
      <RefreshCw
        size={15}
        className={`text-accent shrink-0 ${reloading ? 'animate-spin' : ''}`}
      />
      <span className="font-medium whitespace-nowrap">
        {reloading ? t('appUpdate.refreshing') : t('appUpdate.available')}
      </span>
      <button
        type="button"
        onClick={handleRefresh}
        disabled={reloading}
        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-accent text-white hover:bg-accent/90 disabled:opacity-60 transition-colors whitespace-nowrap"
      >
        {t('appUpdate.refresh')}
      </button>
      <button
        type="button"
        onClick={() => setUpdateAvailable(false)}
        aria-label={t('appUpdate.dismiss')}
        title={t('appUpdate.dismiss')}
        className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
      >
        <X size={14} />
      </button>
    </div>
  );
};

export default AppUpdateBanner;
