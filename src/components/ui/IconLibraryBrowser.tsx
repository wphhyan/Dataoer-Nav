import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Star,
  Type as TypeIcon,
  Upload,
  X
} from 'lucide-react';
import {
  CustomIconItem,
  CustomIconLibraryFormat,
  CustomIconLibrarySource
} from '../../types';
import {
  BUILTIN_ICON_LIBRARIES,
  canAddCustomIcon,
  expandIconSearchTerms,
  fetchIconLibraryItems,
  generateTextBadgeSvgDataUrl,
  ICON_LIBRARY_QUICK_TAGS,
  MAX_CUSTOM_ICON_DATA_URL_CHARS,
  MAX_CUSTOM_ICON_LIBRARIES,
  normalizeIconLibraryUrl,
  resolveCustomIconInputUrl,
  searchIndexedIcons,
  TEXT_BADGE_COLOR_PRESETS,
  ThirdPartyIconItem
} from '../../services/iconLibraryService';
import {
  buildIconifySvgUrl,
  IconifySearchItem,
  searchIconifyIcons
} from '../../services/iconifyService';
import { generateId } from '../../utils/id';
import { isCorsSafeIconUrl } from '../../utils/iconUrl';
import { compressIconFile } from '../../utils/imageCompress';
import { useDialog } from './DialogProvider';
import { useI18n } from '../../i18n';

interface IconLibraryBrowserProps {
  selectedIcon?: string;
  suggestedQuery?: string;
  suggestedBadgeText?: string;
  customIcons?: CustomIconItem[];
  customIconLibraries?: CustomIconLibrarySource[];
  disabledBuiltinIconLibraries?: string[];
  onSelectIcon: (iconUrl: string) => void;
  onUpdateCustomIcons?: (next: CustomIconItem[]) => void;
  onUpdateCustomIconLibraries?: (next: CustomIconLibrarySource[]) => void;
  readOnly?: boolean;
  compact?: boolean;
}

type BrowserTab = 'third-party' | 'my-icons' | 'text-badge';

const BLOCK_FORM_ENTER = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key === 'Enter') {
    e.preventDefault();
  }
};

const extractSuggestedBadgeText = (raw?: string): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'Nav';
  return Array.from(trimmed).slice(0, 2).join('').toUpperCase();
};

const EMPTY_CUSTOM_ICONS: CustomIconItem[] = [];
const EMPTY_CUSTOM_LIBRARIES: CustomIconLibrarySource[] = [];
const EMPTY_DISABLED_LIBRARIES: string[] = [];

