import React, { lazy, Suspense } from 'react';
import { Loader2, Shapes, Star, Upload, Wand2 } from 'lucide-react';
import { CustomIconItem, CustomIconLibrarySource } from '../../../types';
import { SiteIconCandidate } from '../../../services/siteMetaService';
import { DarkIconTreatment, detectImageDarkTreatment } from '../../../utils/darkIconDetect';
import { getIconToneStyle } from '../../../utils/iconTone';
import { useI18n } from '../../../i18n';

const IconLibraryBrowser = lazy(() => import('../../ui/IconLibraryBrowser'));

interface LinkIconSectionProps {
  icon: string;
  resolvedPreviewIcon: string;
  previewTreatment: DarkIconTreatment;
  enablePreviewCors: boolean;
  iconTone: string;
  url: string;
  title: string;
  isFetchingIcon: boolean;
  autoFetchIcon: boolean;
  showIconLibraryPanel: boolean;
  favoriteCandidateUrl: string;
  isCurrentIconFavorited: boolean;
  visibleCandidates: SiteIconCandidate[];
  suggestedIconQuery: string;
  customIcons: CustomIconItem[];
  customIconLibraries: CustomIconLibrarySource[];
  disabledBuiltinIconLibraries: string[];
  readOnly: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onIconChange: (value: string) => void;
  onPreviewTreatmentChange: (treatment: DarkIconTreatment) => void;
  onFetchIcon: () => void;
  onUploadClick: () => void;
  onToggleIconLibrary: () => void;
  onAutoFetchChange: (checked: boolean) => void;
  onToggleFavorite: () => void;
  onSelectCandidate: (candidateUrl: string) => void;
  onCandidateError: (candidateUrl: string) => void;
  onSelectLibraryIcon: (iconUrl: string) => void;
  onUpdateCustomIcons?: (next: CustomIconItem[]) => void;
  onUpdateCustomIconLibraries?: (next: CustomIconLibrarySource[]) => void;
  onFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

const LinkIconSection: React.FC<LinkIconSectionProps> = ({
  icon,
  resolvedPreviewIcon,
  previewTreatment,
  enablePreviewCors,
  iconTone,
  url,
  title,
  isFetchingIcon,
  autoFetchIcon,
  showIconLibraryPanel,
  favoriteCandidateUrl,
  isCurrentIconFavorited,
  visibleCandidates,
  suggestedIconQuery,
  customIcons,
  customIconLibraries,
  disabledBuiltinIconLibraries,
  readOnly,
  fileInputRef,
  onIconChange,
  onPreviewTreatmentChange,
  onFetchIcon,
  onUploadClick,
  onToggleIconLibrary,
  onAutoFetchChange,
  onToggleFavorite,
  onSelectCandidate,
  onCandidateError,
  onSelectLibraryIcon,
  onUpdateCustomIcons,
  onUpdateCustomIconLibraries,
  onFileUpload
}) => {
  const { t } = useI18n();

  return (
    <div className="space-y-2.5">
      <label htmlFor="ynav-editor-icon" className="editor-label">{t('linkModal.iconLabel')}</label>
      <div className="flex gap-3 items-start">
        <div
          className={`w-12 h-12 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 shadow-sm p-2 ${
            previewTreatment === 'light-plate' ? 'dark:bg-white/90' : ''
          }`}
          style={getIconToneStyle(iconTone)}
        >
          {resolvedPreviewIcon ? (
            <img
              key={resolvedPreviewIcon}
              src={resolvedPreviewIcon}
              alt="Icon"
              crossOrigin={enablePreviewCors ? 'anonymous' : undefined}
              className={`w-full h-full object-contain ${
                previewTreatment === 'invert' ? 'dark:invert dark:brightness-110' : ''
              }`}
              onLoad={(e) => {
                onPreviewTreatmentChange(detectImageDarkTreatment(e.currentTarget, resolvedPreviewIcon));
              }}
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          ) : (
            <div className="text-slate-300 dark:text-slate-600">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-2 min-w-0">
          <div className="flex gap-2">
            <input
              type="text"
              id="ynav-editor-icon"
              value={icon}
              onChange={(e) => onIconChange(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-600 dark:text-slate-300 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
              placeholder={t('linkModal.iconPlaceholder')}
            />
            <div className="flex gap-1 shrink-0">
              <button
                type="button"
                onClick={onFetchIcon}
                disabled={!url || isFetchingIcon}
                className="p-2 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                title={t('linkModal.autoFetchIcon')}
              >
                {isFetchingIcon ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
              </button>
              <button
                type="button"
                onClick={onUploadClick}
                className="p-2 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                title={t('linkModal.uploadIcon')}
              >
                <Upload size={16} />
              </button>
              <button
                type="button"
                onClick={onToggleIconLibrary}
                className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                  showIconLibraryPanel
                    ? 'bg-accent text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
                title={t('linkModal.iconLibraryTitle')}
              >
                <Shapes size={14} />
                <span>{t('linkModal.iconLibrary')}</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <input
                type="checkbox"
                id="autoFetchIcon"
                checked={autoFetchIcon}
                onChange={(e) => onAutoFetchChange(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-slate-700 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-700"
              />
              <label htmlFor="autoFetchIcon" className="text-[10px] text-slate-500 dark:text-slate-400 select-none cursor-pointer">
                {t('linkModal.autoFetchOnUrl')}
              </label>
            </div>
            <div className="flex items-center gap-2">
              {!readOnly && onUpdateCustomIcons && favoriteCandidateUrl && (
                <button
                  type="button"
                  onClick={onToggleFavorite}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                    isCurrentIconFavorited
                      ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700/60 dark:bg-amber-900/20 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-amber-600 hover:border-amber-300'
                  }`}
                >
                  <Star size={10} className={isCurrentIconFavorited ? 'fill-current' : ''} />
                  <span>{isCurrentIconFavorited ? t('linkModal.inMyIcons') : t('linkModal.saveToMyIcons')}</span>
                </button>
              )}
              <span className="text-[10px] text-slate-400 dark:text-slate-500">{t('linkModal.iconFormatsHint')}</span>
            </div>
          </div>
        </div>
      </div>

      {visibleCandidates.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {t('linkModal.iconCandidates')}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {visibleCandidates.map((candidate) => {
              const isActive = icon === candidate.url;
              return (
                <button
                  key={candidate.url}
                  type="button"
                  onClick={() => onSelectCandidate(candidate.url)}
                  title={candidate.url}
                  className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] transition-all ${isActive
                    ? 'border-accent bg-accent/10 text-accent font-semibold'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                >
                  <img
                    src={candidate.url}
                    alt={candidate.label}
                    className="w-4 h-4 object-contain shrink-0"
                    onError={() => onCandidateError(candidate.url)}
                  />
                  <span className="whitespace-nowrap">{candidate.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showIconLibraryPanel && (
        <Suspense
          fallback={(
            <div className="flex items-center justify-center py-8 text-slate-400" aria-busy="true">
              <Loader2 size={18} className="animate-spin" />
            </div>
          )}
        >
          <IconLibraryBrowser
            selectedIcon={resolvedPreviewIcon || icon}
            suggestedQuery={suggestedIconQuery}
            suggestedBadgeText={title.trim()}
            customIcons={customIcons}
            customIconLibraries={customIconLibraries}
            disabledBuiltinIconLibraries={disabledBuiltinIconLibraries}
            onSelectIcon={onSelectLibraryIcon}
            onUpdateCustomIcons={onUpdateCustomIcons}
            onUpdateCustomIconLibraries={onUpdateCustomIconLibraries}
            readOnly={readOnly}
            compact
          />
        </Suspense>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.svg,.ico,.gif,image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,image/gif"
        onChange={onFileUpload}
        className="hidden"
      />
    </div>
  );
};

export default LinkIconSection;
