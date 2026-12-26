import type { BackupLabel } from '../../types';
import type { BackupLink } from '../../utils/backupLinks';
import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { X, Save, Bot, Globe, Palette, Database, Shapes, Puzzle, Loader2 } from 'lucide-react';
import { AIConfig, Category, LinkItem, SiteSettings, SyncStatus } from '../../types';
import { normalizeAIConfig, normalizeSiteSettings } from '../../hooks/useConfig';
import { RecycleBinEntry } from '../../utils/recycleBin';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

const SiteTab = lazy(() => import('./settings/SiteTab'));
const AITab = lazy(() => import('./settings/AITab'));
const AppearanceTab = lazy(() => import('./settings/AppearanceTab'));
const IconLibraryTab = lazy(() => import('./settings/IconLibraryTab'));
const DataTab = lazy(() => import('./settings/DataTab'));
const ExtensionsTab = lazy(() => import('./settings/ExtensionsTab'));

const VISUAL_PREVIEW_KEYS = new Set<keyof SiteSettings>([
  'cardStyle',
  'mobileColumns',
  'accentColor',
  'grayScale',
  'backgroundImage',
  'backgroundImageEnabled',
  'backgroundBlur',
  'backgroundMaskLight',
  'backgroundMaskDark',
  'showGreeting',
  'showClock',
  'showClockSeconds',
  'showHitokoto',
  'showTags'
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
  onCreateBackup: (label?: BackupLabel) => Promise<boolean>;
  onRecoverLink: (link: BackupLink) => boolean;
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
  onRestoreRecycleEntry?: (entryIds: string[]) => void;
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
  onRecoverLink,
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

  const handleChange = (key: keyof AIConfig, value: string | boolean) => {
    setLocalConfig(prev => {
      if (key === 'baseUrl' && typeof value === 'string' && prev.baseUrl.trim() !== value.trim()) {
        return { ...prev, baseUrl: value, apiKey: '' };
      }
      return { ...prev, [key]: value };
    });
  };

  const applySitePatch = (patch: Partial<SiteSettings>) => {
    const next = { ...localSiteSettingsRef.current, ...patch };
    localSiteSettingsRef.current = next;
    setLocalSiteSettings(next);
    if (Object.keys(patch).some(key => VISUAL_PREVIEW_KEYS.has(key as keyof SiteSettings)) && onPreviewSiteSettings) {
      onPreviewSiteSettings({
        cardStyle: next.cardStyle,
        mobileColumns: next.mobileColumns,
        accentColor: next.accentColor,
        grayScale: next.grayScale,
        backgroundImage: next.backgroundImage,
        backgroundImageEnabled: next.backgroundImageEnabled,
        backgroundBlur: next.backgroundBlur,
        backgroundMaskLight: next.backgroundMaskLight,
        backgroundMaskDark: next.backgroundMaskDark,
        showGreeting: next.showGreeting,
        showClock: next.showClock,
        showClockSeconds: next.showClockSeconds,
        showHitokoto: next.showHitokoto,
        showTags: next.showTags === true
      });
    }
  };

  const handleSiteChange = (key: keyof SiteSettings, value: unknown) => applySitePatch({ [key]: value });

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
        className={`nav-settings bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden border border-slate-100 dark:border-slate-800 transition-opacity duration-200 flex flex-col max-h-[90vh] ${
          isPeekingPreview ? 'opacity-20' : 'opacity-100'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-heading flex justify-between items-center px-6 py-5 border-b border-slate-100 dark:border-slate-800/50 shrink-0">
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

        <div className="settings-body">
          <nav aria-label={t('settings.title')} className="settings-navigation">
            {([
              ['site', Globe, 'settings.tab.site'],
              ['ai', Bot, 'settings.tab.ai'],
              ['appearance', Palette, 'settings.tab.appearance'],
              ['icons', Shapes, 'settings.tab.icons'],
              ['data', Database, 'settings.tab.data'],
              ['extensions', Puzzle, 'settings.tab.extensions']
            ] as const).map(([tab, Icon, label]) => (
              <button key={tab} type="button" aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)}>
                <Icon size={17} strokeWidth={1.8} />
                <span>{t(label)}</span>
              </button>
            ))}
          </nav>

        {/* Content Area */}
        <div className="settings-content flex-1 min-w-0 overflow-y-auto p-6 scrollbar-stable">
          <Suspense
            fallback={(
              <div className="flex items-center justify-center py-16 text-slate-400" aria-busy="true">
                <Loader2 size={20} className="animate-spin" />
              </div>
            )}
          >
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
                original={siteSettings}
                apply={applySitePatch}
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
                onRecoverLink={onRecoverLink}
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
          </Suspense>
        </div>

        </div>

        {/* Footer */}
        <div className="modal-footer flex justify-end gap-2 px-6 py-4 shrink-0">
          <button type="button" onClick={onClose} className="modal-secondary">{t('common.cancel')}</button>
          <button
            onClick={handleSave}
            disabled={readOnly}
            title={readOnly ? t('settings.readOnlySave') : undefined}
            className="modal-primary flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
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
