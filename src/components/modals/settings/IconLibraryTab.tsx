import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Shapes,
  Trash2,
  Type as TypeIcon,
  Upload,
  X
} from 'lucide-react';
import {
  CustomIconItem,
  CustomIconLibraryFormat,
  CustomIconLibrarySource,
  SiteSettings
} from '../../../types';
import {
  BUILTIN_ICON_LIBRARIES,
  canAddCustomIcon,
  clearIconLibraryCache,
  estimateCustomIconsDataChars,
  fetchIconLibraryItems,
  generateTextBadgeSvgDataUrl,
  getCachedIconLibraryCount,
  MAX_CUSTOM_ICON_DATA_URL_CHARS,
  MAX_CUSTOM_ICON_LIBRARIES,
  MAX_CUSTOM_ICONS,
  MAX_CUSTOM_ICONS_TOTAL_DATA_CHARS,
  normalizeIconLibraryUrl,
  resolveCustomIconInputUrl,
  TEXT_BADGE_COLOR_PRESETS,
  ThirdPartyIconItem
} from '../../../services/iconLibraryService';
import { generateId } from '../../../utils/id';
import { isCorsSafeIconUrl } from '../../../utils/iconUrl';
import { compressIconFile, formatByteSize } from '../../../utils/imageCompress';
import { useDialog } from '../../ui/DialogProvider';
import { useI18n } from '../../../i18n';

interface IconLibraryTabProps {
  settings: SiteSettings;
  onChange: (key: keyof SiteSettings, value: any) => void;
  readOnly?: boolean;
}

const FORMAT_LABEL_KEYS: Record<CustomIconLibraryFormat, string> = {
  auto: 'settings.icons.formatAuto',
  'hd-icons': 'HD-Icons',
  selfhst: 'selfh.st',
  'dashboard-icons': 'Dashboard',
  'simple-list': 'settings.icons.formatGenericJson'
};

