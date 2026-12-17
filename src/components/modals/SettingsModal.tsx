import React, { useState, useEffect, useRef } from 'react';
import { X, Save, Bot, Globe, Palette, Database, Shapes, Puzzle } from 'lucide-react';
import { AIConfig, Category, LinkItem, SiteSettings, SyncStatus } from '../../types';
import { normalizeAIConfig, normalizeSiteSettings } from '../../hooks/useConfig';
import SiteTab from './settings/SiteTab';
import AITab from './settings/AITab';
import AppearanceTab from './settings/AppearanceTab';
import IconLibraryTab from './settings/IconLibraryTab';
import DataTab from './settings/DataTab';
import ExtensionsTab from './settings/ExtensionsTab';
import { RecycleBinEntry } from '../../utils/recycleBin';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

const VISUAL_PREVIEW_KEYS = new Set<keyof SiteSettings>([
  'cardStyle',
  'accentColor',
  'grayScale',
  'backgroundImage',
  'backgroundImageEnabled',
  'backgroundMotion',
  'backgroundBlur',
  'backgroundMaskLight',
  'backgroundMaskDark',
  'showGreeting',
  'showClock',
  'showHitokoto'
]);

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AIConfig;
  siteSettings: SiteSettings;
  onSave: (config: AIConfig, siteSettings: SiteSettings) => void;
  onPreviewSiteSettings?: (preview: Partial<SiteSettings> | null) => void;
  links: LinkItem[];
  categories?: Category[];
  onUpdateLinks: (links: LinkItem[]) => void;
  onOpenAIBatchOrganize?: () => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
  onCreateBackup: () => Promise<boolean>;
  onRestoreBackup: (backupKey: string) => Promise<boolean>;
  onDeleteBackup: (backupKey: string) => Promise<boolean>;
  onSyncPasswordChange: (password: string) => void;
  onViewPasswordChange: (password: string) => void;
  useSeparatePrivacyPassword: boolean;
  onMigratePrivacyMode: (payload: { useSeparatePassword: boolean; oldPassword: string; newPassword: string }) => Promise<boolean>;
  privacyGroupEnabled: boolean;
  onTogglePrivacyGroup: (enabled: boolean) => void;
  privacyAutoUnlockEnabled: boolean;
  onTogglePrivacyAutoUnlock: (enabled: boolean) => void;
  syncStatus?: SyncStatus;
  syncError?: string | null;
  lastSyncTime?: number | null;
  outboxPendingCount?: number;
  outboxSavedAt?: number | null;
  outboxAttempts?: number;
  isOnline?: boolean;
  onRetryOutbox?: () => void | Promise<unknown>;
  onDiscardOutbox?: () => void;
  recycleBin?: RecycleBinEntry[];
  onRestoreRecycleEntry?: (entryId: string) => void;
  onDeleteRecycleEntry?: (entryId: string) => void;
  onEmptyRecycleBin?: () => void;
  webmasterUnlocked?: boolean;
  onWebmasterUnlockedChange?: (unlocked: boolean) => void;
  readOnly?: boolean;
  closeOnBackdrop?: boolean;
}