const IconLibraryBrowser: React.FC<IconLibraryBrowserProps> = ({
  selectedIcon = '',
  suggestedQuery = '',
  suggestedBadgeText = '',
  customIcons = EMPTY_CUSTOM_ICONS,
  customIconLibraries = EMPTY_CUSTOM_LIBRARIES,
  disabledBuiltinIconLibraries = EMPTY_DISABLED_LIBRARIES,
  onSelectIcon,
  onUpdateCustomIcons,
  onUpdateCustomIconLibraries,
  readOnly = false,
  compact = false
}) => {
  const { notify } = useDialog();
  const { t } = useI18n();

  const [activeTab, setActiveTab] = useState<BrowserTab>('third-party');

  const enabledSources = useMemo(() => {
    const disabledSet = new Set(disabledBuiltinIconLibraries);
    const builtins = BUILTIN_ICON_LIBRARIES
      .filter((lib) => !disabledSet.has(lib.id))
      .map((lib) => ({
        id: lib.id,
        name: t(`settings.icons.builtin.${lib.id}.name`),
        shortName: lib.shortName,
        kind: lib.kind,
        format: lib.format,
        url: lib.url,
        isCustom: false
      }));

    const customs = customIconLibraries
      .filter((lib) => lib.enabled !== false)
      .map((lib) => ({
        id: lib.id,
        name: lib.name,
        shortName: lib.name,
        kind: 'indexed' as const,
        format: lib.format || ('auto' as CustomIconLibraryFormat),
        url: lib.url,
        isCustom: true
      }));

    return [...builtins, ...customs];
  }, [disabledBuiltinIconLibraries, customIconLibraries, t]);

  const [activeSourceId, setActiveSourceId] = useState<string>(() => enabledSources[0]?.id || 'hd-icons');

  useEffect(() => {
    if (enabledSources.length === 0) return;
    if (!enabledSources.some((s) => s.id === activeSourceId)) {
      setActiveSourceId(enabledSources[0].id);
    }
  }, [enabledSources, activeSourceId]);

  const activeSource = useMemo(
    () => enabledSources.find((s) => s.id === activeSourceId) || enabledSources[0] || null,
    [enabledSources, activeSourceId]
  );

  // 搜索词（允许从标题/域名自动带出建议词，但用户清空或输入后不再覆盖）
  const [searchQuery, setSearchQuery] = useState(() => suggestedQuery.trim());
  const userEditedSearchRef = useRef(false);
  useEffect(() => {
    if (!userEditedSearchRef.current && !searchQuery && suggestedQuery.trim()) {
      setSearchQuery(suggestedQuery.trim());
    }
  }, [suggestedQuery, searchQuery]);

  // 索引型图标库状态
  const [indexedItemsMap, setIndexedItemsMap] = useState<Record<string, ThirdPartyIconItem[]>>({});
  const [indexedLoadingId, setIndexedLoadingId] = useState<string | null>(null);
  const [indexedErrorMap, setIndexedErrorMap] = useState<Record<string, string>>({});
  const [displayLimit, setDisplayLimit] = useState(60);

  useEffect(() => {
    setDisplayLimit(60);
  }, [activeSourceId, searchQuery]);

  const loadIndexedSource = async (
    source: { id: string; name: string; url: string; format?: CustomIconLibraryFormat },
    forceRefresh = false,
    signal?: AbortSignal
  ) => {
    setIndexedLoadingId(source.id);
    setIndexedErrorMap((prev) => {
      if (!prev[source.id]) return prev;
      const next = { ...prev };
      delete next[source.id];
      return next;
    });

    const result = await fetchIconLibraryItems(source, { forceRefresh, signal });
    if (signal?.aborted) return;

    setIndexedLoadingId((prev) => (prev === source.id ? null : prev));
    if (result.ok) {
      setIndexedItemsMap((prev) => ({ ...prev, [source.id]: result.items }));
    } else {
      setIndexedErrorMap((prev) => ({
        ...prev,
        [source.id]: result.error || t('iconBrowser.loadFailed')
      }));
    }
  };

  useEffect(() => {
    if (activeTab !== 'third-party' || !activeSource || activeSource.kind !== 'indexed') return;
    if (indexedItemsMap[activeSource.id]) return;

    const controller = new AbortController();
    void loadIndexedSource(activeSource, false, controller.signal);
    return () => controller.abort();
  }, [activeTab, activeSource, indexedItemsMap]);

  // Iconify 搜索状态
  const [iconifyFilter, setIconifyFilter] = useState<'all' | 'selfhst' | 'color'>('all');
  const [iconifyColor, setIconifyColor] = useState('');
  const [iconifyItems, setIconifyItems] = useState<IconifySearchItem[]>([]);
  const [iconifyLoading, setIconifyLoading] = useState(false);
  const [iconifyError, setIconifyError] = useState<string | null>(null);

  const searchTermsInfo = useMemo(() => expandIconSearchTerms(searchQuery), [searchQuery]);
  const iconifyEffectiveQuery = searchTermsInfo.primaryIconifyQuery;
  const showIconifyAliasHint = Boolean(
    activeSource?.kind === 'iconify'
    && searchQuery.trim()
    && /[^\x00-\x7f]/.test(searchQuery)
    && iconifyEffectiveQuery
    && iconifyEffectiveQuery !== searchQuery.trim().toLowerCase()
  );

  useEffect(() => {
    if (activeTab !== 'third-party' || activeSource?.kind !== 'iconify') return;
    const q = iconifyEffectiveQuery.trim();
    if (!q) {
      setIconifyItems([]);
      setIconifyError(null);
      setIconifyLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIconifyLoading(true);
      setIconifyError(null);
      const res = await searchIconifyIcons(q, {
        prefix: iconifyFilter === 'selfhst' ? 'selfhst' : undefined,
        limit: 48,
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      setIconifyLoading(false);
      if (res.ok) {
        setIconifyItems(res.items);
      } else {
        setIconifyItems([]);
        setIconifyError(res.error || t('iconBrowser.searchFailed'));
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [activeTab, activeSource?.kind, iconifyEffectiveQuery, iconifyFilter]);

  const filteredIconifyItems = useMemo(() => {
    if (iconifyFilter === 'color') {
      return iconifyItems.filter((item) => item.isMulticolor);
    }
    return iconifyItems;
  }, [iconifyItems, iconifyFilter]);

  const indexedSearchResult = useMemo(() => {
    if (!activeSource || activeSource.kind !== 'indexed') {
      return { items: [] as ThirdPartyIconItem[], totalMatched: 0 };
    }
    const sourceItems = indexedItemsMap[activeSource.id] || [];
    return searchIndexedIcons(sourceItems, searchQuery, displayLimit);
  }, [activeSource, indexedItemsMap, searchQuery, displayLimit]);

  // 添加第三方源迷你表单
  const [showAddSourceForm, setShowAddSourceForm] = useState(false);
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newSourceFormat, setNewSourceFormat] = useState<CustomIconLibraryFormat>('auto');
  const [addingSource, setAddingSource] = useState(false);
  const [addSourceError, setAddSourceError] = useState<string | null>(null);

  const handleTestAndAddSource = async () => {
    if (readOnly || !onUpdateCustomIconLibraries) return;
    if (customIconLibraries.length >= MAX_CUSTOM_ICON_LIBRARIES) {
      setAddSourceError(t('iconBrowser.maxLibraries', { max: MAX_CUSTOM_ICON_LIBRARIES }));
      return;
    }
    const normalizedUrl = normalizeIconLibraryUrl(newSourceUrl);
    if (!normalizedUrl) {
      setAddSourceError(t('iconBrowser.invalidSourceUrl'));
      return;
    }
    if (customIconLibraries.some((item) => item.url === normalizedUrl)) {
      setAddSourceError(t('iconBrowser.duplicateSource'));
      return;
    }

    const name = newSourceName.trim() || new URL(normalizedUrl).hostname;
    const tempId = `custom-${generateId()}`;
    setAddingSource(true);
    setAddSourceError(null);

    const testResult = await fetchIconLibraryItems(
      { id: tempId, name, url: normalizedUrl, format: newSourceFormat },
      { forceRefresh: true }
    );

    setAddingSource(false);
    if (!testResult.ok) {
      setAddSourceError(testResult.error || t('iconBrowser.testFailed'));
      return;
    }

    const nextSource: CustomIconLibrarySource = {
      id: tempId,
      name: name.slice(0, 40),
      url: normalizedUrl,
      format: newSourceFormat,
      enabled: true,
      createdAt: Date.now()
    };

    onUpdateCustomIconLibraries([...customIconLibraries, nextSource]);
    setIndexedItemsMap((prev) => ({ ...prev, [tempId]: testResult.items }));
    setActiveSourceId(tempId);
    setShowAddSourceForm(false);
    setNewSourceName('');
    setNewSourceUrl('');
    setNewSourceFormat('auto');
    setAddSourceError(null);
    notify(t('iconBrowser.sourceAdded', { name: nextSource.name, total: testResult.total }), 'success');
  };

  // 我的图标收藏 / 取消收藏
  const customIconUrlSet = useMemo(() => new Set(customIcons.map((item) => item.url)), [customIcons]);

  const handleToggleFavoriteIcon = (name: string, url: string, tags?: string[]) => {
    if (readOnly || !onUpdateCustomIcons) return;
    if (customIconUrlSet.has(url)) {
      onUpdateCustomIcons(customIcons.filter((item) => item.url !== url));
      return;
    }
    const check = canAddCustomIcon(customIcons, url);
    if (!check.ok) {
      notify(check.error || t('linkModal.cannotFavoriteIcon'), 'warning');
      return;
    }
    const newItem: CustomIconItem = {
      id: generateId(),
      name: (name || t('linkModal.defaultIconName')).slice(0, 48),
      url,
      ...(tags && tags.length > 0 ? { tags: tags.slice(0, 6) } : {}),
      createdAt: Date.now()
    };
    onUpdateCustomIcons([newItem, ...customIcons]);
    notify(t('linkModal.favoritedIcon', { name: newItem.name }), 'success');
  };

  // 我的图标 Tab 状态
  const [myIconsQuery, setMyIconsQuery] = useState('');
  const [showAddCustomForm, setShowAddCustomForm] = useState(false);
  const [customInputName, setCustomInputName] = useState('');
  const [customInputValue, setCustomInputValue] = useState('');
  const [customInputTags, setCustomInputTags] = useState('');
  const [uploadingCustomIcons, setUploadingCustomIcons] = useState(false);
  const customFileInputRef = useRef<HTMLInputElement>(null);

  const filteredCustomIcons = useMemo(() => {
    const q = myIconsQuery.trim().toLowerCase();
    if (!q) return customIcons;
    return customIcons.filter((item) => {
      if (item.name.toLowerCase().includes(q)) return true;
      return Boolean(item.tags?.some((tag) => tag.toLowerCase().includes(q)));
    });
  }, [customIcons, myIconsQuery]);

  const resolvedCustomInputPreview = useMemo(
    () => resolveCustomIconInputUrl(customInputValue),
    [customInputValue]
  );

  const handleUploadCustomIcons = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files: File[] = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length === 0 || readOnly || !onUpdateCustomIcons) return;

    setUploadingCustomIcons(true);
    let workingList = [...customIcons];
    let addedCount = 0;
    let firstError = '';
    let lastAddedUrl = '';

    try {
      for (const file of files) {
        try {
          const compressed = await compressIconFile(file, {
            maxDimension: 96,
            maxOutputChars: MAX_CUSTOM_ICON_DATA_URL_CHARS
          });
          const check = canAddCustomIcon(workingList, compressed.dataUrl);
          if (!check.ok) {
            if (!firstError) firstError = check.error || t('iconBrowser.cannotAddIcon');
            continue;
          }
          const baseName = file.name.replace(/\.[^.]+$/, '').trim() || t('iconBrowser.uploadedIconName');
          const newItem: CustomIconItem = {
            id: generateId(),
            name: baseName.slice(0, 48),
            url: compressed.dataUrl,
            createdAt: Date.now()
          };
          workingList = [newItem, ...workingList];
          addedCount += 1;
          lastAddedUrl = compressed.dataUrl;
        } catch (err) {
          if (!firstError) {
            firstError = err instanceof Error ? err.message : t('iconBrowser.imageProcessFailed');
          }
        }
      }

      if (addedCount > 0) {
        onUpdateCustomIcons(workingList);
        if (addedCount === 1 && lastAddedUrl) {
          onSelectIcon(lastAddedUrl);
        }
        notify(t('iconBrowser.uploadedCount', { count: addedCount }), 'success');
      }
      if (firstError) {
        notify(firstError, 'warning');
      }
    } finally {
      setUploadingCustomIcons(false);
    }
  };

  const handleSaveCustomInputIcon = () => {
    if (readOnly || !onUpdateCustomIcons) return;
    const resolved = resolveCustomIconInputUrl(customInputValue);
    const check = canAddCustomIcon(customIcons, resolved);
    if (!check.ok) {
      notify(check.error || t('iconBrowser.invalidIconInput'), 'warning');
      return;
    }

    const tags = customInputTags
      .split(/[,，\s]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);

    const newItem: CustomIconItem = {
      id: generateId(),
      name: (customInputName.trim() || t('linkModal.defaultIconName')).slice(0, 48),
      url: resolved,
      ...(tags.length > 0 ? { tags } : {}),
      createdAt: Date.now()
    };

    onUpdateCustomIcons([newItem, ...customIcons]);
    onSelectIcon(resolved);
    setCustomInputName('');
    setCustomInputValue('');
    setCustomInputTags('');
    setShowAddCustomForm(false);
    notify(t('iconBrowser.savedAndSelected', { name: newItem.name }), 'success');
  };

  const handleRemoveCustomIcon = (id: string) => {
    if (readOnly || !onUpdateCustomIcons) return;
    onUpdateCustomIcons(customIcons.filter((item) => item.id !== id));
  };

  // 文字图标 Tab 状态
  const [badgeText, setBadgeText] = useState(() => extractSuggestedBadgeText(suggestedBadgeText));
  const [badgePresetIdx, setBadgePresetIdx] = useState(0);
  const [badgeCustomBg, setBadgeCustomBg] = useState('');
  const [badgeShape, setBadgeShape] = useState<'rounded' | 'circle'>('rounded');
  const badgeEditedRef = useRef(false);

  useEffect(() => {
    if (!badgeEditedRef.current && suggestedBadgeText.trim()) {
      setBadgeText(extractSuggestedBadgeText(suggestedBadgeText));
    }
  }, [suggestedBadgeText]);

  const badgePreset = TEXT_BADGE_COLOR_PRESETS[badgePresetIdx] || TEXT_BADGE_COLOR_PRESETS[0];
  const badgeDataUrl = useMemo(
    () =>
      generateTextBadgeSvgDataUrl({
        text: badgeText,
        bgColor: badgeCustomBg || badgePreset.bgColor,
        bgColorEnd: badgeCustomBg ? badgeCustomBg : badgePreset.bgColorEnd,
        textColor: badgeCustomBg ? '#ffffff' : badgePreset.textColor,
        shape: badgeShape
      }),
    [badgeText, badgePreset, badgeCustomBg, badgeShape]
  );

  const handleApplyAndSaveBadge = () => {
    onSelectIcon(badgeDataUrl);
    if (readOnly || !onUpdateCustomIcons) return;
    if (customIconUrlSet.has(badgeDataUrl)) return;
    const check = canAddCustomIcon(customIcons, badgeDataUrl);
    if (!check.ok) {
      if (check.error) {
        notify(check.error, 'warning');
      }
      return;
    }
    const newItem: CustomIconItem = {
      id: generateId(),
      name: t('iconBrowser.textBadgePrefix', { text: badgeText.trim() || 'Nav' }).slice(0, 48),
      url: badgeDataUrl,
      tags: [t('iconBrowser.textBadgeTag')],
      createdAt: Date.now()
    };
    onUpdateCustomIcons([newItem, ...customIcons]);
    notify(t('iconBrowser.textBadgeSaved'), 'success');
  };

  const gridMaxHeightClass = compact ? 'max-h-44' : 'max-h-52';

  return (
    <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 space-y-2.5">
      {/* Top Level Tabs */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/70">
          {[
            { id: 'third-party' as const, label: t('iconBrowser.tabThirdParty') },
            { id: 'my-icons' as const, label: t('iconBrowser.tabMyIcons', { count: customIcons.length }) },
            { id: 'text-badge' as const, label: t('iconBrowser.tabTextBadge') }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'third-party' && activeSource?.kind === 'indexed' && (
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 dark:text-slate-500">
            {indexedItemsMap[activeSource.id] && (
              <span>{t('iconBrowser.totalIcons', { count: indexedItemsMap[activeSource.id].length })}</span>
            )}
            <button
              type="button"
              onClick={() => void loadIndexedSource(activeSource, true)}
              disabled={indexedLoadingId === activeSource.id}
              title={t('iconBrowser.refreshIndex')}
              className="p-1 rounded hover:bg-slate-200/70 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 disabled:opacity-40"
            >
              <RefreshCw size={12} className={indexedLoadingId === activeSource.id ? 'animate-spin' : ''} />
            </button>
          </div>
        )}
      </div>

      {/* Tab 1: Third-Party Icon Libraries */}
      {activeTab === 'third-party' && (
        <div className="space-y-2">
          {/* Source Selector Pills */}
          <div className="flex items-center gap-1 flex-wrap">
            {enabledSources.map((src) => {
              const isActive = activeSource?.id === src.id;
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setActiveSourceId(src.id)}
                  title={src.name}
                  className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors border ${
                    isActive
                      ? 'bg-accent text-white border-accent'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-accent/50'
                  }`}
                >
                  {src.shortName}
                </button>
              );
            })}

            {!readOnly && onUpdateCustomIconLibraries && (
              <button
                type="button"
                onClick={() => {
                  setShowAddSourceForm((prev) => !prev);
                  setAddSourceError(null);
                }}
                className={`inline-flex items-center gap-0.5 px-2 py-1 rounded-md text-[11px] font-medium border border-dashed transition-colors ${
                  showAddSourceForm
                    ? 'border-accent text-accent bg-accent/10'
                    : 'border-slate-300 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50'
                }`}
              >
                <Plus size={11} />
                <span>{t('iconBrowser.addSource')}</span>
              </button>
            )}
          </div>

          {/* Inline Add Third-Party Source Form */}
          {showAddSourceForm && !readOnly && onUpdateCustomIconLibraries && (
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>{t('iconBrowser.addSourceHeader')}</span>
                <button
                  type="button"
                  onClick={() => setShowAddSourceForm(false)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X size={13} />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <input
                  type="text"
                  value={newSourceName}
                  onChange={(e) => setNewSourceName(e.target.value)}
                  onKeyDown={BLOCK_FORM_ENTER}
                  placeholder={t('iconBrowser.sourceNamePlaceholder')}
                  maxLength={40}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
                />
                <select
                  value={newSourceFormat}
                  onChange={(e) => setNewSourceFormat(e.target.value as CustomIconLibraryFormat)}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-accent"
                >
                  <option value="auto">{t('iconBrowser.formatAuto')}</option>
                  <option value="hd-icons">{t('iconBrowser.formatHdIcons')}</option>
                  <option value="selfhst">{t('iconBrowser.formatSelfhst')}</option>
                  <option value="dashboard-icons">Dashboard Icons</option>
                  <option value="simple-list">{t('iconBrowser.formatSimpleList')}</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleTestAndAddSource()}
                  disabled={addingSource || !newSourceUrl.trim()}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90 disabled:opacity-40"
                >
                  {addingSource && <Loader2 size={12} className="animate-spin" />}
                  <span>{addingSource ? t('iconBrowser.verifying') : t('iconBrowser.testAndAdd')}</span>
                </button>
              </div>
              <input
                type="text"
                value={newSourceUrl}
                onChange={(e) => setNewSourceUrl(e.target.value)}
                onKeyDown={BLOCK_FORM_ENTER}
                placeholder={t('iconBrowser.sourceUrlPlaceholder')}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
              />
              {addSourceError && (
                <div className="text-[11px] text-amber-600 dark:text-amber-400">{addSourceError}</div>
              )}
            </div>
          )}

          {enabledSources.length === 0 ? (
            <div className="py-5 text-center text-xs text-slate-400 dark:text-slate-500">
              {t('iconBrowser.noEnabledLibraries')}
            </div>
          ) : (
            <>
              {/* Search Box */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      userEditedSearchRef.current = true;
                      setSearchQuery(e.target.value);
                    }}
                    onKeyDown={BLOCK_FORM_ENTER}
                    placeholder={t('iconBrowser.searchPlaceholder')}
                    className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        userEditedSearchRef.current = true;
                        setSearchQuery('');
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      aria-label={t('iconBrowser.clearSearchAria')}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                {activeSource?.kind === 'iconify' && (
                  <div className="flex items-center gap-1 shrink-0">
                    {[
                      { key: 'all', label: t('iconBrowser.filterAll') },
                      { key: 'selfhst', label: t('iconBrowser.filterSelfhst') },
                      { key: 'color', label: t('iconBrowser.filterColor') }
                    ].map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setIconifyFilter(tab.key as 'all' | 'selfhst' | 'color')}
                        className={`px-2 py-1 rounded-md text-[10px] font-medium transition-colors ${
                          iconifyFilter === tab.key
                            ? 'bg-accent text-white'
                            : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Quick Tags & Iconify Color Swatches */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1 flex-wrap">
                  {ICON_LIBRARY_QUICK_TAGS.map((tag) => (
                    <button
                      key={tag.query}
                      type="button"
                      onClick={() => {
                        userEditedSearchRef.current = true;
                        setSearchQuery(tag.query);
                      }}
                      className={`px-2 py-0.5 rounded-md text-[10px] transition-colors ${
                        searchQuery.trim().toLowerCase() === tag.query
                          ? 'bg-accent/15 text-accent font-semibold'
                          : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700 hover:text-accent'
                      }`}
                    >
                      {t(`iconBrowser.quickTag.${tag.query}`)}
                    </button>
                  ))}
                </div>

                {activeSource?.kind === 'iconify' && (
                  <div className="flex items-center gap-1 shrink-0" title={t('iconBrowser.monoColorTitle')}>
                    <button
                      type="button"
                      onClick={() => setIconifyColor('')}
                      className={`px-1.5 py-0.5 rounded text-[10px] border ${
                        !iconifyColor
                          ? 'border-accent text-accent bg-accent/10 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 text-slate-400'
                      }`}
                    >
                      {t('iconBrowser.defaultColor')}
                    </button>
                    {['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#f43f5e', '#ffffff'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setIconifyColor(hex)}
                        className={`w-3.5 h-3.5 rounded-full border ${
                          iconifyColor === hex ? 'ring-2 ring-accent ring-offset-1' : 'border-slate-300 dark:border-slate-600'
                        }`}
                        style={{ backgroundColor: hex }}
                        aria-label={t('iconBrowser.pickMonoColorAria', { hex })}
                      />
                    ))}
                  </div>
                )}
              </div>

              {showIconifyAliasHint && (
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {t('iconBrowser.iconifyQueried', { query: iconifyEffectiveQuery })}
                </div>
              )}

              {/* Results Area */}
              {activeSource?.kind === 'indexed' ? (
                indexedLoadingId === activeSource.id && !indexedItemsMap[activeSource.id] ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 size={14} className="animate-spin" />
                    <span>{t('iconBrowser.loadingIndex', { name: activeSource.shortName })}</span>
                  </div>
                ) : indexedErrorMap[activeSource.id] ? (
                  <div className="py-4 text-center space-y-2">
                    <div className="text-xs text-amber-600 dark:text-amber-400">
                      {indexedErrorMap[activeSource.id]}
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadIndexedSource(activeSource, true)}
                      className="px-3 py-1 rounded-md text-[11px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent"
                    >
                      {t('iconBrowser.retryLoad')}
                    </button>
                  </div>
                ) : indexedSearchResult.items.length === 0 ? (
                  <div className="py-5 text-center text-[11px] text-slate-400 dark:text-slate-500">
                    {t('iconBrowser.noMatchesInSource', { name: activeSource.shortName })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className={`grid grid-cols-6 gap-1.5 ${gridMaxHeightClass} overflow-y-auto pr-0.5`}>
                      {indexedSearchResult.items.map((item) => {
                        const isSelected = selectedIcon === item.url;
                        const isSaved = customIconUrlSet.has(item.url);
                        return (
                          <div
                            key={`${item.sourceId}-${item.url}`}
                            className={`group relative rounded-lg border transition-all ${
                              isSelected
                                ? 'border-accent bg-accent/10 ring-1 ring-accent'
                                : 'border-slate-200/70 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 hover:border-accent/50'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => onSelectIcon(item.url)}
                              title={`${item.name} (${item.sourceName})`}
                              className="w-full p-2 flex flex-col items-center justify-center gap-1"
                            >
                              <img
                                src={item.url}
                                alt={item.name}
                                loading="lazy"
                                decoding="async"
                                crossOrigin={isCorsSafeIconUrl(item.url) ? 'anonymous' : undefined}
                                className="w-6 h-6 object-contain"
                              />
                              <span className="text-[9px] text-slate-500 dark:text-slate-400 truncate w-full text-center">
                                {item.name}
                              </span>
                            </button>
                            {!readOnly && onUpdateCustomIcons && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleFavoriteIcon(item.name, item.url, item.tags);
                                }}
                                title={isSaved ? t('iconBrowser.removeFavoriteTitle') : t('linkModal.saveToMyIcons')}
                                className={`absolute top-0.5 right-0.5 p-0.5 rounded transition-opacity ${
                                  isSaved
                                    ? 'opacity-100 text-amber-500'
                                    : 'opacity-0 group-hover:opacity-100 text-slate-400 hover:text-amber-500 bg-white/80 dark:bg-slate-900/80'
                                }`}
                              >
                                <Star size={10} className={isSaved ? 'fill-current' : ''} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {indexedSearchResult.totalMatched > indexedSearchResult.items.length && (
                      <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                        <span>
                          {t('iconBrowser.showingCount', { shown: indexedSearchResult.items.length, total: indexedSearchResult.totalMatched })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDisplayLimit((prev) => prev + 60)}
                          className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-accent hover:border-accent"
                        >
                          {t('iconBrowser.loadMore')}
                        </button>
                      </div>
                    )}
                  </div>
                )
              ) : (
                // Iconify 结果
                iconifyLoading ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                    <Loader2 size={14} className="animate-spin" />
                    <span>{t('iconBrowser.searchingIconify')}</span>
                  </div>
                ) : iconifyError ? (
                  <div className="py-4 text-center text-xs text-amber-600 dark:text-amber-400">
                    {iconifyError}
                  </div>
                ) : !iconifyEffectiveQuery ? (
                  <div className="py-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
                    {t('iconBrowser.iconifyEmptyPrompt')}
                  </div>
                ) : filteredIconifyItems.length === 0 ? (
                  <div className="py-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
                    {t('iconBrowser.iconifyNoResults')}
                  </div>
                ) : (
                  <div className={`grid grid-cols-6 gap-1.5 ${gridMaxHeightClass} overflow-y-auto pr-0.5`}>
                    {filteredIconifyItems.map((item) => {
                      const targetUrl = buildIconifySvgUrl(item.id, item.isMulticolor ? undefined : iconifyColor);
                      const isSelected = selectedIcon === targetUrl;
                      const isSaved = customIconUrlSet.has(targetUrl);
                      return (
                        <div
                          key={item.id}
                          className={`group relative rounded-lg border transition-all ${
                            isSelected
                              ? 'border-accent bg-accent/10 ring-1 ring-accent'
                              : 'border-slate-200/70 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 hover:border-accent/50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectIcon(targetUrl)}
                            title={`${item.id} (${item.collectionName})`}
                            className="w-full p-2 flex flex-col items-center justify-center gap-1"
                          >
                            <img
                              src={targetUrl}
                              alt={item.name}
                              loading="lazy"
                              decoding="async"
                              crossOrigin="anonymous"
                              className={`w-6 h-6 object-contain ${
                                !item.isMulticolor && !iconifyColor ? 'dark:invert' : ''
                              }`}
                            />
                            <span className="text-[9px] text-slate-500 dark:text-slate-400 truncate w-full text-center">
                              {item.name}
                            </span>
                          </button>
                          {!readOnly && onUpdateCustomIcons && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleFavoriteIcon(item.name, targetUrl, [item.prefix]);
                              }}
                              title={isSaved ? t('iconBrowser.removeFavoriteTitle') : t('linkModal.saveToMyIcons')}
                              className={`absolute top-0.5 right-0.5 p-0.5 rounded transition-opacity ${
                                isSaved
                                  ? 'opacity-100 text-amber-500'
                                  : 'opacity-0 group-hover:opacity-100 text-slate-400 hover:text-amber-500 bg-white/80 dark:bg-slate-900/80'
                              }`}
                            >
                              <Star size={10} className={isSaved ? 'fill-current' : ''} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </>
          )}
        </div>
      )}

      {/* Tab 2: My Custom Icons */}
      {activeTab === 'my-icons' && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[140px]">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={myIconsQuery}
                onChange={(e) => setMyIconsQuery(e.target.value)}
                onKeyDown={BLOCK_FORM_ENTER}
                placeholder={t('iconBrowser.filterMyIconsPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
              />
            </div>

            {!readOnly && onUpdateCustomIcons && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => customFileInputRef.current?.click()}
                  disabled={uploadingCustomIcons}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-accent disabled:opacity-50"
                >
                  {uploadingCustomIcons ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                  <span>{t('iconBrowser.uploadImage')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddCustomForm((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors ${
                    showAddCustomForm
                      ? 'bg-accent text-white border-accent'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-accent'
                  }`}
                >
                  <Plus size={12} />
                  <span>{t('iconBrowser.urlOrIconify')}</span>
                </button>
                <input
                  ref={customFileInputRef}
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.svg,.ico,.gif,image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,image/gif"
                  onChange={handleUploadCustomIcons}
                  className="hidden"
                />
              </div>
            )}
          </div>

          {showAddCustomForm && !readOnly && onUpdateCustomIcons && (
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center shrink-0 overflow-hidden p-1">
                  {resolvedCustomInputPreview ? (
                    <img
                      src={resolvedCustomInputPreview}
                      alt={t('iconBrowser.preview')}
                      crossOrigin={isCorsSafeIconUrl(resolvedCustomInputPreview) ? 'anonymous' : undefined}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] text-slate-400">{t('iconBrowser.preview')}</span>
                  )}
                </div>
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-1.5 min-w-0">
                  <input
                    type="text"
                    value={customInputName}
                    onChange={(e) => setCustomInputName(e.target.value)}
                    onKeyDown={BLOCK_FORM_ENTER}
                    placeholder={t('iconBrowser.customNamePlaceholder')}
                    maxLength={48}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    value={customInputTags}
                    onChange={(e) => setCustomInputTags(e.target.value)}
                    onKeyDown={BLOCK_FORM_ENTER}
                    placeholder={t('iconBrowser.customTagsPlaceholder')}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
                  />
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customInputValue}
                  onChange={(e) => setCustomInputValue(e.target.value)}
                  onKeyDown={BLOCK_FORM_ENTER}
                  placeholder={t('iconBrowser.customValuePlaceholder')}
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
                />
                <button
                  type="button"
                  onClick={handleSaveCustomInputIcon}
                  disabled={!resolvedCustomInputPreview}
                  className="px-3 py-1.5 rounded-lg bg-accent text-white text-xs font-semibold hover:opacity-90 disabled:opacity-40 shrink-0"
                >
                  {t('iconBrowser.saveAndUse')}
                </button>
              </div>
            </div>
          )}

          {filteredCustomIcons.length === 0 ? (
            <div className="py-5 text-center text-[11px] text-slate-400 dark:text-slate-500">
              {customIcons.length === 0
                ? t('iconBrowser.myIconsEmpty')
                : t('iconBrowser.myIconsNoMatch')}
            </div>
          ) : (
            <div className={`grid grid-cols-6 gap-1.5 ${gridMaxHeightClass} overflow-y-auto pr-0.5`}>
              {filteredCustomIcons.map((item) => {
                const isSelected = selectedIcon === item.url;
                return (
                  <div
                    key={item.id}
                    className={`group relative rounded-lg border transition-all ${
                      isSelected
                        ? 'border-accent bg-accent/10 ring-1 ring-accent'
                        : 'border-slate-200/70 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 hover:border-accent/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectIcon(item.url)}
                      title={item.tags?.length ? `${item.name} · ${item.tags.join(', ')}` : item.name}
                      className="w-full p-2 flex flex-col items-center justify-center gap-1"
                    >
                      <img
                        src={item.url}
                        alt={item.name}
                        loading="lazy"
                        decoding="async"
                        crossOrigin={isCorsSafeIconUrl(item.url) ? 'anonymous' : undefined}
                        className="w-6 h-6 object-contain"
                      />
                      <span className="text-[9px] text-slate-500 dark:text-slate-400 truncate w-full text-center">
                        {item.name}
                      </span>
                    </button>
                    {!readOnly && onUpdateCustomIcons && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveCustomIcon(item.id);
                        }}
                        title={t('iconBrowser.deleteFromMyIcons')}
                        className="opacity-0 group-hover:opacity-100 absolute top-0.5 right-0.5 p-0.5 rounded bg-white/85 dark:bg-slate-900/85 text-slate-400 hover:text-red-500 transition-opacity"
                      >
                        <X size={10} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Text Badge Generator */}
      {activeTab === 'text-badge' && (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center shrink-0 p-1">
              <img src={badgeDataUrl} alt={t('iconBrowser.textPreviewAlt')} className="w-full h-full object-contain" />
            </div>

            <div className="flex-1 space-y-2 min-w-0">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <TypeIcon size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={badgeText}
                    maxLength={4}
                    onChange={(e) => {
                      badgeEditedRef.current = true;
                      setBadgeText(e.target.value);
                    }}
                    onKeyDown={BLOCK_FORM_ENTER}
                    placeholder={t('iconBrowser.textBadgePlaceholder')}
                    className="w-full pl-7 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 outline-none focus:border-accent"
                  />
                </div>

                <div className="inline-flex p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700">
                  {[
                    { value: 'rounded' as const, label: t('iconBrowser.shapeRounded') },
                    { value: 'circle' as const, label: t('iconBrowser.shapeCircle') }
                  ].map((shape) => (
                    <button
                      key={shape.value}
                      type="button"
                      onClick={() => setBadgeShape(shape.value)}
                      className={`px-2 py-1 rounded-md text-[10px] font-medium transition-colors ${
                        badgeShape === shape.value
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {shape.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {TEXT_BADGE_COLOR_PRESETS.map((preset, idx) => {
                  const presetLabel = t(`settings.icons.badgeColor.${preset.id}`);
                  return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setBadgePresetIdx(idx);
                      setBadgeCustomBg('');
                    }}
                    title={presetLabel}
                    className={`w-5 h-5 rounded-md border transition-transform ${
                      !badgeCustomBg && badgePresetIdx === idx
                        ? 'ring-2 ring-accent ring-offset-1 scale-105'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                    style={{
                      background: `linear-gradient(135deg, ${preset.bgColor}, ${preset.bgColorEnd})`
                    }}
                    aria-label={t('iconBrowser.presetColorAria', { name: presetLabel })}
                  />
                  );
                })}
                <label className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 ml-1 cursor-pointer">
                  <input
                    type="color"
                    value={badgeCustomBg || badgePreset.bgColor}
                    onChange={(e) => setBadgeCustomBg(e.target.value)}
                    className="w-5 h-5 rounded border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer"
                    aria-label={t('iconBrowser.customBgAria')}
                  />
                  <span>{t('iconBrowser.customBg')}</span>
                </label>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => onSelectIcon(badgeDataUrl)}
              className="px-3 py-1.5 rounded-lg text-[11px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-accent"
            >
              {t('iconBrowser.useDirectly')}
            </button>
            {!readOnly && onUpdateCustomIcons && (
              <button
                type="button"
                onClick={handleApplyAndSaveBadge}
                className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-accent text-white hover:opacity-90"
              >
                {t('iconBrowser.useAndSave')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default IconLibraryBrowser;