const IconLibraryTab: React.FC<IconLibraryTabProps> = ({
  settings,
  onChange,
  readOnly = false
}) => {
  const { t } = useI18n();
  const { notify } = useDialog();

  const customIcons = settings.customIcons || [];
  const customLibraries = settings.customIconLibraries || [];
  const disabledBuiltinIds = settings.disabledBuiltinIconLibraries || [];
  const disabledSet = useMemo(() => new Set(disabledBuiltinIds), [disabledBuiltinIds]);

  const [cacheVersion, setCacheVersion] = useState(0);

  // Built-in toggle
  const handleToggleBuiltin = (id: string) => {
    if (readOnly) return;
    if (disabledSet.has(id)) {
      onChange('disabledBuiltinIconLibraries', disabledBuiltinIds.filter((item) => item !== id));
    } else {
      onChange('disabledBuiltinIconLibraries', [...disabledBuiltinIds, id]);
    }
  };

  const handleClearCache = () => {
    clearIconLibraryCache();
    setCacheVersion((v) => v + 1);
    notify(t('settings.icons.cacheCleared'), 'info');
  };

  // Custom library source add & test
  const [libName, setLibName] = useState('');
  const [libUrl, setLibUrl] = useState('');
  const [libFormat, setLibFormat] = useState<CustomIconLibraryFormat>('auto');
  const [testingUrl, setTestingUrl] = useState(false);
  const [testingExistingId, setTestingExistingId] = useState<string | null>(null);
  const [testPreview, setTestPreview] = useState<{
    total: number;
    samples: ThirdPartyIconItem[];
    testedUrl: string;
  } | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [showFormatGuide, setShowFormatGuide] = useState(false);

  const handleTestNewLibrary = async (): Promise<ThirdPartyIconItem[] | null> => {
    const normalized = normalizeIconLibraryUrl(libUrl);
    if (!normalized) {
      setTestError(t('settings.icons.invalidUrl'));
      setTestPreview(null);
      return null;
    }

    setTestingUrl(true);
    setTestError(null);
    setTestPreview(null);

    const tempName = libName.trim() || new URL(normalized).hostname;
    const res = await fetchIconLibraryItems(
      { id: 'test-preview', name: tempName, url: normalized, format: libFormat },
      { forceRefresh: true }
    );
    setTestingUrl(false);

    if (!res.ok) {
      setTestError(res.error || t('settings.icons.testFailed'));
      return null;
    }

    setTestPreview({
      total: res.total,
      samples: res.items.slice(0, 6),
      testedUrl: normalized
    });
    return res.items;
  };

  const handleAddCustomLibrary = async () => {
    if (readOnly) return;
    if (customLibraries.length >= MAX_CUSTOM_ICON_LIBRARIES) {
      notify(t('settings.icons.maxLibraries', { count: MAX_CUSTOM_ICON_LIBRARIES }), 'warning');
      return;
    }
    const normalized = normalizeIconLibraryUrl(libUrl);
    if (!normalized) {
      setTestError(t('settings.icons.invalidUrl'));
      return;
    }
    if (customLibraries.some((item) => item.url === normalized)) {
      setTestError(t('settings.icons.duplicateLibrary'));
      return;
    }

    let itemsCount = testPreview && testPreview.testedUrl === normalized ? testPreview.total : 0;
    if (itemsCount === 0) {
      const tested = await handleTestNewLibrary();
      if (!tested) return;
      itemsCount = tested.length;
    }

    const nextSource: CustomIconLibrarySource = {
      id: `custom-${generateId()}`,
      name: (libName.trim() || new URL(normalized).hostname).slice(0, 40),
      url: normalized,
      format: libFormat,
      enabled: true,
      createdAt: Date.now()
    };

    onChange('customIconLibraries', [...customLibraries, nextSource]);
    setLibName('');
    setLibUrl('');
    setLibFormat('auto');
    setTestPreview(null);
    setTestError(null);
    notify(t('settings.icons.libraryAdded', { name: nextSource.name, count: itemsCount }), 'success');
  };

  const handleToggleCustomLibrary = (id: string) => {
    if (readOnly) return;
    onChange(
      'customIconLibraries',
      customLibraries.map((lib) => (lib.id === id ? { ...lib, enabled: lib.enabled === false } : lib))
    );
  };

  const handleDeleteCustomLibrary = (id: string) => {
    if (readOnly) return;
    clearIconLibraryCache(id);
    onChange('customIconLibraries', customLibraries.filter((lib) => lib.id !== id));
  };

  const handleTestExistingLibrary = async (lib: CustomIconLibrarySource) => {
    setTestingExistingId(lib.id);
    const res = await fetchIconLibraryItems(lib, { forceRefresh: true });
    setTestingExistingId(null);
    setCacheVersion((v) => v + 1);
    if (res.ok) {
      notify(t('settings.icons.libraryHealthy', { name: lib.name, count: res.total }), 'success');
    } else {
      notify(t('settings.icons.libraryTestFailed', { name: lib.name, error: res.error || t('settings.icons.unknownError') }), 'warning');
    }
  };

  // My custom icons management
  const [iconQuery, setIconQuery] = useState('');
  const [activeCreator, setActiveCreator] = useState<'none' | 'url' | 'badge'>('none');
  const [customIconName, setCustomIconName] = useState('');
  const [customIconInput, setCustomIconInput] = useState('');
  const [customIconTags, setCustomIconTags] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [badgeText, setBadgeText] = useState('Nav');
  const [badgePresetIdx, setBadgePresetIdx] = useState(0);
  const [badgeShape, setBadgeShape] = useState<'rounded' | 'circle'>('rounded');

  const dataCharsUsed = useMemo(() => estimateCustomIconsDataChars(customIcons), [customIcons]);
  const dataUsagePercent = Math.min(100, Math.round((dataCharsUsed / MAX_CUSTOM_ICONS_TOTAL_DATA_CHARS) * 100));

  const filteredIcons = useMemo(() => {
    const q = iconQuery.trim().toLowerCase();
    if (!q) return customIcons;
    return customIcons.filter((item) => {
      if (item.name.toLowerCase().includes(q)) return true;
      return Boolean(item.tags?.some((tag) => tag.toLowerCase().includes(q)));
    });
  }, [customIcons, iconQuery]);

  const resolvedCustomPreview = useMemo(
    () => resolveCustomIconInputUrl(customIconInput),
    [customIconInput]
  );

  const badgePreset = TEXT_BADGE_COLOR_PRESETS[badgePresetIdx] || TEXT_BADGE_COLOR_PRESETS[0];
  const badgePreviewUrl = useMemo(
    () =>
      generateTextBadgeSvgDataUrl({
        text: badgeText,
        bgColor: badgePreset.bgColor,
        bgColorEnd: badgePreset.bgColorEnd,
        textColor: badgePreset.textColor,
        shape: badgeShape
      }),
    [badgeText, badgePreset, badgeShape]
  );

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0 || readOnly) return;

    setUploading(true);
    let working = [...customIcons];
    let added = 0;
    let firstErr = '';

    try {
      for (const file of files) {
        try {
          const compressed = await compressIconFile(file, {
            maxDimension: 96,
            maxOutputChars: MAX_CUSTOM_ICON_DATA_URL_CHARS
          });
          const check = canAddCustomIcon(working, compressed.dataUrl);
          if (!check.ok) {
            if (!firstErr) firstErr = check.error || t('settings.icons.addFailed');
            continue;
          }
          const baseName = file.name.replace(/\.[^.]+$/, '').trim() || t('settings.icons.uploadedIconName');
          working = [
            {
              id: generateId(),
              name: baseName.slice(0, 48),
              url: compressed.dataUrl,
              createdAt: Date.now()
            },
            ...working
          ];
          added += 1;
        } catch (err) {
          if (!firstErr) firstErr = err instanceof Error ? err.message : t('settings.icons.imageCompressFailed');
        }
      }

      if (added > 0) {
        onChange('customIcons', working);
        notify(t('settings.icons.iconsAdded', { count: added }), 'success');
      }
      if (firstErr) {
        notify(firstErr, 'warning');
      }
    } finally {
      setUploading(false);
    }
  };

  const handleAddUrlIcon = () => {
    if (readOnly) return;
    const resolved = resolveCustomIconInputUrl(customIconInput);
    const check = canAddCustomIcon(customIcons, resolved);
    if (!check.ok) {
      notify(check.error || t('settings.icons.invalidIconInput'), 'warning');
      return;
    }

    const tags = customIconTags
      .split(/[,，\s]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);

    const newItem: CustomIconItem = {
      id: generateId(),
      name: (customIconName.trim() || t('settings.icons.customIconName')).slice(0, 48),
      url: resolved,
      ...(tags.length > 0 ? { tags } : {}),
      createdAt: Date.now()
    };

    onChange('customIcons', [newItem, ...customIcons]);
    setCustomIconName('');
    setCustomIconInput('');
    setCustomIconTags('');
    setActiveCreator('none');
    notify(t('settings.icons.iconAdded', { name: newItem.name }), 'success');
  };

  const handleAddBadgeIcon = () => {
    if (readOnly) return;
    const check = canAddCustomIcon(customIcons, badgePreviewUrl);
    if (!check.ok) {
      notify(check.error || t('settings.icons.cannotAddBadge'), 'warning');
      return;
    }
    const newItem: CustomIconItem = {
      id: generateId(),
      name: t('settings.icons.badgeNamePrefix', { text: badgeText.trim() || 'Nav' }).slice(0, 48),
      url: badgePreviewUrl,
      tags: [t('settings.icons.badgeTag')],
      createdAt: Date.now()
    };
    onChange('customIcons', [newItem, ...customIcons]);
    setActiveCreator('none');
    notify(t('settings.icons.badgeSaved', { name: newItem.name }), 'success');
  };

  const handleRemoveIcon = (id: string) => {
    if (readOnly) return;
    onChange('customIcons', customIcons.filter((item) => item.id !== id));
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
      {/* Section 1: Built-in Third-Party Icon Libraries */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <label className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Shapes size={15} className="text-accent" />
              {t('settings.icons.builtinTitle')}
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('settings.icons.builtinHint')}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClearCache}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-accent transition-colors"
          >
            <RefreshCw size={12} />
            <span>{t('settings.icons.clearCache')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" data-cache-version={cacheVersion}>
          {BUILTIN_ICON_LIBRARIES.map((lib) => {
            const enabled = !disabledSet.has(lib.id);
            const cachedCount = lib.kind === 'indexed' ? getCachedIconLibraryCount(lib.id, lib.url) : null;
            const displayName = t(`settings.icons.builtin.${lib.id}.name`);
            const displayDescription = t(`settings.icons.builtin.${lib.id}.description`);
            return (
              <div
                key={lib.id}
                className={`p-3 rounded-xl border transition-colors ${
                  enabled
                    ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                    : 'bg-slate-50/40 dark:bg-slate-900/30 border-slate-200/60 dark:border-slate-800 opacity-70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        {displayName}
                      </span>
                      {cachedCount !== null && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400">
                          {t('settings.icons.cachedCount', { count: cachedCount })}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {displayDescription}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => handleToggleBuiltin(lib.id)}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                      enabled ? 'bg-accent' : 'bg-slate-300 dark:bg-slate-600'
                    }`}
                    aria-pressed={enabled}
                    aria-label={t('settings.icons.enableLibrary', { name: displayName })}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                        enabled ? 'translate-x-4' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="h-px bg-slate-100 dark:bg-slate-800" />

      {/* Section 2: Custom Third-Party Icon Library Sources */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <label className="text-sm font-bold text-slate-700 dark:text-slate-200">
              {t('settings.icons.customTitle', { current: customLibraries.length, max: MAX_CUSTOM_ICON_LIBRARIES })}
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('settings.icons.customHint')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowFormatGuide((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 hover:text-accent shrink-0"
          >
            <span>{t('settings.icons.supportedFormats')}</span>
            {showFormatGuide ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>

        {showFormatGuide && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 space-y-1.5">
            <div>1. <code className="font-mono">HD-Icons</code>: <code className="font-mono">{`{ "icons": [{ "name": "nas", "url": "https://..." }] }`}</code></div>
            <div>2. <code className="font-mono">{t('settings.icons.formatGenericArray')}</code>: <code className="font-mono">{`[{ "name": "Plex", "url": "https://...", "tags": ["media"] }]`}</code></div>
            <div>3. <code className="font-mono">{t('settings.icons.formatFlatObject')}</code>: <code className="font-mono">{t('settings.icons.flatObjectExample')}</code></div>
            <div className="text-slate-400 dark:text-slate-500">{t('settings.icons.cdnHint')}</div>
          </div>
        )}

        {customLibraries.length > 0 && (
          <div className="space-y-2">
            {customLibraries.map((lib) => {
              const enabled = lib.enabled !== false;
              const formatKey = FORMAT_LABEL_KEYS[lib.format || 'auto'];
              const formatLabel = formatKey.startsWith('settings.') ? t(formatKey) : formatKey;
              return (
                <div
                  key={lib.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        {lib.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                        {formatLabel}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 truncate mt-0.5" title={lib.url}>
                      {lib.url}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleTestExistingLibrary(lib)}
                      disabled={testingExistingId === lib.id}
                      title={t('settings.icons.testAndRefresh')}
                      className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-accent hover:bg-white dark:hover:bg-slate-700 transition-colors"
                    >
                      {testingExistingId === lib.id ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />}
                    </button>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => handleToggleCustomLibrary(lib.id)}
                      className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:opacity-50 ${
                        enabled ? 'bg-accent' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                      aria-pressed={enabled}
                      aria-label={t('settings.icons.enableLibrary', { name: lib.name })}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                          enabled ? 'translate-x-4' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomLibrary(lib.id)}
                        title={t('settings.icons.removeLibrary')}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!readOnly && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={libName}
                onChange={(e) => setLibName(e.target.value)}
                placeholder={t('settings.icons.libraryNamePlaceholder')}
                maxLength={40}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
              />
              <select
                value={libFormat}
                onChange={(e) => setLibFormat(e.target.value as CustomIconLibraryFormat)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-accent"
              >
                <option value="auto">{t('settings.icons.formatAutoOption')}</option>
                <option value="hd-icons">{t('settings.icons.formatHdIconsOption')}</option>
                <option value="selfhst">{t('settings.icons.formatSelfhstOption')}</option>
                <option value="dashboard-icons">{t('settings.icons.formatDashboardOption')}</option>
                <option value="simple-list">{t('settings.icons.formatSimpleListOption')}</option>
              </select>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleTestNewLibrary()}
                  disabled={testingUrl || !libUrl.trim()}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-accent disabled:opacity-40"
                >
                  {testingUrl ? <Loader2 size={13} className="animate-spin" /> : <FlaskConical size={13} />}
                  <span>{t('settings.icons.testConnection')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddCustomLibrary()}
                  disabled={testingUrl || !libUrl.trim() || customLibraries.length >= MAX_CUSTOM_ICON_LIBRARIES}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                >
                  <Plus size={13} />
                  <span>{t('settings.icons.addLibrary')}</span>
                </button>
              </div>
            </div>

            <input
              type="text"
              value={libUrl}
              onChange={(e) => {
                setLibUrl(e.target.value);
                setTestError(null);
              }}
              placeholder={t('settings.icons.libraryUrlPlaceholder')}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
            />

            {testError && (
              <div className="text-xs text-amber-600 dark:text-amber-400">{testError}</div>
            )}

            {testPreview && (
              <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-900/15 border border-emerald-200/80 dark:border-emerald-800/40 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  <Check size={13} />
                  <span>{t('settings.icons.connectedPreview', { total: testPreview.total, shown: testPreview.samples.length })}</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {testPreview.samples.map((sample) => (
                    <div
                      key={sample.url}
                      className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    >
                      <img
                        src={sample.url}
                        alt={sample.name}
                        crossOrigin={isCorsSafeIconUrl(sample.url) ? 'anonymous' : undefined}
                        className="w-4 h-4 object-contain"
                      />
                      <span className="text-[11px] text-slate-600 dark:text-slate-300 max-w-[90px] truncate">
                        {sample.name}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="h-px bg-slate-100 dark:bg-slate-800" />

      {/* Section 3: My Custom Icons */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <label className="text-sm font-bold text-slate-700 dark:text-slate-200">
              {t('settings.icons.myIconsTitle', { current: customIcons.length, max: MAX_CUSTOM_ICONS })}
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('settings.icons.myIconsQuota', { used: formatByteSize(dataCharsUsed) })}
            </p>
          </div>

          {!readOnly && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                <span>{t('settings.icons.uploadImage')}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveCreator((prev) => (prev === 'url' ? 'none' : 'url'))}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  activeCreator === 'url'
                    ? 'bg-accent text-white border-accent'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-accent'
                }`}
              >
                <Plus size={13} />
                <span>{t('settings.icons.externalIconify')}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveCreator((prev) => (prev === 'badge' ? 'none' : 'badge'))}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  activeCreator === 'badge'
                    ? 'bg-accent text-white border-accent'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-accent'
                }`}
              >
                <TypeIcon size={13} />
                <span>{t('settings.icons.textIcon')}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp,.svg,.ico,.gif,image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,image/gif"
                onChange={handleUploadFiles}
                className="hidden"
              />
            </div>
          )}
        </div>

        {/* Quota Bar */}
        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full transition-all ${dataUsagePercent >= 85 ? 'bg-amber-500' : 'bg-accent'}`}
            style={{ width: `${dataUsagePercent}%` }}
          />
        </div>

        {/* Add URL / Iconify Form */}
        {activeCreator === 'url' && !readOnly && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center shrink-0 p-1">
                {resolvedCustomPreview ? (
                  <img
                    src={resolvedCustomPreview}
                    alt={t('common.preview')}
                    crossOrigin={isCorsSafeIconUrl(resolvedCustomPreview) ? 'anonymous' : undefined}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-[10px] text-slate-400">{t('common.preview')}</span>
                )}
              </div>
              <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customIconName}
                  onChange={(e) => setCustomIconName(e.target.value)}
                  placeholder={t('settings.icons.iconNamePlaceholder')}
                  maxLength={48}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
                />
                <input
                  type="text"
                  value={customIconTags}
                  onChange={(e) => setCustomIconTags(e.target.value)}
                  placeholder={t('settings.icons.iconTagsPlaceholder')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customIconInput}
                onChange={(e) => setCustomIconInput(e.target.value)}
                placeholder={t('settings.icons.iconUrlPlaceholder')}
                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={handleAddUrlIcon}
                disabled={!resolvedCustomPreview}
                className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90 disabled:opacity-40"
              >
                {t('settings.icons.addIcon')}
              </button>
            </div>
          </div>
        )}

        {/* Text Badge Generator */}
        {activeCreator === 'badge' && !readOnly && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center gap-3 flex-wrap">
            <div className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center shrink-0 p-1">
              <img src={badgePreviewUrl} alt={t('settings.icons.badgePreviewAlt')} className="w-full h-full object-contain" />
            </div>
            <input
              type="text"
              value={badgeText}
              maxLength={4}
              onChange={(e) => setBadgeText(e.target.value)}
              placeholder={t('settings.icons.badgePlaceholder')}
              className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
            />
            <div className="flex items-center gap-1">
              {TEXT_BADGE_COLOR_PRESETS.map((preset, idx) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setBadgePresetIdx(idx)}
                  title={t(`settings.icons.badgeColor.${preset.id}`)}
                  className={`w-5 h-5 rounded-md border ${
                    badgePresetIdx === idx ? 'ring-2 ring-accent ring-offset-1' : 'border-slate-300 dark:border-slate-600'
                  }`}
                  style={{ background: `linear-gradient(135deg, ${preset.bgColor}, ${preset.bgColorEnd})` }}
                  aria-label={t('settings.icons.badgeColorAria', { name: t(`settings.icons.badgeColor.${preset.id}`) })}
                />
              ))}
            </div>
            <select
              value={badgeShape}
              onChange={(e) => setBadgeShape(e.target.value as 'rounded' | 'circle')}
              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-700 dark:text-slate-200 outline-none"
            >
              <option value="rounded">{t('settings.icons.badgeShapeRounded')}</option>
              <option value="circle">{t('settings.icons.badgeShapeCircle')}</option>
            </select>
            <button
              type="button"
              onClick={handleAddBadgeIcon}
              className="ml-auto px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90"
            >
              {t('settings.icons.saveToMyIcons')}
            </button>
          </div>
        )}

        {/* Filter & Grid */}
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={iconQuery}
            onChange={(e) => setIconQuery(e.target.value)}
            placeholder={t('settings.icons.searchSavedPlaceholder')}
            className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 outline-none focus:border-accent"
          />
        </div>

        {filteredIcons.length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-400 dark:text-slate-500">
            {customIcons.length === 0
              ? t('settings.icons.emptyCustomIcons')
              : t('settings.icons.noMatchingIcons')}
          </div>
        ) : (
          <div className="grid grid-cols-5 sm:grid-cols-7 gap-2 max-h-60 overflow-y-auto pr-0.5">
            {filteredIcons.map((item) => (
              <div
                key={item.id}
                className="group relative p-2 rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-800/50 flex flex-col items-center gap-1"
                title={item.tags?.length ? `${item.name} · ${item.tags.join(', ')}` : item.name}
              >
                <img
                  src={item.url}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                  crossOrigin={isCorsSafeIconUrl(item.url) ? 'anonymous' : undefined}
                  className="w-7 h-7 object-contain"
                />
                <span className="text-[10px] text-slate-600 dark:text-slate-300 truncate w-full text-center">
                  {item.name}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleRemoveIcon(item.id)}
                    title={t('settings.icons.removeIcon')}
                    className="opacity-0 group-hover:opacity-100 absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center shadow-sm transition-opacity"
                  >
                    <X size={10} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default IconLibraryTab;