const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  config,
  siteSettings,
  onSave,
  onPreviewSiteSettings,
  links,
  categories = [],
  onUpdateLinks,
  onOpenAIBatchOrganize,
  onOpenImport,
  onOpenExport,
  onCreateBackup,
  onRestoreBackup,
  onDeleteBackup,
  onSyncPasswordChange,
  onViewPasswordChange,
  useSeparatePrivacyPassword,
  onMigratePrivacyMode,
  privacyGroupEnabled,
  onTogglePrivacyGroup,
  privacyAutoUnlockEnabled,
  onTogglePrivacyAutoUnlock,
  syncStatus,
  syncError,
  lastSyncTime,
  outboxPendingCount,
  outboxSavedAt,
  outboxAttempts,
  isOnline,
  onRetryOutbox,
  onDiscardOutbox,
  recycleBin,
  onRestoreRecycleEntry,
  onDeleteRecycleEntry,
  onEmptyRecycleBin,
  webmasterUnlocked,
  onWebmasterUnlockedChange,
  readOnly = false,
  closeOnBackdrop = true
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<'site' | 'ai' | 'appearance' | 'icons' | 'data' | 'extensions'>('site');
  const [localConfig, setLocalConfig] = useState<AIConfig>(() => normalizeAIConfig(config));
  const [localSiteSettings, setLocalSiteSettings] = useState<SiteSettings>(() => normalizeSiteSettings(siteSettings));
  const localSiteSettingsRef = useRef<SiteSettings>(localSiteSettings);
  localSiteSettingsRef.current = localSiteSettings;
  const [isPeekingPreview, setIsPeekingPreview] = useState(false);
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      const normalizedSite = normalizeSiteSettings(siteSettings);
      setLocalConfig(normalizeAIConfig(config));
      setLocalSiteSettings(normalizedSite);
      localSiteSettingsRef.current = normalizedSite;
      setActiveTab('site');
      setIsPeekingPreview(false);
    } else {
      setIsPeekingPreview(false);
    }
  }, [isOpen, config, siteSettings]);

  useEffect(() => {
    if (!isPeekingPreview) return;
    const stopPeek = () => setIsPeekingPreview(false);
    window.addEventListener('pointerup', stopPeek);
    window.addEventListener('pointercancel', stopPeek);
    window.addEventListener('blur', stopPeek);
    return () => {
      window.removeEventListener('pointerup', stopPeek);
      window.removeEventListener('pointercancel', stopPeek);
      window.removeEventListener('blur', stopPeek);
    };
  }, [isPeekingPreview]);

  const handleChange = (key: keyof AIConfig, value: string) => {
    setLocalConfig(prev => ({ ...prev, [key]: value }));
  };

  const handleSiteChange = (key: keyof SiteSettings, value: any) => {
    const next = { ...localSiteSettingsRef.current, [key]: value };
    localSiteSettingsRef.current = next;
    setLocalSiteSettings(next);
    if (VISUAL_PREVIEW_KEYS.has(key) && onPreviewSiteSettings) {
      onPreviewSiteSettings({
        cardStyle: next.cardStyle,
        accentColor: next.accentColor,
        grayScale: next.grayScale,
        backgroundImage: next.backgroundImage,
        backgroundImageEnabled: next.backgroundImageEnabled,
        backgroundMotion: next.backgroundMotion,
        backgroundBlur: next.backgroundBlur,
        backgroundMaskLight: next.backgroundMaskLight,
        backgroundMaskDark: next.backgroundMaskDark,
        showGreeting: next.showGreeting,
        showClock: next.showClock,
        showHitokoto: next.showHitokoto
      });
    }
  };

  const handleSave = () => {
    if (readOnly) return;
    onSave(localConfig, localSiteSettings);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 transition-all duration-200 ${
        isPeekingPreview ? 'bg-transparent' : 'bg-black/40 backdrop-blur-sm'
      }`}
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ynav-settings-title"
        tabIndex={-1}
        className={`bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-100 dark:border-slate-800 transition-opacity duration-200 flex flex-col max-h-[90vh] ${
          isPeekingPreview ? 'opacity-20' : 'opacity-100'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center px-6 py-5 border-b border-slate-100 dark:border-slate-800/50 shrink-0">
          <h3 id="ynav-settings-title" className="text-xl font-bold text-slate-800 dark:text-slate-100 tracking-tight">
            {t('settings.title')}
          </h3>
          <button
            onClick={onClose}
            aria-label={`${t('common.close')} ${t('settings.title')}`}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
          >
            <X size={20} strokeWidth={2} />
          </button>
        </div>

        {/* Tabs - Centered Segmented Control */}
        <div className="px-6 pt-6 shrink-0">
          <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl gap-0.5 overflow-x-auto scrollbar-hide">
            <button
              onClick={() => setActiveTab('site')}
              className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all duration-200 ${activeTab === 'site'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
            >
              <Globe size={15} />
              <span>{t('settings.tab.site')}</span>
            </button>
            <button
              onClick={() => setActiveTab('ai')}
              className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all duration-200 ${activeTab === 'ai'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
            >
              <Bot size={15} />
              <span>{t('settings.tab.ai')}</span>
            </button>
            <button
              onClick={() => setActiveTab('appearance')}
              className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all duration-200 ${activeTab === 'appearance'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
            >
              <Palette size={15} />
              <span>{t('settings.tab.appearance')}</span>
            </button>
            <button
              onClick={() => setActiveTab('icons')}
              className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all duration-200 ${activeTab === 'icons'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
            >
              <Shapes size={15} />
              <span>{t('settings.tab.icons')}</span>
            </button>
            <button
              onClick={() => setActiveTab('data')}
              className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all duration-200 ${activeTab === 'data'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
            >
              <Database size={15} />
              <span>{t('settings.tab.data')}</span>
            </button>
            <button
              onClick={() => setActiveTab('extensions')}
              className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 py-2 px-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-all duration-200 ${activeTab === 'extensions'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                }`}
            >
              <Puzzle size={15} />
              <span>{t('settings.tab.extensions')}</span>
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-6 scrollbar-stable">
          {activeTab === 'site' && (
            <SiteTab settings={localSiteSettings} onChange={handleSiteChange} />
          )}

          {activeTab === 'ai' && (
            <AITab
              config={localConfig}
              onChange={handleChange}
              links={links}
              onUpdateLinks={onUpdateLinks}
              onOpenBatchOrganize={onOpenAIBatchOrganize}
            />
          )}

          {activeTab === 'appearance' && (
            <AppearanceTab
              settings={localSiteSettings}
              onChange={handleSiteChange}
              onLivePeekChange={setIsPeekingPreview}
            />
          )}

          {activeTab === 'icons' && (
            <IconLibraryTab
              settings={localSiteSettings}
              onChange={handleSiteChange}
              readOnly={readOnly}
            />
          )}

          {activeTab === 'data' && (
            <DataTab
              onOpenImport={onOpenImport}
              onOpenExport={onOpenExport}
              onClose={onClose}
              onCreateBackup={onCreateBackup}
              onRestoreBackup={onRestoreBackup}
              onDeleteBackup={onDeleteBackup}
              onSyncPasswordChange={onSyncPasswordChange}
              onViewPasswordChange={onViewPasswordChange}
              useSeparatePrivacyPassword={useSeparatePrivacyPassword}
              onMigratePrivacyMode={onMigratePrivacyMode}
              privacyGroupEnabled={privacyGroupEnabled}
              onTogglePrivacyGroup={onTogglePrivacyGroup}
              privacyAutoUnlockEnabled={privacyAutoUnlockEnabled}
              onTogglePrivacyAutoUnlock={onTogglePrivacyAutoUnlock}
              syncStatus={syncStatus}
              syncError={syncError}
              lastSyncTime={lastSyncTime}
              outboxPendingCount={outboxPendingCount}
              outboxSavedAt={outboxSavedAt}
              outboxAttempts={outboxAttempts}
              isOnline={isOnline}
              onRetryOutbox={onRetryOutbox}
              onDiscardOutbox={onDiscardOutbox}
              recycleBin={recycleBin}
              onRestoreRecycleEntry={onRestoreRecycleEntry}
              onDeleteRecycleEntry={onDeleteRecycleEntry}
              onEmptyRecycleBin={onEmptyRecycleBin}
              readOnly={readOnly}
              siteSettings={localSiteSettings}
              onSiteSettingChange={handleSiteChange}
              webmasterUnlocked={webmasterUnlocked}
              onWebmasterUnlockedChange={onWebmasterUnlockedChange}
            />
          )}

          {activeTab === 'extensions' && (
            <ExtensionsTab
              settings={localSiteSettings}
              categories={categories}
              onChange={handleSiteChange}
              readOnly={readOnly}
            />
          )}
        </div>

        {/* Footer */}
        <div className="p-6 pt-2 border-t border-transparent shrink-0">
          <button
            onClick={handleSave}
            disabled={readOnly}
            title={readOnly ? t('settings.readOnlySave') : undefined}
            className="w-full bg-slate-900 dark:bg-accent text-white font-bold py-3.5 px-4 rounded-xl hover:bg-slate-800 dark:hover:bg-accent/90 transition-all shadow-lg shadow-slate-200 dark:shadow-none active:scale-[0.99] text-sm flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Save size={16} />
            <span>{t('settings.save')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
