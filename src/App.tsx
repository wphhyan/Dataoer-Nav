import { dayKey, parseDates, SERVICE_KEY, serviceRows } from './utils/services';
import { parseSmartQuery, smartResults } from './utils/smartNavigation';
import { captureCategory, LAST_CAPTURE_CATEGORY } from './utils/capture';
import { paletteFor } from './utils/appearance';
import React, { useMemo, useEffect, useState, useRef, lazy, Suspense, useCallback, useDeferredValue } from 'react';
import { useMobileGestures } from './hooks/useMobileGestures';
import { Upload, Plus, ArrowUp } from 'lucide-react';
import { LinkItem, Category, SiteSettings, CustomIconItem, CustomIconLibrarySource } from './types';

// Lazy load modal components for better code splitting
const LinkModal = lazy(() => import('./components/modals/LinkModal'));
const CategoryManagerModal = lazy(() => import('./components/modals/CategoryManagerModal'));
const ServicesModal = lazy(() => import('./components/modals/ServicesModal'));
const SmartNavigation = lazy(() => import('./components/modals/SmartNavigation'));
const BookmarkOrganizerModal = lazy(() => import('./components/modals/BookmarkOrganizerModal'));
const ImportModal = lazy(() => import('./components/modals/ImportModal'));
const ExportModal = lazy(() => import('./components/modals/ExportModal'));
const SettingsModal = lazy(() => import('./components/modals/SettingsModal'));
const SearchConfigModal = lazy(() => import('./components/modals/SearchConfigModal'));
const SyncConflictModal = lazy(() => import('./components/modals/SyncConflictModal'));
const CommandPalette = lazy(() => import('./components/modals/CommandPalette'));
const AIBatchOrganizeModal = lazy(() => import('./components/modals/AIBatchOrganizeModal'));
const WelcomeWizard = lazy(() => import('./components/modals/WelcomeWizard'));
const HelpModal = lazy(() => import('./components/modals/HelpModal'));
const WidgetsBar = lazy(() => import('./components/layout/WidgetsBar'));

// Eagerly load frequently used components
import ContextMenu from './components/layout/ContextMenu';
import Sidebar from './components/layout/Sidebar';
import MainHeader from './components/layout/MainHeader';
import LinkSections from './components/layout/LinkSections';
import AtmosphereBackground from './components/layout/AtmosphereBackground';
import SyncStatusIndicator from './components/ui/SyncStatusIndicator';
import UnlockScreen from './components/ui/UnlockScreen';
import { useDialog } from './components/ui/DialogProvider';

import {
  useDataStore,
  useTheme,
  useSearch,
  useModals,
  useContextMenu,
  useBatchEdit,
  useSorting,
  useConfig,
  useSidebar,
  useWebmasterAuth,
  usePrivateVault,
  useCloudSync,
  useHealthCheck,
  useGlobalShortcuts,
  usePaletteCommands,
  usePageFileDrop
} from './hooks';

import {
  ACTIVE_ROUTE_MODE_KEY,
  ACTIVE_WORKSPACE_KEY,
  GITHUB_REPO_URL,
  ONBOARDING_DONE_KEY,
  PRIVATE_CATEGORY_ID,
  RECENT_LINKS_KEY, LAST_VISITS_KEY, VISIT_COUNTS_KEY
} from './utils/constants';
import { SortPreset } from './utils/sorting';
import { getCategoryScopeIds, getChildCategories, groupLinksBySubcategory, isTopLevelCategory } from './utils/categoryTree';
import { collectAvailableRouteNames, resolveEffectiveRouteName } from './utils/linkRoutes';
import { buildStreamSections, collectStreamVisualLinkIds } from './utils/streamLayout';
import { createStreamAnchorStore } from './utils/streamAnchorStore';
import { applyContentMaxWidthCssVar } from './utils/pageWidth';
import { safeGetJsonStorage, safeGetStorage, safeSetStorage, safeSetJsonStorage } from './utils/storage';
import { isSafeBookmarkIconUrl, normalizeSafeHttpUrl } from './utils/urlSafety';
import { collectAllTags, filterLinksByTags } from './utils/tags';
import { ensurePinyinLoaded, searchLinks, parseSearchQuery, queryNeedsPinyin } from './utils/search';
import { extractUrlsFromText } from './utils/batchUrls';
import { isProblemHealthState } from './utils/healthCheck';
import { LinkOrganizeSuggestion, applyOrganizeSuggestions } from './utils/aiOrganize';
import { translate, useI18n } from './i18n';

const NOOP = () => {};

