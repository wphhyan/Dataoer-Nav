import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Search, ExternalLink, Loader2 } from 'lucide-react';
import { CustomIconItem, CustomIconLibrarySource } from '../../types';
import { useI18n } from '../../i18n';
import { isImageIconValue } from '../../utils/iconUrl';
import { resolveLucideIconName } from '../../utils/lucideLoader';
import { commonLucideNames as commonIcons } from '../../utils/lucideNames';
import Icon from './Icon';

const IconLibraryBrowser = lazy(() => import('./IconLibraryBrowser'));

interface IconSelectorProps {
  onSelectIcon: (iconName: string) => void;
  initialIcon?: string;
  customIcons?: CustomIconItem[];
  customIconLibraries?: CustomIconLibrarySource[];
  disabledBuiltinIconLibraries?: string[];
  onUpdateCustomIcons?: (next: CustomIconItem[]) => void;
  onUpdateCustomIconLibraries?: (next: CustomIconLibrarySource[]) => void;
  readOnly?: boolean;
}

const IconSelector: React.FC<IconSelectorProps> = ({
  onSelectIcon,
  initialIcon,
  customIcons = [],
  customIconLibraries = [],
  disabledBuiltinIconLibraries = [],
  onUpdateCustomIcons,
  onUpdateCustomIconLibraries,
  readOnly = false
}) => {
  const { t } = useI18n();
  const [activeMode, setActiveMode] = useState<'lucide' | 'library'>(() =>
    isImageIconValue(initialIcon) ? 'library' : 'lucide'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIcon, setSelectedIcon] = useState(initialIcon || 'Folder');
  const [customIconName, setCustomIconName] = useState('');
  const [isValidIcon, setIsValidIcon] = useState(true);
  const [isValidatingIcon, setIsValidatingIcon] = useState(false);

  useEffect(() => {
    const trimmed = customIconName.trim();
    if (activeMode !== 'lucide' || !trimmed) return;
    let alive = true;
    const timer = setTimeout(() => {
      void resolveLucideIconName(trimmed)
        .then(resolved => {
          if (!alive) return;
          setIsValidIcon(Boolean(resolved));
          if (resolved) setSelectedIcon(resolved);
        })
        .catch(() => { if (alive) setIsValidIcon(false); })
        .finally(() => { if (alive) setIsValidatingIcon(false); });
    }, 150);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [activeMode, customIconName]);

  // 过滤图标
  const filteredIcons = commonIcons.filter(icon =>
    icon.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleSelect = (iconName: string) => {
    setSelectedIcon(iconName);
    setCustomIconName('');
    setIsValidIcon(true);
    setIsValidatingIcon(false);
  };

  const handleCustomIconChange = (iconName: string) => {
    setCustomIconName(iconName);
    setIsValidIcon(true);
    setIsValidatingIcon(Boolean(iconName.trim()));
  };

  const handleConfirm = () => {
    onSelectIcon(selectedIcon);
  };

  const selectedDisplayLabel = isImageIconValue(selectedIcon)
    ? (selectedIcon.startsWith('data:image/') ? t('iconSelector.customUploadLabel') : selectedIcon)
    : selectedIcon;

  return (
    <div className="flex flex-col h-full">
      {/* Mode Switch */}
      <div className="px-4 pt-3 pb-2 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setActiveMode('lucide')}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeMode === 'lucide'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {t('iconSelector.modeBuiltin')}
          </button>
          <button
            type="button"
            onClick={() => { setActiveMode('library'); setCustomIconName(''); setIsValidatingIcon(false); setIsValidIcon(true); }}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeMode === 'library'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {t('iconSelector.modeLibrary')}
          </button>
        </div>
      </div>

      {/* Current Selection & Confirm Bar */}
      <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-sm text-slate-600 dark:text-slate-400 shrink-0">{t('iconSelector.currentSelection')}</span>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-600 min-w-0">
            <Icon name={selectedIcon} size={18} />
            <span className="text-sm font-medium dark:text-slate-200 max-w-[260px] truncate" title={selectedIcon}>
              {selectedDisplayLabel}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleConfirm}
          disabled={isValidatingIcon || !isValidIcon}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors text-sm font-medium shrink-0 disabled:opacity-50"
        >
          {t('iconSelector.confirm')}
        </button>
      </div>

      {activeMode === 'lucide' ? (
        <>
          {/* Search */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-700">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder={t('iconSelector.searchPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                autoFocus
              />
            </div>
          </div>

          {/* Custom Icon Input */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-700">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-sm text-slate-600 dark:text-slate-400">{t('iconSelector.customNameLabel')}</span>
                <a
                  href="https://lucide.dev/icons/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <ExternalLink size={12} />
                  {t('iconSelector.browseAll')}
                </a>
              </div>
              <div className="relative">
                <input
                  type="text"
                  placeholder={t('iconSelector.customNamePlaceholder')}
                  value={customIconName}
                  onChange={(e) => handleCustomIconChange(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border ${
                    customIconName && !isValidIcon
                      ? 'border-red-300 dark:border-red-700'
                      : 'border-slate-300 dark:border-slate-600'
                  } dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none`}
                />
                {customIconName && !isValidIcon && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <span className="text-xs text-red-500">{t('iconSelector.invalid')}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Icons Grid */}
          <div className="flex-1 overflow-y-auto p-4">
            {filteredIcons.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-slate-400">
                <Search size={40} className="mb-3 opacity-50" />
                <p>{t('iconSelector.noResults')}</p>
              </div>
            ) : (
              <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-10 gap-2">
                {filteredIcons.map(iconName => (
                  <button
                    key={iconName}
                    type="button"
                    onClick={() => handleSelect(iconName)}
                    className={`p-3 rounded-lg flex flex-col items-center justify-center gap-1 transition-all ${
                      selectedIcon === iconName
                        ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 ring-2 ring-blue-500'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                    title={iconName}
                  >
                    <Icon name={iconName} size={20} />
                    <span className="text-xs truncate w-full text-center">{iconName}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <Suspense
            fallback={(
              <div className="flex items-center justify-center py-12 text-slate-400" aria-busy="true">
                <Loader2 size={20} className="animate-spin" />
              </div>
            )}
          >
            <IconLibraryBrowser
              selectedIcon={selectedIcon}
              customIcons={customIcons}
              customIconLibraries={customIconLibraries}
              disabledBuiltinIconLibraries={disabledBuiltinIconLibraries}
              onSelectIcon={(iconUrl) => {
                setSelectedIcon(iconUrl);
                setCustomIconName('');
                setIsValidIcon(true);
                setIsValidatingIcon(false);
              }}
              onUpdateCustomIcons={onUpdateCustomIcons}
              onUpdateCustomIconLibraries={onUpdateCustomIconLibraries}
              readOnly={readOnly}
            />
          </Suspense>
        </div>
      )}
    </div>
  );
};

export default IconSelector;
