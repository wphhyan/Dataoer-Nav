import React from 'react';
import { Network, Plus, Trash2 } from 'lucide-react';
import { LinkRoute } from '../../../types';
import { DEFAULT_ROUTE_PRESETS, MAX_LINK_ROUTES } from '../../../utils/linkRoutes';
import { useI18n } from '../../../i18n';

interface LinkRoutesEditorProps {
  routes: LinkRoute[];
  showRoutesEditor: boolean;
  onAddRouteRow: (presetName?: string) => void;
  onUpdateRouteRow: (routeId: string, field: 'name' | 'url', value: string) => void;
  onRemoveRouteRow: (routeId: string) => void;
}

const LinkRoutesEditor: React.FC<LinkRoutesEditorProps> = ({
  routes,
  showRoutesEditor,
  onAddRouteRow,
  onUpdateRouteRow,
  onRemoveRouteRow
}) => {
  const { t } = useI18n();

  if (!showRoutesEditor && routes.length === 0) {
    return (
      <button
        type="button"
        onClick={() => onAddRouteRow('内网')}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-accent hover:bg-accent/5 border border-dashed border-slate-200 dark:border-slate-700 transition-colors"
      >
        <Network size={12} />
        <span>{t('linkModal.addRouteButton')}</span>
      </button>
    );
  }

  return (
    <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
          <Network size={13} className="text-accent" />
          <span>{t('linkModal.extraRoutesTitle', { count: routes.length, max: MAX_LINK_ROUTES })}</span>
        </div>
        <div className="flex items-center gap-1 flex-wrap justify-end">
          {DEFAULT_ROUTE_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={routes.length >= MAX_LINK_ROUTES}
              onClick={() => onAddRouteRow(preset)}
              className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/50 hover:text-accent disabled:opacity-40 transition-colors"
            >
              +{preset}
            </button>
          ))}
          <button
            type="button"
            disabled={routes.length >= MAX_LINK_ROUTES}
            onClick={() => onAddRouteRow('')}
            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10px] font-medium bg-accent/10 text-accent hover:bg-accent/20 disabled:opacity-40 transition-colors"
          >
            <Plus size={10} />
            {t('linkModal.customRoute')}
          </button>
        </div>
      </div>

      {routes.length === 0 ? (
        <div className="text-[11px] text-slate-400 dark:text-slate-500">
          {t('linkModal.emptyRoutesHint')}
        </div>
      ) : (
        <div className="space-y-1.5">
          {routes.map((route) => (
            <div key={route.id} className="flex items-center gap-1.5">
              <input
                type="text"
                value={route.name}
                maxLength={24}
                onChange={(e) => onUpdateRouteRow(route.id, 'name', e.target.value)}
                placeholder={t('linkModal.routeNamePlaceholder')}
                className="w-24 shrink-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
              />
              <input
                type="text"
                value={route.url}
                onChange={(e) => onUpdateRouteRow(route.id, 'url', e.target.value)}
                placeholder="http://192.168.1.10:8080"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs font-mono text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
              />
              <button
                type="button"
                onClick={() => onRemoveRouteRow(route.id)}
                title={t('linkModal.removeRouteTitle')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors shrink-0"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default LinkRoutesEditor;