function App() {
  const { t } = useI18n();
  // === Core Data & Dialog ===
  const {
    links,
    categories,
    updateData,
    addLink,
    addLinks,
    updateLink, togglePin,
    trashLinks,
    applyOrganizerLinks,
    recycleBin,
    restoreRecycleEntries,
    deleteRecycleEntry,
    emptyRecycleBin,
    reorderLinks,
    moveLinkToEdge,
    sortCategoryLinks,
    reorderPinnedLinks,
    movePinnedLinkToEdge,
    deleteCategory: deleteCategoryStore,
    deleteCategories: deleteCategoriesStore,
    importData,
    isLoaded,
    hasPersistedData,
    hydratedSyncBase,
    markBookmarkSyncBase
  } = useDataStore();
  const { notify, confirm } = useDialog();
  const {
    results: healthResults,
    isChecking: isHealthChecking,
    progress: healthProgress,
    lastError: healthError,
    runCheck: runHealthCheck,
    toggleIgnore: toggleHealthIgnore,
    isIgnored: isHealthIgnored, ignoredIds,
    clearResults: clearHealthResults
  } = useHealthCheck();
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagFilterMode, setTagFilterMode] = useState<'and' | 'or'>('and');
  const [pinyinReady, setPinyinReady] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [commandPaletteStartHelp, setCommandPaletteStartHelp] = useState(false);
  const [smartBatch, setSmartBatch] = useState<Set<string> | null>(null);
  const [aiBatchOpen, setAiBatchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [onboardingDone, setOnboardingDone] = useState(() => safeGetStorage(ONBOARDING_DONE_KEY) === '1');
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState(() => safeGetStorage(ACTIVE_WORKSPACE_KEY) || 'all');
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);

  // === Theme, Sidebar, Config, Search, Modals ===
  const { themeMode, darkMode, setThemeAndApply } = useTheme();
  const {
    sidebarOpen,
    setSidebarOpen,
    isSidebarCollapsed,
    sidebarWidthClass,
    selectedCategory,
    setSelectedCategory,
    openSidebar,
    toggleSidebarCollapsed,
    handleCategoryClick,
    selectAll
  } = useSidebar();
  const {
    aiConfig,
    saveAIConfig,
    restoreAIConfig,
    restoreSiteSettings,
    siteSettings,
    updateSiteSettings,
    handleViewModeChange,
    navTitleText,
    navTitleShort
  } = useConfig();
  const [previewSiteSettings, setPreviewSiteSettings] = useState<Partial<SiteSettings> | null>(null);

  const effectiveSiteSettings = useMemo<SiteSettings>(() => {
    if (!previewSiteSettings) return siteSettings;
    return {
      ...siteSettings,
      ...(previewSiteSettings.mobileColumns !== undefined ? { mobileColumns: previewSiteSettings.mobileColumns } : {}),
      ...(previewSiteSettings.cardStyle !== undefined ? { cardStyle: previewSiteSettings.cardStyle } : {}),
      ...(previewSiteSettings.accentColor !== undefined ? { accentColor: previewSiteSettings.accentColor } : {}),
      ...(previewSiteSettings.grayScale !== undefined ? { grayScale: previewSiteSettings.grayScale } : {}),
      ...(previewSiteSettings.backgroundImage !== undefined ? { backgroundImage: previewSiteSettings.backgroundImage } : {}),
      ...(previewSiteSettings.backgroundImageEnabled !== undefined ? { backgroundImageEnabled: previewSiteSettings.backgroundImageEnabled } : {}),
      ...(previewSiteSettings.backgroundBlur !== undefined ? { backgroundBlur: previewSiteSettings.backgroundBlur } : {}),
      ...(previewSiteSettings.backgroundMaskLight !== undefined ? { backgroundMaskLight: previewSiteSettings.backgroundMaskLight } : {}),
      ...(previewSiteSettings.backgroundMaskDark !== undefined ? { backgroundMaskDark: previewSiteSettings.backgroundMaskDark } : {}),
      ...(previewSiteSettings.showGreeting !== undefined ? { showGreeting: previewSiteSettings.showGreeting } : {}),
      ...(previewSiteSettings.showClock !== undefined ? { showClock: previewSiteSettings.showClock } : {}),
      ...(previewSiteSettings.showClockSeconds !== undefined ? { showClockSeconds: previewSiteSettings.showClockSeconds } : {}),
      ...(previewSiteSettings.showHitokoto !== undefined ? { showHitokoto: previewSiteSettings.showHitokoto } : {}),
      ...(previewSiteSettings.showTags !== undefined ? { showTags: previewSiteSettings.showTags } : {}),
      ...(previewSiteSettings.contentMaxWidth !== undefined ? { contentMaxWidth: previewSiteSettings.contentMaxWidth } : {}),
    };
  }, [siteSettings, previewSiteSettings]);

  const showTags = effectiveSiteSettings.showTags === true;
  useEffect(() => {
    if (!showTags) setSelectedTags([]);
  }, [showTags]);

  const handleContentWidthChange = useCallback((contentMaxWidth: number) => {
    updateSiteSettings({ contentMaxWidth });
  }, [updateSiteSettings]);

  const navigationLayout = siteSettings.navigationLayout ?? 'stream';
  const isStreamMode = navigationLayout === 'stream';
  const [streamAnchorStore] = useState(() => createStreamAnchorStore('all'));
  const [scrollRequest, setScrollRequest] = useState<{ targetId: string; nonce: number } | null>(null);
  const scrollNonceRef = useRef(0);
  const [collapsedStreamKeys, setCollapsedStreamKeys] = useState<Set<string>>(() => new Set());

  const requestStreamScroll = useCallback((targetId: string) => {
    scrollNonceRef.current += 1;
    setScrollRequest({ targetId, nonce: scrollNonceRef.current });
  }, []);
  const {
    searchQuery,
    setSearchQuery,
    searchMode,
    externalSearchSources,
    selectedSearchSource,
    isMobileSearchOpen,
    handleSearchModeChange,
    handleSearchSourceSelect,
    handleExternalSearch,
    saveSearchConfig,
    restoreSearchConfig,
    toggleMobileSearch
  } = useSearch();
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const resultSearchQuery = searchQuery.trim() && deferredSearchQuery.trim() ? deferredSearchQuery : searchQuery;
  const parsedSearch = useMemo(() => parseSearchQuery(resultSearchQuery), [resultSearchQuery]);
  const {
    isModalOpen,
    editingLink,
    setEditingLink,
    prefillLink,
    setPrefillLink,
    openAddLinkModal,
    openEditLinkModal,
    closeLinkModal,
    isCatManagerOpen,
    setIsCatManagerOpen,
    isImportModalOpen,
    setIsImportModalOpen,
    isExportModalOpen,
    setIsExportModalOpen,
    isSettingsModalOpen,
    setIsSettingsModalOpen,
    isSearchConfigModalOpen,
    setIsSearchConfigModalOpen
  } = useModals();

  // === Webmaster Auth & Read-Only Guard ===
  const {
    remoteAuth,
    setRemoteSiteMode,
    webmasterUnlocked,
    setWebmasterUnlockedPersist,
    refreshRemoteAuth,
    isReadOnly,
    canRevealHidden,
    ensureEditable
  } = useWebmasterAuth({ isLoaded, notify });

  // === Private Vault ===
  const {
    privateVaultCipher,
    isPrivateUnlocked,
    useSeparatePrivacyPassword,
    privacyGroupEnabled,
    privacyAutoUnlockEnabled,
    isPrivateModalOpen,
    editingPrivateLink,
    prefillPrivateLink,
    privateCategories,
    privateLinks,
    isPrivateView,
    displayedPrivateLinks,
    privateCount,
    privateUnlockHint,
    privateUnlockSubHint,
    applyRemotePrivateVault,
    handleUnlockPrivateVault,
    handleMigratePrivacyMode,
    closePrivateModal,
    openPrivateAddModal,
    openPrivateEditModal,
    handlePrivateAddLink,
    handlePrivateEditLink,
    handlePrivateDeleteLink,
    handleTogglePrivacyGroup,
    handleTogglePrivacyAutoUnlock,
    handleSelectPrivate
  } = usePrivateVault({
    selectedCategory,
    setSelectedCategory,
    setSidebarOpen,
    searchQuery: parsedSearch,
    pinyinReady,
    showTags,
    ensureEditable,
    notify,
    confirm
  });

  // === Computed: Visible Links & Categories ===
  const hiddenCategoryIds = useMemo(() => {
    // 隐藏需要穿透父子：父分类隐藏时，其子分类同样视为隐藏（否则访客能通过子分类看到本该藏起来的内容）
    const ids = new Set<string>();
    categories.forEach(cat => {
      if (!cat.hidden) return;
      ids.add(cat.id);
      getChildCategories(categories, cat.id).forEach(child => ids.add(child.id));
    });
    return ids;
  }, [categories]);

  const allVisibleCategories = useMemo(() => {
    return canRevealHidden ? categories : categories.filter(c => !hiddenCategoryIds.has(c.id));
  }, [categories, canRevealHidden, hiddenCategoryIds]);

  const allVisibleLinks = useMemo(() => {
    if (canRevealHidden) return links;
    return links.filter(l => !l.hidden && !hiddenCategoryIds.has(l.categoryId));
  }, [links, canRevealHidden, hiddenCategoryIds]);

  const trackableRecentIds = useMemo(() => {
    if (!isLoaded) return null;
    return new Set(
      links
        .filter(l => l.categoryId !== PRIVATE_CATEGORY_ID && !l.hidden && !hiddenCategoryIds.has(l.categoryId))
        .map(l => l.id)
    );
  }, [isLoaded, links, hiddenCategoryIds]);

  const workspaces = siteSettings.workspaces || [];
  const activeWorkspace = useMemo(
    () => workspaces.find(workspace => workspace.id === activeWorkspaceId) || null,
    [workspaces, activeWorkspaceId]
  );

  useEffect(() => {
    if (activeWorkspaceId !== 'all' && !workspaces.some(workspace => workspace.id === activeWorkspaceId)) {
      setActiveWorkspaceId('all');
      safeSetStorage(ACTIVE_WORKSPACE_KEY, 'all');
    }
  }, [activeWorkspaceId, workspaces]);

  const visibleCategories = useMemo(() => {
    if (!activeWorkspace) return allVisibleCategories;
    const scope = new Set<string>();
    activeWorkspace.categoryIds.forEach(categoryId => {
      if (!allVisibleCategories.some(cat => cat.id === categoryId)) return;
      getCategoryScopeIds(allVisibleCategories, categoryId).forEach(id => scope.add(id));
    });
    return allVisibleCategories.filter(cat => scope.has(cat.id));
  }, [allVisibleCategories, activeWorkspace]);

  const visibleLinks = useMemo(() => {
    if (!activeWorkspace) return allVisibleLinks;
    const allowedCategoryIds = new Set(visibleCategories.map(cat => cat.id));
    return allVisibleLinks.filter(link => allowedCategoryIds.has(link.categoryId));
  }, [allVisibleLinks, activeWorkspace, visibleCategories]);

  useEffect(() => {
    if (canRevealHidden) return;
    if (selectedCategory === 'all' || selectedCategory === PRIVATE_CATEGORY_ID) return;
    if (hiddenCategoryIds.has(selectedCategory) || (activeWorkspace && !visibleCategories.some(cat => cat.id === selectedCategory))) {
      setSelectedCategory('all');
    }
  }, [canRevealHidden, selectedCategory, hiddenCategoryIds, activeWorkspace, visibleCategories, setSelectedCategory]);

  // === Multi-Route Network Switching ===
  const [activeRouteMode, setActiveRouteMode] = useState<string>(() => (
    safeGetStorage(ACTIVE_ROUTE_MODE_KEY) || 'auto'
  ));
  const handleRouteModeChange = useCallback((mode: string) => {
    const next = (mode || '').trim() || 'auto';
    setActiveRouteMode(next);
    safeSetStorage(ACTIVE_ROUTE_MODE_KEY, next);
  }, []);

  const currentHostname = typeof window !== 'undefined' && window.location?.hostname
    ? window.location.hostname
    : '';
  const routeRules = siteSettings.routeRules || [];
  const availableRoutes = useMemo(
    () => collectAvailableRouteNames([...visibleLinks, ...(isPrivateUnlocked ? privateLinks : [])], routeRules),
    [visibleLinks, isPrivateUnlocked, privateLinks, routeRules]
  );
  const resolvedRoute = useMemo(
    () => resolveEffectiveRouteName(activeRouteMode, currentHostname, routeRules),
    [activeRouteMode, currentHostname, routeRules]
  );

  const tagFilteredLinks = useMemo(
    () => (showTags ? filterLinksByTags(visibleLinks, selectedTags, tagFilterMode) : visibleLinks),
    [visibleLinks, selectedTags, tagFilterMode, showTags]
  );
  const availableTags = useMemo(() => (showTags ? collectAllTags(visibleLinks) : []), [visibleLinks, showTags]);

  const pinnedLinks = useMemo(() => {
    const filteredPinnedLinks = tagFilteredLinks.filter(l => l.pinned);
    return filteredPinnedLinks.slice().sort((a, b) => {
      if (a.pinnedOrder !== undefined && b.pinnedOrder !== undefined) {
        return a.pinnedOrder - b.pinnedOrder;
      }
      if (a.pinnedOrder !== undefined) return -1;
      if (b.pinnedOrder !== undefined) return 1;
      return a.createdAt - b.createdAt;
    });
  }, [tagFilteredLinks]);

  const scopedLinks = useMemo(() => {
    if (selectedCategory !== 'all' && selectedCategory !== PRIVATE_CATEGORY_ID) {
      const scopeIds = new Set(getCategoryScopeIds(categories, selectedCategory));
      return tagFilteredLinks.filter(l => scopeIds.has(l.categoryId));
    }
    return tagFilteredLinks;
  }, [tagFilteredLinks, selectedCategory, categories]);

  const [servicesOpen, setServicesOpen] = useState(false);
  const [dates, setDates] = useState(() => parseDates(safeGetJsonStorage(SERVICE_KEY, {})));
  const [today, setToday] = useState(() => dayKey());
  useEffect(() => {
    const tick = () => setToday(dayKey());
    const sync = (e: StorageEvent) => {
      if (!e.key || e.key === SERVICE_KEY) setDates(parseDates(safeGetJsonStorage(SERVICE_KEY, {})));
    };
    const timer = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    window.addEventListener('storage', sync);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', tick);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const serviceLinks = useMemo(() => isReadOnly || isPrivateView ? [] :
    visibleLinks.filter(l => trackableRecentIds?.has(l.id)), [isReadOnly, isPrivateView, visibleLinks, trackableRecentIds]);
  const services = useMemo(() => serviceRows(serviceLinks, dates, today), [serviceLinks, dates, today]);
  const [smartOpen, setSmartOpen] = useState(false);
  const smartContext = useMemo(() => ({
    categories: visibleCategories.filter(c => !hiddenCategoryIds.has(c.id) && c.id !== PRIVATE_CATEGORY_ID),
    health: healthResults,
    ignored: new Set(ignoredIds),
    pinyin: pinyinReady, includeTags: showTags
  }), [visibleCategories, hiddenCategoryIds, healthResults, ignoredIds, pinyinReady, showTags]);

  const displayedLinks = useMemo(() => {
    if (parseSmartQuery(resultSearchQuery).filters.length) {
      return smartResults(scopedLinks.filter(l => trackableRecentIds?.has(l.id)), resultSearchQuery, {
        ...smartContext,
        visits: safeGetJsonStorage(LAST_VISITS_KEY, {}) ?? {},
        counts: safeGetJsonStorage(VISIT_COUNTS_KEY, {}) ?? {}
      });
    }
    if (parsedSearch.groups.length) {
      return searchLinks(scopedLinks, parsedSearch, { pinyin: pinyinReady, includeTags: showTags });
    }

    return scopedLinks.slice().sort((a, b) => {
      const aOrder = a.order !== undefined ? a.order : a.createdAt;
      const bOrder = b.order !== undefined ? b.order : b.createdAt;
      return aOrder - bOrder;
    });
  }, [scopedLinks, parsedSearch, pinyinReady, showTags, smartContext, resultSearchQuery, trackableRecentIds]);

  const activeDisplayedLinks = isPrivateView ? displayedPrivateLinks : displayedLinks;

  const streamSections = useMemo(
    () => (isStreamMode ? buildStreamSections(visibleCategories, tagFilteredLinks) : []),
    [isStreamMode, visibleCategories, tagFilteredLinks]
  );

  const isStreamBrowsing = isStreamMode && !isPrivateView && !searchQuery.trim();

  const streamOrderedIds = useMemo(
    () => (isStreamBrowsing ? collectStreamVisualLinkIds(streamSections, collapsedStreamKeys) : []),
    [isStreamBrowsing, streamSections, collapsedStreamKeys]
  );

  const streamDisplayedLinks = useMemo(() => {
    if (!isStreamBrowsing) return [];
    const linkMap = new Map(visibleLinks.map((link) => [link.id, link]));
    return streamOrderedIds
      .map((id) => linkMap.get(id))
      .filter((item): item is LinkItem => Boolean(item));
  }, [isStreamBrowsing, visibleLinks, streamOrderedIds]);

  const visualOrderedIds = useMemo(() => {
    if (!searchQuery.trim() && selectedCategory !== 'all' && selectedCategory !== PRIVATE_CATEGORY_ID) {
      const grouped = groupLinksBySubcategory(visibleCategories, selectedCategory, displayedLinks);
      if (grouped) {
        return grouped.flatMap(group => group.links.map(link => link.id));
      }
    }
    return displayedLinks.map(link => link.id);
  }, [searchQuery, selectedCategory, visibleCategories, displayedLinks]);

  const batchDisplayedLinks = isStreamBrowsing ? streamDisplayedLinks : displayedLinks;
  const batchOrderedIds = isStreamBrowsing ? streamOrderedIds : visualOrderedIds;

  // === Guarded Mutations ===
  const updateDataForMutations = useCallback((nextLinks: LinkItem[], nextCategories: Category[]) => {
    if (!ensureEditable(translate('actions.modifyData'))) return;
    updateData(nextLinks, nextCategories);
  }, [ensureEditable, updateData]);

  const reorderLinksGuarded = useCallback((activeId: string, overId: string, targetCategory: string, visibleOrderedIds?: string[]) => {
    if (!ensureEditable(translate('actions.sort'))) return;
    reorderLinks(activeId, overId, targetCategory, visibleOrderedIds);
  }, [ensureEditable, reorderLinks]);

  const moveLinkToEdgeGuarded = useCallback((linkId: string, edge: 'top' | 'bottom', targetCategory: string, visibleOrderedIds?: string[]) => {
    if (!ensureEditable(translate('actions.sort'))) return;
    moveLinkToEdge(linkId, edge, targetCategory, visibleOrderedIds);
  }, [ensureEditable, moveLinkToEdge]);

  const sortCategoryLinksGuarded = useCallback((
    categoryId: string,
    preset: SortPreset,
    recentOrderIds: string[] = [],
    visibleOrderedIds?: string[]
  ) => {
    if (!ensureEditable(translate('actions.sort'))) return;
    sortCategoryLinks(categoryId, preset, recentOrderIds, visibleOrderedIds);
  }, [ensureEditable, sortCategoryLinks]);

  const reorderPinnedLinksGuarded = useCallback((activeId: string, overId: string) => {
    if (!ensureEditable(translate('actions.sort'))) return;
    reorderPinnedLinks(activeId, overId);
  }, [ensureEditable, reorderPinnedLinks]);

  const movePinnedLinkToEdgeGuarded = useCallback((linkId: string, edge: 'top' | 'bottom') => {
    if (!ensureEditable(translate('actions.sort'))) return;
    movePinnedLinkToEdge(linkId, edge);
  }, [ensureEditable, movePinnedLinkToEdge]);

  const handleTrashLinks = useCallback((ids: string[]) => {
    if (!ensureEditable(translate('actions.delete'))) return [];
    const entries = trashLinks(ids);
    if (entries.length === 0) return entries;
    const entryIds = entries.map(entry => entry.id);
    notify(translate('app.movedToTrash', undefined, { count: entries.length }), 'info', {
      actionLabel: translate('dataStore.undo'),
      onAction: () => {
        restoreRecycleEntries(entryIds);
      }
    });
    return entries;
  }, [ensureEditable, trashLinks, notify, restoreRecycleEntries]);

  const handleRunHealthForLinks = useCallback(async (targetLinks: LinkItem[]) => {
    if (!ensureEditable(translate('actions.checkLinks'))) return;
    const checkedCount = await runHealthCheck(targetLinks);
    if (checkedCount > 0) {
      notify(translate('health.completed', undefined, { count: checkedCount }), 'success');
    }
  }, [ensureEditable, runHealthCheck, notify]);

  const handleRunHealthCurrentView = useCallback(() => {
    void handleRunHealthForLinks(displayedLinks);
  }, [handleRunHealthForLinks, displayedLinks]);

  const handleRunHealthAll = useCallback(() => {
    void handleRunHealthForLinks(visibleLinks);
  }, [handleRunHealthForLinks, visibleLinks]);

  const handleClearHealthResults = useCallback(() => {
    clearHealthResults();
    notify(translate('health.cleared'), 'info');
  }, [clearHealthResults, notify]);

  const handleToggleTag = useCallback((tag: string) => {
    setSelectedTags(prev => {
      const key = tag.toLowerCase();
      if (prev.some(item => item.toLowerCase() === key)) {
        return prev.filter(item => item.toLowerCase() !== key);
      }
      return [...prev, tag];
    });
  }, []);

  // === Batch Edit, Context Menu, Sorting ===
  const {
    isBatchEditMode,
    selectedLinks,
    toggleBatchEditMode,
    toggleLinkSelection,
    handleBatchDelete,
    handleBatchMove,
    handleBatchPin,
    handleSelectAll
  } = useBatchEdit({
    links,
    categories,
    displayedLinks: batchDisplayedLinks,
    orderedIds: batchOrderedIds,
    selectedCategory,
    searchQuery,
    updateData: updateDataForMutations,
    onTrashLinks: handleTrashLinks
  });

  const emptySelection = useMemo(() => new Set<string>(), []);
  const effectiveIsBatchEditMode = isPrivateView ? false : isBatchEditMode;
  const effectiveSelectedLinks = isPrivateView ? emptySelection : selectedLinks;
  const effectiveSelectedLinksCount = isPrivateView ? 0 : selectedLinks.size;
  const effectiveToggleBatchEditMode = (isPrivateView || isReadOnly) ? NOOP : toggleBatchEditMode;
  const effectiveSelectAll = (isPrivateView || isReadOnly) ? NOOP : handleSelectAll;
  const effectiveBatchDelete = (isPrivateView || isReadOnly) ? NOOP : handleBatchDelete;
  const effectiveBatchPin = (isPrivateView || isReadOnly) ? NOOP : handleBatchPin;
  const effectiveBatchMove = (isPrivateView || isReadOnly) ? NOOP : handleBatchMove;
  const handleLinkSelect = useCallback((id: string, event?: React.MouseEvent) => {
    if (isPrivateView || isReadOnly) return;
    toggleLinkSelection(id, event);
  }, [isPrivateView, isReadOnly, toggleLinkSelection]);

  const {
    contextMenu,
    handleContextMenu,
    closeContextMenu,
    copyLinkToClipboard,
    openRouteFromContextMenu,
    copyRouteUrlFromContextMenu,
    editLinkFromContextMenu,
    deleteLinkFromContextMenu,
    checkHealthFromContextMenu,
    toggleHealthIgnoreFromContextMenu,
    isHealthIgnored: isContextLinkHealthIgnored,
    togglePinFromContextMenu,
    toggleHiddenFromContextMenu,
    duplicateLinkFromContextMenu,
    moveLinkFromContextMenu
  } = useContextMenu({
    links,
    categories,
    updateData: updateDataForMutations,
    onEditLink: (link) => {
      if (!ensureEditable(translate('actions.edit'))) return;
      openEditLinkModal(link);
    },
    onDeleteLink: (link) => {
      handleTrashLinks([link.id]);
    },
    onCheckHealth: (link) => {
      void handleRunHealthForLinks([link]);
    },
    onToggleHealthIgnore: (link) => {
      const wasIgnored = isHealthIgnored(link.id);
      toggleHealthIgnore(link.id);
      notify(translate(wasIgnored ? 'health.resumed' : 'health.ignored', undefined, { title: link.title }), 'info');
    },
    isHealthIgnored: (link) => isHealthIgnored(link.id),
    isBatchEditMode,
    activeRouteName: resolvedRoute.routeName
  });

  const selectedCategoryScopeIds = useMemo(
    () => (
      selectedCategory !== 'all' && selectedCategory !== PRIVATE_CATEGORY_ID
        ? getCategoryScopeIds(visibleCategories, selectedCategory)
        : undefined
    ),
    [visibleCategories, selectedCategory]
  );

  const {
    isSortingMode,
    isSortingPinned,
    isSortingCategory,
    hasCategoryChanges,
    hasPinnedChanges,
    startSorting,
    saveSorting,
    cancelSorting,
    startPinnedSorting,
    savePinnedSorting,
    cancelPinnedSorting,
    handleCategoryReorder,
    handleMoveCategoryLinkToEdge,
    handleSortCategoryByPreset,
    handlePinnedReorder,
    handleMovePinnedLinkToEdge
  } = useSorting({
    links,
    categories,
    selectedCategory,
    activeCategoryScopeIds: selectedCategoryScopeIds,
    isStreamMode,
    updateData: updateDataForMutations,
    reorderLinks: reorderLinksGuarded,
    moveLinkToEdge: moveLinkToEdgeGuarded,
    sortCategoryLinks: sortCategoryLinksGuarded,
    reorderPinnedLinks: reorderPinnedLinksGuarded,
    movePinnedLinkToEdge: movePinnedLinkToEdgeGuarded
  });

  const [isOrganizerOpen, setIsOrganizerOpen] = useState(false);

  const handleOpenOrganizer = useCallback(() => {
    if (!ensureEditable(translate('actions.sort'))) return;
    setIsOrganizerOpen(true);
  }, [ensureEditable]);

  const handleOrganizerUpdateLinks = useCallback((previous: LinkItem[], next: LinkItem[]) => {
    return ensureEditable(translate('actions.modifyData')) && applyOrganizerLinks(previous, next);
  }, [ensureEditable, applyOrganizerLinks]);

  const handleAutoSortCategory = useCallback((categoryId: string, preset: SortPreset, visibleOrderedIds?: string[]) => {
    if (!ensureEditable(translate('actions.sort'))) return;
    const recentRaw = safeGetJsonStorage<unknown>(RECENT_LINKS_KEY, []);
    const recentIds = Array.isArray(recentRaw) ? recentRaw.filter((id): id is string => typeof id === 'string') : [];
    const undo = handleSortCategoryByPreset(categoryId, preset, recentIds, visibleOrderedIds);
    const labelKeyMap: Record<SortPreset, string> = {
      title: 'dashboard.sortByTitle',
      url: 'dashboard.sortByUrl',
      createdDesc: 'dashboard.sortByCreatedDesc',
      createdAsc: 'dashboard.sortByCreatedAsc',
      recent: 'dashboard.sortByRecent'
    };
    notify(translate('dashboard.sortUpdated', undefined, { label: translate(labelKeyMap[preset]) }), 'info', {
      actionLabel: translate('dataStore.undo'),
      onAction: undo
    });
  }, [ensureEditable, handleSortCategoryByPreset, notify]);

  const canSortPinned = !isReadOnly
    && !isPrivateView
    && !searchQuery.trim()
    && pinnedLinks.length > 1
    && (isStreamMode || selectedCategory === 'all');
  const selectedCategoryOwnLinkCount = useMemo(() => {
    if (selectedCategory === 'all' || selectedCategory === PRIVATE_CATEGORY_ID) return 0;
    return displayedLinks.filter(link => link.categoryId === selectedCategory).length;
  }, [displayedLinks, selectedCategory]);
  const canSortCategory = !isStreamMode
    && selectedCategory !== 'all'
    && !isReadOnly
    && selectedCategory !== PRIVATE_CATEGORY_ID
    && selectedCategoryOwnLinkCount > 1;

  // === Computed: Link Counts ===
  const linkCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    visibleCategories.forEach(cat => counts[cat.id] = 0);
    counts['pinned'] = 0;

    visibleLinks.forEach(link => {
      if (counts[link.categoryId] !== undefined) {
        counts[link.categoryId]++;
      } else {
        counts[link.categoryId] = 1;
      }

      if (link.pinned) {
        counts['pinned']++;
      }
    });

    // 父分类角标 = 自身链接 + 所有子分类链接（与聚合视图保持一致）
    visibleCategories.forEach(cat => {
      if (!isTopLevelCategory(visibleCategories, cat)) return;
      getChildCategories(visibleCategories, cat.id).forEach(child => {
        counts[cat.id] += counts[child.id] || 0;
      });
    });

    return counts;
  }, [visibleLinks, visibleCategories]);

  // === Cloud Sync ===
  const {
    syncStatus,
    syncError,
    lastSyncTime,
    outboxPendingCount,
    outboxSavedAt,
    outboxAttempts,
    isOnline,
    handleRetryOutbox,
    handleDiscardOutbox,
    syncConflictOpen,
    setSyncConflictOpen,
    currentConflict,
    initialCloudCheckDone,
    needsUnlock,
    unlockWithPassword,
    handleResolveConflict,
    handleManualSync,
    handleManualPull,
    handleCreateBackup,
    handleRestoreBackup,
    handleDeleteBackup,
    handleSyncPasswordChange,
    handleViewPasswordChange
  } = useCloudSync({
    isLoaded,
    hasPersistedData,
    hydratedSyncBase,
    markBookmarkSyncBase,
    isReadOnly,
    isSortingMode,
    isSortingPinned,
    links,
    categories,
    searchMode,
    externalSearchSources,
    selectedSearchSourceId: selectedSearchSource?.id,
    aiConfig,
    siteSettings,
    privateVaultCipher,
    updateData,
    restoreSearchConfig,
    restoreAIConfig,
    restoreSiteSettings,
    setRemoteSiteMode,
    applyRemotePrivateVault,
    refreshRemoteAuth,
    ensureEditable,
    notify,
    confirm
  });

  useEffect(() => {
    if (
      isLoaded
      && initialCloudCheckDone
      && !needsUnlock
      && !isReadOnly
      && !hasPersistedData
      && !onboardingDone
      && !syncConflictOpen
      && !welcomeOpen
    ) {
      setWelcomeOpen(true);
    }
  }, [isLoaded, initialCloudCheckDone, needsUnlock, isReadOnly, hasPersistedData, onboardingDone, syncConflictOpen, welcomeOpen]);

  // === Link & Category Handlers ===
  const handleImportConfirm = (newLinks: LinkItem[], newCategories: Category[]) => {
    if (!ensureEditable(translate('actions.import'))) return;
    importData(newLinks, newCategories);
    setIsImportModalOpen(false);
    notify(translate('importModal.importSuccess', undefined, { count: newLinks.length }), 'success');
  };

  const extensionDraft = useRef<Partial<LinkItem> | undefined>(undefined);
  const handleAddLink = (data: Omit<LinkItem, 'id' | 'createdAt'>) => {
    if (!ensureEditable(translate('actions.add'))) return;
    addLink(data);
    if (prefillLink && extensionDraft.current === prefillLink && !data.hidden &&
        captureCategory(visibleCategories, hiddenCategoryIds, data.categoryId) === data.categoryId) {
      safeSetStorage(LAST_CAPTURE_CATEGORY, data.categoryId);
    }
    extensionDraft.current = undefined;
    setPrefillLink(undefined);
  };

  const handleAddLinks = (items: Array<Omit<LinkItem, 'id' | 'createdAt'>>) => {
    if (!ensureEditable(translate('actions.add'))) return;
    const count = addLinks(items);
    if (count > 0) {
      notify(translate('app.addedLinks', undefined, { count }), 'success');
      setPrefillLink(undefined);
    }
  };

  const handleEditLink = (data: Omit<LinkItem, 'id' | 'createdAt'>) => {
    if (!ensureEditable(translate('actions.edit'))) return;
    if (!editingLink) return;
    updateLink({ ...data, id: editingLink.id });
    setEditingLink(undefined);
  };

  const handleDeleteLink = async (id: string) => {
    if (!ensureEditable(translate('actions.delete'))) return;
    const shouldDelete = await confirm({
      title: translate('contextMenu.deleteTitle'),
      message: translate('app.deleteLinkConfirm'),
      confirmText: translate('common.delete'),
      cancelText: translate('common.cancel'),
      variant: 'danger'
    });

    if (shouldDelete) {
      handleTrashLinks([id]);
    }
  };

  const handleAddLinkRequest = useCallback(() => {
    if (!ensureEditable(translate('actions.add'))) return;
    if (isPrivateView) {
      openPrivateAddModal();
      return;
    }
    openAddLinkModal();
  }, [ensureEditable, isPrivateView, openPrivateAddModal, openAddLinkModal]);

  const handleAddLinkInCategory = useCallback((categoryId: string) => {
    if (!ensureEditable(translate('actions.add'))) return;
    openAddLinkModal(categoryId);
  }, [ensureEditable, openAddLinkModal]);

  // 切回瀑布流模式时，若此前停留在某个单分类，自动定位到该分类并归位 selectedCategory
  useEffect(() => {
    if (!isStreamMode) return;
    if (selectedCategory !== 'all' && selectedCategory !== PRIVATE_CATEGORY_ID) {
      const targetId = selectedCategory;
      setSelectedCategory('all');
      streamAnchorStore.setAnchor(targetId);
      requestStreamScroll(targetId);
    }
  }, [isStreamMode, selectedCategory, setSelectedCategory, streamAnchorStore, requestStreamScroll]);

  const handleSidebarSelectAll = useCallback(() => {
    if (isStreamMode) {
      if (selectedCategory !== 'all') setSelectedCategory('all');
      if (searchQuery) setSearchQuery('');
      setSidebarOpen(false);
      streamAnchorStore.setAnchor('all');
      requestStreamScroll('all');
      return;
    }
    selectAll();
  }, [isStreamMode, selectedCategory, searchQuery, setSelectedCategory, setSearchQuery, setSidebarOpen, streamAnchorStore, requestStreamScroll, selectAll]);

  const handleSidebarSelectCategory = useCallback((cat: Category) => {
    if (isStreamMode) {
      if (selectedCategory === PRIVATE_CATEGORY_ID) setSelectedCategory('all');
      if (searchQuery) setSearchQuery('');
      setSidebarOpen(false);
      streamAnchorStore.setAnchor(cat.id);
      requestStreamScroll(cat.id);
      return;
    }
    handleCategoryClick(cat);
  }, [isStreamMode, selectedCategory, searchQuery, setSelectedCategory, setSearchQuery, setSidebarOpen, streamAnchorStore, requestStreamScroll, handleCategoryClick]);

  const handleExitPrivateView = useCallback(() => {
    setSelectedCategory('all');
    if (isStreamMode) {
      streamAnchorStore.setAnchor('all');
      requestStreamScroll('all');
    }
  }, [isStreamMode, setSelectedCategory, streamAnchorStore, requestStreamScroll]);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
  }, [setSearchQuery]);

  const handleSelectWorkspace = useCallback((workspaceId: string) => {
    setActiveWorkspaceId(workspaceId);
    safeSetStorage(ACTIVE_WORKSPACE_KEY, workspaceId);
    setSelectedCategory('all');
    if (isStreamMode) {
      streamAnchorStore.setAnchor('all');
      requestStreamScroll('all');
    }
  }, [isStreamMode, streamAnchorStore, requestStreamScroll, setSelectedCategory]);

  const mobileActions = !isPrivateView && !isBatchEditMode && !isSortingPinned && !isSortingCategory && !isSortingMode;
  useMobileGestures(mobileActions && !sidebarOpen, workspaces, activeWorkspaceId, handleSelectWorkspace);

  const handleOpenHelp = useCallback(() => setHelpOpen(true), []);

  const handleOpenAIBatch = useCallback(() => {
    if (!ensureEditable(translate('actions.aiBatch'))) return;
    setIsSettingsModalOpen(false);
    setAiBatchOpen(true);
  }, [ensureEditable, setIsSettingsModalOpen]);

  const handleApplyOrganize = useCallback((accepted: Record<string, LinkOrganizeSuggestion>) => {
    if (!ensureEditable(translate('actions.aiBatch'))) return;
    const nextLinks = applyOrganizeSuggestions(links, accepted);
    updateDataForMutations(nextLinks, categories);
    notify(translate('aiBatch.applied', undefined, { count: Object.keys(accepted).length }), 'success');
  }, [ensureEditable, links, categories, updateDataForMutations, notify]);

  const handleWelcomeFinish = useCallback((action: 'add' | 'import' | null) => {
    setWelcomeOpen(false);
    setOnboardingDone(true);
    safeSetStorage(ONBOARDING_DONE_KEY, '1');
    if (action === 'add') {
      handleAddLinkRequest();
    } else if (action === 'import') {
      if (!ensureEditable(translate('actions.import'))) return;
      setIsImportModalOpen(true);
    }
  }, [handleAddLinkRequest, ensureEditable, setIsImportModalOpen]);

  useGlobalShortcuts({
    commandPaletteOpen,
    categories: visibleCategories,
    searchQuery,
    selectedTags,
    onOpenCommandPaletteHelp: () => {
      setCommandPaletteStartHelp(true);
      setCommandPaletteOpen(true);
    },
    onAddLink: handleAddLinkRequest,
    onJumpCategory: handleSidebarSelectCategory,
    onClearSearch: handleClearSearch,
    onClearTags: () => setSelectedTags([])
  });

  const handleOpenCategoryManager = useCallback(() => {
    if (!ensureEditable(translate('actions.manageCategories'))) return;
    setIsCatManagerOpen(true);
  }, [ensureEditable, setIsCatManagerOpen]);

  const handleOpenSettings = useCallback(() => {
    setIsSettingsModalOpen(true);
  }, [setIsSettingsModalOpen]);

  const handleOpenSearchConfig = useCallback(() => {
    setIsSearchConfigModalOpen(true);
  }, [setIsSearchConfigModalOpen]);

  const handleStartPinnedSorting = useCallback(() => {
    if (!ensureEditable(translate('actions.sort'))) return;
    startPinnedSorting();
  }, [ensureEditable, startPinnedSorting]);

  const handleStartSelectedCategorySorting = useCallback(() => {
    if (!isPrivateView) {
      if (!ensureEditable(translate('actions.sort'))) return;
      startSorting(selectedCategory);
    }
  }, [isPrivateView, ensureEditable, startSorting, selectedCategory]);

  const handleStartStreamCategorySorting = useCallback((categoryId: string) => {
    if (!ensureEditable(translate('actions.sort'))) return;
    startSorting(categoryId);
  }, [ensureEditable, startSorting]);

  const handleLinkEdit = useCallback((link: LinkItem) => {
    if (!ensureEditable(translate('actions.edit'))) return;
    if (isPrivateView) {
      openPrivateEditModal(link);
      return;
    }
    openEditLinkModal(link);
  }, [ensureEditable, isPrivateView, openEditLinkModal, openPrivateEditModal]);

  const handleLinkContextMenu = useCallback((event: React.MouseEvent, link: LinkItem) => {
    if (isPrivateView) return;
    handleContextMenu(event, link);
  }, [handleContextMenu, isPrivateView]);

  const handleOpenImportModal = useCallback(() => {
    if (!ensureEditable(translate('actions.import'))) return;
    setIsImportModalOpen(true);
  }, [ensureEditable, setIsImportModalOpen]);

  const handleOpenExportModal = useCallback(() => {
    setIsExportModalOpen(true);
  }, [setIsExportModalOpen]);

  const handleOpenWelcomeWizard = useCallback(() => {
    setWelcomeOpen(true);
  }, []);

  const handleClearTags = useCallback(() => {
    setSelectedTags([]);
  }, []);

  const paletteCommands = usePaletteCommands({
    t,
    visibleCategories,
    visibleLinks,
    displayedLinks,
    isStreamMode,
    isReadOnly,
    isPrivateView,
    themeMode,
    cardStyle: effectiveSiteSettings.cardStyle,
    hasHealthResults: Object.keys(healthResults).length > 0,
    showTags,
    selectedTagsCount: selectedTags.length,
    workspaces,
    activeWorkspaceId,
    onSelectCategory: handleSidebarSelectCategory,
    onAddLink: handleAddLinkRequest,
    onSetTheme: setThemeAndApply,
    onChangeViewMode: handleViewModeChange,
    onOpenSettings: handleOpenSettings,
    onOpenImport: handleOpenImportModal,
    onOpenExport: handleOpenExportModal,
    onRunHealthForLinks: handleRunHealthForLinks,
    onClearHealth: handleClearHealthResults,
    onClearTags: handleClearTags,
    onOpenAIBatch: handleOpenAIBatch,
    onSelectWorkspace: handleSelectWorkspace,
    onOpenHelp: handleOpenHelp,
    onOpenWelcome: handleOpenWelcomeWizard
  });

  const handleUpdateCategories = (newCats: Category[]) => {
    if (!ensureEditable(translate('actions.updateCategories'))) return;
    updateData(links, newCats);
  };

  const handleDeleteCategory = (catId: string) => {
    if (!ensureEditable(translate('actions.deleteCategories'))) return;
    deleteCategoryStore(catId);
  };

  const handleDeleteCategories = (catIds: string[]) => {
    if (!ensureEditable(translate('actions.deleteCategories'))) return;
    deleteCategoriesStore(catIds);
  };

  const handleUpdateCustomIcons = useCallback((nextIcons: CustomIconItem[]) => {
    if (!ensureEditable(translate('actions.editCustomIcons'))) return;
    updateSiteSettings({ customIcons: nextIcons });
  }, [ensureEditable, updateSiteSettings]);

  const handleUpdateCustomIconLibraries = useCallback((nextLibraries: CustomIconLibrarySource[]) => {
    if (!ensureEditable(translate('actions.manageIconLibraries'))) return;
    updateSiteSettings({ customIconLibraries: nextLibraries });
  }, [ensureEditable, updateSiteSettings]);

  // === Bookmarklet / Web Share Target URL Handler ===
  useEffect(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const fromExtension = fragment.get('nav_capture') === '1' && fragment.has('add_url');
    if (fromExtension && (!isLoaded || !initialCloudCheckDone || needsUnlock || syncConflictOpen)) return;
    const urlParams = fromExtension ? fragment : new URLSearchParams(window.location.search);
    const directAddUrl = urlParams.get('add_url') || urlParams.get('share_url') || '';
    const shareText = urlParams.get('share_text') || '';
    const sharedUrl = directAddUrl || extractUrlsFromText(shareText)[0] || '';
    if (directAddUrl || shareText) {
      const addTitle = urlParams.get('add_title') || urlParams.get('share_title') || '';
      window.history.replaceState({}, '', window.location.pathname);
      if (!ensureEditable(translate('actions.add'))) {
        return;
      }
      const safeAddUrl = normalizeSafeHttpUrl(sharedUrl);
      if (!safeAddUrl) {
        notify(translate('app.noShareableUrl'), 'warning');
        return;
      }
      if (fromExtension) {
        const categoryId = captureCategory(visibleCategories, hiddenCategoryIds, safeGetStorage(LAST_CAPTURE_CATEGORY));
        if (!categoryId) {
          notify(translate('mobile.noCategory'), 'warning');
          return;
        }
        const draft = { title: addTitle.slice(0, 300), url: safeAddUrl, categoryId };
        extensionDraft.current = draft;
        openAddLinkModal(categoryId, draft);
        return;
      }
      if (selectedCategory === PRIVATE_CATEGORY_ID) {
        if (!isPrivateUnlocked) {
          notify(translate('privateVault.unlockFirst'), 'warning');
          return;
        }
        openPrivateAddModal({
          title: addTitle,
          url: safeAddUrl,
          categoryId: PRIVATE_CATEGORY_ID
        });
        return;
      }

      const fallbackCategoryId = selectedCategory !== 'all'
        ? selectedCategory
        : (categories.find(c => c.id === 'common')?.id || categories[0]?.id || 'common');
      openAddLinkModal(undefined, {
        title: addTitle,
        url: safeAddUrl,
        categoryId: fallbackCategoryId
      });
    }
  }, [
    isLoaded, initialCloudCheckDone, needsUnlock, syncConflictOpen, visibleCategories, hiddenCategoryIds,
    ensureEditable,
    openAddLinkModal,
    categories,
    selectedCategory,
    notify,
    isPrivateUnlocked,
    openPrivateAddModal
  ]);

  // 拼音数据按需加载完成后触发搜索结果重排，不阻塞首屏
  useEffect(() => {
    if (pinyinReady || !queryNeedsPinyin(searchQuery)) return;
    let cancelled = false;
    void ensurePinyinLoaded().then(() => {
      if (!cancelled) setPinyinReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [searchQuery, pinyinReady]);

  const handleUnsupportedDropFile = useCallback((message: string) => {
    notify(message, 'warning');
  }, [notify]);

  const handlePageFileDropped = useCallback((file: File) => {
    setPendingImportFile(file);
    setIsImportModalOpen(true);
  }, [setIsImportModalOpen]);

  const isPageDragActive = usePageFileDrop({
    disabled: isReadOnly || isImportModalOpen,
    ensureEditable,
    onUnsupportedFile: handleUnsupportedDropFile,
    onFileDropped: handlePageFileDropped
  });

  // === Appearance Setup ===
  useEffect(() => {
    if (effectiveSiteSettings.accentColor) {
      document.documentElement.style.setProperty('--accent-color', effectiveSiteSettings.accentColor);
    }
  }, [effectiveSiteSettings.accentColor]);

  useEffect(() => {
    applyContentMaxWidthCssVar(effectiveSiteSettings.contentMaxWidth);
  }, [effectiveSiteSettings.contentMaxWidth]);

  const toneClasses = useMemo(() => {
    const tone = effectiveSiteSettings.grayScale;
    if (tone === 'zinc') return { bg: 'bg-zinc-50 dark:bg-zinc-950', text: 'text-zinc-900 dark:text-zinc-50' };
    if (tone === 'neutral') return { bg: 'bg-neutral-50 dark:bg-neutral-950', text: 'text-neutral-900 dark:text-neutral-50' };
    return { bg: 'bg-slate-50 dark:bg-slate-950', text: 'text-slate-900 dark:text-slate-50' };
  }, [effectiveSiteSettings.grayScale]);

  const closeOnBackdrop = siteSettings.closeOnBackdrop ?? false;
  const rawBackgroundImage = effectiveSiteSettings.backgroundImage?.trim() || '';
  const safeBackgroundImage = rawBackgroundImage && isSafeBookmarkIconUrl(rawBackgroundImage)
    ? rawBackgroundImage.replace(/["\\\r\n]/g, '')
    : '';
  const useCustomBackground = !!effectiveSiteSettings.backgroundImageEnabled && !!safeBackgroundImage;
  const backgroundBlur = effectiveSiteSettings.backgroundBlur ?? 0;
  const backgroundMaskLight = effectiveSiteSettings.backgroundMaskLight ?? 15;
  const backgroundMaskDark = effectiveSiteSettings.backgroundMaskDark ?? 55;
  const { healthCheckedCount, healthProblemCount } = useMemo(() => {
    let checked = 0;
    let problem = 0;
    for (const link of visibleLinks) {
      const result = healthResults[link.id];
      if (!result) continue;
      checked += 1;
      if (isProblemHealthState(result.state)) problem += 1;
    }
    return { healthCheckedCount: checked, healthProblemCount: problem };
  }, [visibleLinks, healthResults]);

  const handleOpenCommandPalette = useCallback(() => {
    setCommandPaletteStartHelp(false);
    setCommandPaletteOpen(true);
  }, []);

  const handleWidgetsChange = useCallback((widgets: SiteSettings['widgets']) => {
    updateSiteSettings({ widgets });
  }, [updateSiteSettings]);

  const widgetsSlot = useMemo(() => {
    const widgets = siteSettings.widgets;
    if (!(widgets?.note?.enabled || widgets?.countdown?.enabled || widgets?.weather?.enabled)) {
      return undefined;
    }
    return (
      <Suspense fallback={null}>
        <WidgetsBar
          widgets={widgets}
          onChange={handleWidgetsChange}
          readOnly={isReadOnly}
        />
      </Suspense>
    );
  }, [siteSettings.widgets, handleWidgetsChange, isReadOnly]);

  // 新设备访问受保护的站点：先解锁，避免展示示例数据并误报“同步失败”
  if (needsUnlock) {
    return (
      <UnlockScreen
        siteTitle={siteSettings.title}
        passwordConfigured={remoteAuth ? remoteAuth.passwordRequired : null}
        onUnlock={unlockWithPassword}
      />
    );
  }

  // === Render ===
  return (
    <div className={`flex h-screen overflow-hidden ${toneClasses.text}`}>
      {isPageDragActive && !isReadOnly && !isImportModalOpen && (
        <div className="pointer-events-none fixed inset-0 z-[105] flex items-center justify-center bg-accent/10 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-accent bg-white/95 dark:bg-slate-900/95 px-8 py-7 text-accent shadow-2xl">
            <Upload size={30} />
            <span className="text-sm font-semibold">{t('app.dropToImport')}</span>
          </div>
        </div>
      )}

      {/* Modals - Wrapped in Suspense for lazy loading */}
      <Suspense fallback={null}>
        {/* 以下弹窗全部按 isOpen 按需挂载，避免首屏加载额外的懒加载弹窗包（如设置与图标选择模块），仅在需要时按需拉取。 */}
        {isCatManagerOpen && (
          <CategoryManagerModal
            isOpen={isCatManagerOpen}
            onClose={() => setIsCatManagerOpen(false)}
            categories={categories}
            onUpdateCategories={handleUpdateCategories}
            onDeleteCategory={handleDeleteCategory}
            onDeleteCategories={handleDeleteCategories}
            closeOnBackdrop={closeOnBackdrop}
            customIcons={siteSettings.customIcons || []}
            customIconLibraries={siteSettings.customIconLibraries || []}
            disabledBuiltinIconLibraries={siteSettings.disabledBuiltinIconLibraries || []}
            onUpdateCustomIcons={handleUpdateCustomIcons}
            onUpdateCustomIconLibraries={handleUpdateCustomIconLibraries}
            readOnly={isReadOnly}
          />
        )}

        {servicesOpen && !isPrivateView && !isReadOnly && (
          <ServicesModal key={activeWorkspaceId} rows={services} links={serviceLinks} dates={dates}
            health={healthResults} ignored={smartContext.ignored} busy={isHealthChecking} error={healthError}
            onCheck={handleRunHealthForLinks} onClose={() => setServicesOpen(false)}
            onSave={next => {
              if (!safeSetJsonStorage(SERVICE_KEY, next)) return false;
              setDates(next);
              return true;
            }} />
        )}
        {smartOpen && !isPrivateView && (
          <SmartNavigation key={activeWorkspaceId} workspace={activeWorkspaceId} route={resolvedRoute.routeName}
            links={visibleLinks.filter(l => trackableRecentIds?.has(l.id))}
            {...smartContext} readOnly={isReadOnly} config={aiConfig}
            initialQuery={searchMode === 'internal' ? searchQuery : ''}
            onClose={() => setSmartOpen(false)} onEdit={handleLinkEdit}
            onPin={id => { if (!isReadOnly && ensureEditable(t('organizer.pin'))) togglePin(id); }}
            onOrganize={ids => { setSmartBatch(new Set(ids)); handleOpenAIBatch(); }} />
        )}
        {isOrganizerOpen && (
          <BookmarkOrganizerModal
            isOpen={isOrganizerOpen}
            hiddenCategories={hiddenCategoryIds}
            canRevealHidden={canRevealHidden}
            onClose={() => setIsOrganizerOpen(false)}
            links={links}
            categories={categories}
            initialCategoryId={selectedCategory}
            onUpdateLinks={handleOrganizerUpdateLinks}
            closeOnBackdrop={closeOnBackdrop}
          />
        )}

        {isImportModalOpen && (
          <ImportModal
            isOpen={isImportModalOpen}
            onClose={() => {
              setIsImportModalOpen(false);
              setPendingImportFile(null);
            }}
            existingLinks={links}
            categories={categories}
            onImport={handleImportConfirm}
            onImportSearchConfig={restoreSearchConfig}
            onImportAIConfig={config => saveAIConfig(config)}
            closeOnBackdrop={closeOnBackdrop}
            initialFile={pendingImportFile}
            onFileConsumed={() => setPendingImportFile(null)}
          />
        )}

        {isExportModalOpen && (
          <ExportModal
            isOpen={isExportModalOpen}
            onClose={() => setIsExportModalOpen(false)}
            links={visibleLinks}
            categories={visibleCategories}
            canRevealHidden={canRevealHidden}
            closeOnBackdrop={closeOnBackdrop}
          />
        )}

        {isSettingsModalOpen && (
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={() => {
              setIsSettingsModalOpen(false);
              setPreviewSiteSettings(null);
              applyContentMaxWidthCssVar(siteSettings.contentMaxWidth);
            }}
            config={aiConfig}
            siteSettings={siteSettings}
            onSave={(nextConfig, nextSiteSettings) => {
              if (!ensureEditable(translate('actions.saveSettings'))) return;
              saveAIConfig(nextConfig, nextSiteSettings);
              setPreviewSiteSettings(null);
            }}
            onPreviewSiteSettings={setPreviewSiteSettings}
            links={links}
            categories={visibleCategories}
            onOpenAIBatchOrganize={handleOpenAIBatch}
            onUpdateLinks={(newLinks) => updateDataForMutations(newLinks, categories)}
            onOpenImport={() => {
              if (!ensureEditable(translate('actions.import'))) return;
              setIsImportModalOpen(true);
            }}
            onOpenExport={() => setIsExportModalOpen(true)}
            onRecoverLink={link => {
              if (!ensureEditable(t('settings.data.copyLink'))) return false;
              const target = categories.find(c => c.id === link.categoryId && c.id !== PRIVATE_CATEGORY_ID)
                ?? categories.find(c => c.id === 'common')
                ?? categories.find(c => c.id !== PRIVATE_CATEGORY_ID);
              if (!target) {
                notify(t('settings.data.noTarget'), 'warning');
                return false;
              }
              addLink({ ...link, categoryId: target.id });
              return true;
            }}
            onCreateBackup={handleCreateBackup}
            onRestoreBackup={handleRestoreBackup}
            onDeleteBackup={handleDeleteBackup}
            onSyncPasswordChange={handleSyncPasswordChange}
            onViewPasswordChange={handleViewPasswordChange}
            useSeparatePrivacyPassword={useSeparatePrivacyPassword}
            onMigratePrivacyMode={handleMigratePrivacyMode}
            privacyGroupEnabled={privacyGroupEnabled}
            onTogglePrivacyGroup={handleTogglePrivacyGroup}
            privacyAutoUnlockEnabled={privacyAutoUnlockEnabled}
            onTogglePrivacyAutoUnlock={handleTogglePrivacyAutoUnlock}
            syncStatus={syncStatus}
            syncError={syncError}
            lastSyncTime={lastSyncTime}
            outboxPendingCount={outboxPendingCount}
            outboxSavedAt={outboxSavedAt}
            outboxAttempts={outboxAttempts}
            isOnline={isOnline}
            onRetryOutbox={handleRetryOutbox}
            onDiscardOutbox={() => { void handleDiscardOutbox(); }}
            recycleBin={recycleBin}
            onRestoreRecycleEntry={ids => {
              if (ensureEditable(t('settings.data.restoreLink'))) restoreRecycleEntries(ids);
            }}
            onDeleteRecycleEntry={deleteRecycleEntry}
            onEmptyRecycleBin={emptyRecycleBin}
            webmasterUnlocked={webmasterUnlocked}
            onWebmasterUnlockedChange={setWebmasterUnlockedPersist}
            readOnly={isReadOnly}
            closeOnBackdrop={closeOnBackdrop}
          />
        )}

        {isSearchConfigModalOpen && (
          <SearchConfigModal
            isOpen={isSearchConfigModalOpen}
            onClose={() => setIsSearchConfigModalOpen(false)}
            sources={externalSearchSources}
            onSave={(sources) => saveSearchConfig(sources, searchMode)}
            closeOnBackdrop={closeOnBackdrop}
          />
        )}

        {/* Sync Conflict Modal */}
        {syncConflictOpen && (
          <SyncConflictModal
            isOpen={syncConflictOpen}
            conflict={currentConflict}
            onResolve={handleResolveConflict}
            onClose={() => setSyncConflictOpen(false)}
            closeOnBackdrop={closeOnBackdrop}
          />
        )}

        {commandPaletteOpen && (
          <CommandPalette
            isOpen={commandPaletteOpen}
            onClose={() => {
              setCommandPaletteOpen(false);
              setCommandPaletteStartHelp(false);
            }}
            commands={paletteCommands}
            selectedSourceName={selectedSearchSource?.name}
            startWithHelp={commandPaletteStartHelp}
            onSearchInternal={(query) => {
              handleSearchModeChange('internal');
              setSearchQuery(query);
            }}
            onSearchExternal={(query) => handleExternalSearch(query)}
          />
        )}
      </Suspense>

      {/* Sync Status Indicator - Fixed bottom right */}
      <div className={`fixed bottom-4 right-4 z-30 ${mobileActions && !sidebarOpen ? 'mobile-dock' : 'hidden md:block'}`}>
        <SyncStatusIndicator
          status={isReadOnly && (syncStatus === 'error' || syncStatus === 'pending') ? 'idle' : syncStatus}
          errorMessage={syncError}
          lastSyncTime={lastSyncTime}
          onManualSync={isReadOnly ? undefined : () => {
            if (!ensureEditable(translate('actions.sync'))) return;
            handleManualSync();
          }}
          onManualPull={currentConflict ? () => setSyncConflictOpen(true) : handleManualPull}
        />
        {mobileActions && !sidebarOpen && <div className="md:hidden flex items-center gap-2">
          {workspaces.length > 0 && <select aria-label={t('mobile.workspace')} value={activeWorkspaceId} onChange={e => handleSelectWorkspace(e.target.value)}>
            <option value="all">{t('sidebar.allSites')}</option>
            {workspaces.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>}
          {!isReadOnly && <button type="button" className="dock-add" aria-label={t('mobile.add')} onClick={handleAddLinkRequest}><Plus size={20}/></button>}
          <button type="button" aria-label={t('sidebar.backToTop')} onClick={() => document.getElementById('ynav-main-scroll')?.scrollTo({top: 0, behavior: 'instant'})}><ArrowUp size={19}/></button>
        </div>}
      </div>

      {/* Sidebar Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 lg:hidden backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Main Content */}
      <main
        data-mobile-columns={effectiveSiteSettings.mobileColumns || undefined}
        data-palette={paletteFor(effectiveSiteSettings.accentColor)}
        className={`nav-surface flex-1 flex flex-col h-full overflow-hidden relative ${toneClasses.bg}`}
        onWheel={(event: React.WheelEvent<HTMLElement>) => {
          const frame = event.currentTarget.querySelector('.nav-frame');
          const scroll = event.currentTarget.querySelector<HTMLElement>('#ynav-main-scroll');
          // Both outer gutters are outside the native scrolling container.
          if (!frame || !scroll || event.ctrlKey || scroll.contains(event.target as Node)) return;
          const rect = frame.getBoundingClientRect();
          if (event.clientX >= rect.left && event.clientX <= rect.right) return;
          const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroll.clientHeight : 1;
          scroll.scrollBy({ top: event.deltaY * scale, behavior: 'instant' });
        }}
      >
        {useCustomBackground && <AtmosphereBackground
          useCustomBackground={useCustomBackground}
          backgroundImage={safeBackgroundImage}
          backgroundBlur={backgroundBlur}
          backgroundMaskLight={backgroundMaskLight}
          backgroundMaskDark={backgroundMaskDark}
        />}

        <div className="nav-frame relative flex flex-col h-full">
          <MainHeader
            showGreeting={effectiveSiteSettings.showGreeting ?? true}
            showClock={effectiveSiteSettings.showClock ?? true}
            showClockSeconds={effectiveSiteSettings.showClockSeconds ?? true}
            showHitokoto={effectiveSiteSettings.showHitokoto ?? true}
            quickLinks={tagFilteredLinks}
            trackableRecentIds={trackableRecentIds}
            pinned={pinnedLinks}
            categoryCount={visibleCategories.length}
            privateView={isPrivateView}
            navTitleText={navTitleText}
            siteCardStyle={effectiveSiteSettings.cardStyle}
            contentMaxWidth={effectiveSiteSettings.contentMaxWidth}
            themeMode={themeMode}
            darkMode={darkMode}
            isMobileSearchOpen={isMobileSearchOpen}
            searchMode={searchMode}
            searchQuery={searchQuery}
            externalSearchSources={externalSearchSources}
            selectedSearchSource={selectedSearchSource}
            activeRouteMode={activeRouteMode}
            effectiveRouteName={resolvedRoute.routeName}
            matchedRulePattern={resolvedRoute.matchedRule?.hostPattern}
            availableRoutes={availableRoutes}
            routeRulesCount={routeRules.length}
            canSortPinned={canSortPinned}
            canSortCategory={canSortCategory}
            isSortingPinned={isSortingPinned}
            isSortingCategory={isSortingCategory}
            hasPinnedChanges={hasPinnedChanges}
            hasCategoryChanges={hasCategoryChanges}
            readOnly={isReadOnly}
            onOpenSidebar={openSidebar}
            onSetTheme={setThemeAndApply}
            onViewModeChange={handleViewModeChange}
            onContentWidthChange={handleContentWidthChange}
            onRouteModeChange={handleRouteModeChange}
            onSearchModeChange={handleSearchModeChange}
            onOpenSearchConfig={handleOpenSearchConfig}
            onSearchQueryChange={setSearchQuery}
            onExternalSearch={handleExternalSearch}
            onSearchSourceSelect={handleSearchSourceSelect}
            onToggleMobileSearch={toggleMobileSearch}
            onStartPinnedSorting={handleStartPinnedSorting}
            onPinnedReorder={handlePinnedReorder}
            onMovePinnedToEdge={handleMovePinnedLinkToEdge}
            onSelectAll={handleSidebarSelectAll}
            onStartCategorySorting={handleStartSelectedCategorySorting}
            onSavePinnedSorting={savePinnedSorting}
            onCancelPinnedSorting={cancelPinnedSorting}
            onSaveCategorySorting={saveSorting}
            onCancelCategorySorting={cancelSorting}
            onAddLink={handleAddLinkRequest}
            onOpenServices={() => setServicesOpen(true)}
            servicesDue={services.filter(row => row.remaining <= 30).length}
            onOpenSmart={() => setSmartOpen(true)}
            onOpenOrganizer={handleOpenOrganizer}
            onOpenSettings={handleOpenSettings}
            onOpenCommandPalette={handleOpenCommandPalette}
          />

          <div className="nav-body flex min-h-0 flex-1">
            {/* Sidebar */}
            <Sidebar
              sidebarOpen={sidebarOpen}
              sidebarWidthClass={sidebarWidthClass}
              isSidebarCollapsed={isSidebarCollapsed}
              navTitleText={navTitleText}
              navTitleShort={navTitleShort}
              selectedCategory={selectedCategory}
              isStreamMode={isStreamMode}
              streamAnchorStore={streamAnchorStore}
              categories={visibleCategories}
              linkCounts={linkCounts}
              workspaces={workspaces}
              activeWorkspaceId={activeWorkspaceId}
              onSelectWorkspace={handleSelectWorkspace}
              privacyGroupEnabled={privacyGroupEnabled}
              isPrivateUnlocked={isPrivateUnlocked}
              privateCount={privateCount}
              repoUrl={GITHUB_REPO_URL}
              readOnly={isReadOnly}
              onSelectAll={handleSidebarSelectAll}
              onSelectCategory={handleSidebarSelectCategory}
              onSelectPrivate={handleSelectPrivate}
              onToggleCollapsed={toggleSidebarCollapsed}
              onOpenCategoryManager={handleOpenCategoryManager}
              onOpenSettings={handleOpenSettings}
              onOpenHelp={handleOpenHelp}
            />
            <LinkSections
              linksCount={visibleLinks.length}
              displayedLinks={isStreamBrowsing ? streamDisplayedLinks : activeDisplayedLinks}
              allVisibleLinks={visibleLinks}
              streamSections={streamSections}
              selectedCategory={selectedCategory}
              searchQuery={searchQuery}
              searchTerms={parsedSearch.terms}
              searchPinyin={pinyinReady}
              categories={visibleCategories}
              siteCardStyle={effectiveSiteSettings.cardStyle}
              navigationLayout={navigationLayout}
              contentMaxWidth={effectiveSiteSettings.contentMaxWidth}
              activeRouteName={resolvedRoute.routeName}
              streamAnchorStore={streamAnchorStore}
              scrollRequest={scrollRequest}
              showGreeting={effectiveSiteSettings.showGreeting ?? true}
              showClock={effectiveSiteSettings.showClock ?? true}
              showTags={showTags}
              isSortingPinned={isSortingPinned}
              isSortingMode={isSortingMode}
              hasCategoryChanges={hasCategoryChanges}
              isBatchEditMode={effectiveIsBatchEditMode}
              selectedLinksCount={effectiveSelectedLinksCount}
              onCategoryReorder={handleCategoryReorder}
              onMoveCategoryLinkToEdge={handleMoveCategoryLinkToEdge}
              onAutoSortCategory={handleAutoSortCategory}
              onToggleBatchEditMode={effectiveToggleBatchEditMode}
              onBatchDelete={effectiveBatchDelete}
              onBatchPin={effectiveBatchPin}
              onSelectAll={effectiveSelectAll}
              onBatchMove={effectiveBatchMove}
              onAddLink={handleAddLinkRequest}
              onAddLinkInCategory={handleAddLinkInCategory}
              selectedLinks={effectiveSelectedLinks}
              onLinkSelect={handleLinkSelect}
              onLinkContextMenu={handleLinkContextMenu}
              onLinkEdit={handleLinkEdit}
              onCollapsedSubgroupsChange={setCollapsedStreamKeys}
              onStartCategorySorting={handleStartStreamCategorySorting}
              onSaveCategorySorting={saveSorting}
              onCancelCategorySorting={cancelSorting}
              onExitPrivateView={handleExitPrivateView}
              onClearSearch={handleClearSearch}
              readOnly={isReadOnly}
              isPrivateUnlocked={isPrivateUnlocked}
              onPrivateUnlock={handleUnlockPrivateVault}
              privateUnlockHint={privateUnlockHint}
              privateUnlockSubHint={privateUnlockSubHint}
              availableTags={availableTags}
              selectedTags={selectedTags}
              tagFilterMode={tagFilterMode}
              healthMap={healthResults}
              healthTotalCount={visibleLinks.length}
              healthCheckedCount={healthCheckedCount}
              healthProblemCount={healthProblemCount}
              isHealthChecking={isHealthChecking}
              healthProgress={healthProgress}
              healthError={healthError}
              onRunHealthCheckCurrent={handleRunHealthCurrentView}
              onRunHealthCheckAll={handleRunHealthAll}
              onClearHealthResults={handleClearHealthResults}
              onToggleTag={handleToggleTag}
              onClearTags={handleClearTags}
              onTagFilterModeChange={setTagFilterMode}
              widgetsSlot={widgetsSlot}
            />
          </div>
        </div>
      </main>

      {/* Link Modal */}
      <Suspense fallback={null}>
        {isModalOpen && (
          <LinkModal
            isOpen={isModalOpen}
            onClose={closeLinkModal}
            onSave={editingLink ? handleEditLink : handleAddLink}
            onBatchAdd={handleAddLinks}
            onDelete={editingLink ? handleDeleteLink : undefined}
            categories={visibleCategories}
            existingLinks={links}
            initialData={editingLink || (prefillLink as LinkItem)}
            aiConfig={aiConfig}
            defaultCategoryId={
              isStreamMode
                ? (() => {
                    const anchor = streamAnchorStore.getSnapshot();
                    return visibleCategories.some(c => c.id === anchor) ? anchor : undefined;
                  })()
                : (selectedCategory !== 'all' && selectedCategory !== PRIVATE_CATEGORY_ID ? selectedCategory : undefined)
            }
            closeOnBackdrop={closeOnBackdrop}
            showTags={showTags}
            customIcons={siteSettings.customIcons || []}
            customIconLibraries={siteSettings.customIconLibraries || []}
            disabledBuiltinIconLibraries={siteSettings.disabledBuiltinIconLibraries || []}
            onUpdateCustomIcons={handleUpdateCustomIcons}
            onUpdateCustomIconLibraries={handleUpdateCustomIconLibraries}
            readOnly={isReadOnly}
          />
        )}
        {isPrivateModalOpen && (
          <LinkModal
            isOpen={isPrivateModalOpen}
            onClose={closePrivateModal}
            onSave={editingPrivateLink ? handlePrivateEditLink : handlePrivateAddLink}
            onDelete={editingPrivateLink ? handlePrivateDeleteLink : undefined}
            categories={privateCategories}
            existingLinks={privateLinks}
            initialData={editingPrivateLink || (prefillPrivateLink as LinkItem)}
            aiConfig={aiConfig}
            defaultCategoryId={PRIVATE_CATEGORY_ID}
            closeOnBackdrop={closeOnBackdrop}
            showTags={showTags}
            customIcons={siteSettings.customIcons || []}
            customIconLibraries={siteSettings.customIconLibraries || []}
            disabledBuiltinIconLibraries={siteSettings.disabledBuiltinIconLibraries || []}
            onUpdateCustomIcons={handleUpdateCustomIcons}
            onUpdateCustomIconLibraries={handleUpdateCustomIconLibraries}
            readOnly={isReadOnly}
          />
        )}
      </Suspense>

      {/* Context Menu */}
      <ContextMenu
        isOpen={contextMenu.isOpen}
        position={contextMenu.position}
        categories={visibleCategories}
        link={contextMenu.link}
        activeRouteName={resolvedRoute.routeName}
        readOnly={isReadOnly}
        linkHidden={!!contextMenu.link?.hidden}
        onClose={closeContextMenu}
        onCopyLink={copyLinkToClipboard}
        onOpenRoute={openRouteFromContextMenu}
        onCopyRouteUrl={copyRouteUrlFromContextMenu}
        onEditLink={editLinkFromContextMenu}
        onDuplicateLink={duplicateLinkFromContextMenu}
        onMoveLink={moveLinkFromContextMenu}
        onDeleteLink={deleteLinkFromContextMenu}
        onCheckHealth={checkHealthFromContextMenu}
        onToggleHealthIgnore={toggleHealthIgnoreFromContextMenu}
        healthIgnored={isContextLinkHealthIgnored}
        onTogglePin={togglePinFromContextMenu}
        onToggleHidden={toggleHiddenFromContextMenu}
      />

      <Suspense fallback={null}>
        {aiBatchOpen && (
          <AIBatchOrganizeModal
            isOpen={aiBatchOpen}
            onClose={() => { setAiBatchOpen(false); setSmartBatch(null); }}
            config={aiConfig}
            links={smartBatch ? visibleLinks.filter(l => smartBatch.has(l.id) && trackableRecentIds?.has(l.id)) : visibleLinks}
            categories={smartBatch ? smartContext.categories : visibleCategories}
            onApply={handleApplyOrganize}
            closeOnBackdrop={closeOnBackdrop}
            showTags={showTags}
          />
        )}
        {helpOpen && (
          <HelpModal isOpen={helpOpen} onClose={() => setHelpOpen(false)} />
        )}
        {welcomeOpen && (
          <WelcomeWizard
            isOpen={welcomeOpen}
            onClose={() => {
              setWelcomeOpen(false);
              setOnboardingDone(true);
              safeSetStorage(ONBOARDING_DONE_KEY, '1');
            }}
            siteMode={siteSettings.siteMode || 'personal'}
            themeMode={themeMode}
            onChangeLanguage={(language) => updateSiteSettings({ language })}
            onChangeSiteMode={(siteMode) => updateSiteSettings({ siteMode })}
            onSetTheme={setThemeAndApply}
            onFinish={handleWelcomeFinish}
          />
        )}
      </Suspense>
    </div>
  );
}

export default App;
