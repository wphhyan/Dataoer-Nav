import React, { useMemo, useEffect, useState, useRef, lazy, Suspense, useCallback } from 'react';
import { LinkItem, Category, SiteSettings, CustomIconItem, CustomIconLibrarySource } from './types';

// Lazy load modal components for better code splitting
const LinkModal = lazy(() => import('./components/modals/LinkModal'));
const CategoryManagerModal = lazy(() => import('./components/modals/CategoryManagerModal'));
const ImportModal = lazy(() => import('./components/modals/ImportModal'));
const ExportModal = lazy(() => import('./components/modals/ExportModal'));
const SettingsModal = lazy(() => import('./components/modals/SettingsModal'));
const SearchConfigModal = lazy(() => import('./components/modals/SearchConfigModal'));
const SyncConflictModal = lazy(() => import('./components/modals/SyncConflictModal'));

/**
 * 空闲预取用到的浏览器 API（`requestIdleCallback` 不一定在 TS 的 DOM 类型里，
 * 也并非所有浏览器都实现，所以要自己声明 + 运行时判空）。
 */
type IdleScheduler = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

// Eagerly load frequently used components
import ContextMenu from './components/layout/ContextMenu';
import Sidebar from './components/layout/Sidebar';
import MainHeader from './components/layout/MainHeader';
import LinkSections from './components/layout/LinkSections';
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
  useCloudSync
} from './hooks';

import {
  ACTIVE_ROUTE_MODE_KEY,
  GITHUB_REPO_URL,
  PRIVATE_CATEGORY_ID
} from './utils/constants';
import { getCategoryScopeIds, getChildCategories, groupLinksBySubcategory, isTopLevelCategory } from './utils/categoryTree';
import { collectAvailableRouteNames, resolveEffectiveRouteName } from './utils/linkRoutes';
import { buildStreamSections, collectStreamVisualLinkIds } from './utils/streamLayout';
import { createStreamAnchorStore } from './utils/streamAnchorStore';
import { applyContentMaxWidthCssVar } from './utils/pageWidth';
import { safeGetStorage, safeSetStorage } from './utils/storage';
import { isSafeBookmarkIconUrl, normalizeSafeHttpUrl } from './utils/urlSafety';

const NOOP = () => {};

function App() {
  // === Core Data & Dialog ===
  const {
    links,
    categories,
    updateData,
    addLink,
    updateLink,
    deleteLink,
    reorderLinks,
    reorderPinnedLinks,
    deleteCategory: deleteCategoryStore,
    deleteCategories: deleteCategoriesStore,
    importData,
    isLoaded,
    hasPersistedData
  } = useDataStore();
  const { notify, confirm } = useDialog();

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
      ...(previewSiteSettings.cardStyle !== undefined ? { cardStyle: previewSiteSettings.cardStyle } : {}),
      ...(previewSiteSettings.accentColor !== undefined ? { accentColor: previewSiteSettings.accentColor } : {}),
      ...(previewSiteSettings.grayScale !== undefined ? { grayScale: previewSiteSettings.grayScale } : {}),
      ...(previewSiteSettings.backgroundImage !== undefined ? { backgroundImage: previewSiteSettings.backgroundImage } : {}),
      ...(previewSiteSettings.backgroundImageEnabled !== undefined ? { backgroundImageEnabled: previewSiteSettings.backgroundImageEnabled } : {}),
      ...(previewSiteSettings.backgroundMotion !== undefined ? { backgroundMotion: previewSiteSettings.backgroundMotion } : {}),
      ...(previewSiteSettings.backgroundBlur !== undefined ? { backgroundBlur: previewSiteSettings.backgroundBlur } : {}),
      ...(previewSiteSettings.backgroundMaskLight !== undefined ? { backgroundMaskLight: previewSiteSettings.backgroundMaskLight } : {}),
      ...(previewSiteSettings.backgroundMaskDark !== undefined ? { backgroundMaskDark: previewSiteSettings.backgroundMaskDark } : {}),
      ...(previewSiteSettings.showGreeting !== undefined ? { showGreeting: previewSiteSettings.showGreeting } : {}),
      ...(previewSiteSettings.showClock !== undefined ? { showClock: previewSiteSettings.showClock } : {}),
      ...(previewSiteSettings.showHitokoto !== undefined ? { showHitokoto: previewSiteSettings.showHitokoto } : {}),
      ...(previewSiteSettings.contentMaxWidth !== undefined ? { contentMaxWidth: previewSiteSettings.contentMaxWidth } : {}),
    };
  }, [siteSettings, previewSiteSettings]);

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
    remoteSiteMode,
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
    searchQuery,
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

  const visibleCategories = useMemo(() => {
    return canRevealHidden ? categories : categories.filter(c => !hiddenCategoryIds.has(c.id));
  }, [categories, canRevealHidden, hiddenCategoryIds]);

  const visibleLinks = useMemo(() => {
    if (canRevealHidden) return links;
    return links.filter(l => !l.hidden && !hiddenCategoryIds.has(l.categoryId));
  }, [links, canRevealHidden, hiddenCategoryIds]);

  useEffect(() => {
    if (canRevealHidden) return;
    if (selectedCategory === 'all' || selectedCategory === PRIVATE_CATEGORY_ID) return;
    if (hiddenCategoryIds.has(selectedCategory)) {
      setSelectedCategory('all');
    }
  }, [canRevealHidden, selectedCategory, hiddenCategoryIds, setSelectedCategory]);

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

  const pinnedLinks = useMemo(() => {
    const filteredPinnedLinks = visibleLinks.filter(l => l.pinned);
    return filteredPinnedLinks.slice().sort((a, b) => {
      if (a.pinnedOrder !== undefined && b.pinnedOrder !== undefined) {
        return a.pinnedOrder - b.pinnedOrder;
      }
      if (a.pinnedOrder !== undefined) return -1;
      if (b.pinnedOrder !== undefined) return 1;
      return a.createdAt - b.createdAt;
    });
  }, [visibleLinks]);

  const displayedLinks = useMemo(() => {
    let result = visibleLinks;

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(l =>
        l.title.toLowerCase().includes(q) ||
        l.url.toLowerCase().includes(q) ||
        (l.description && l.description.toLowerCase().includes(q)) ||
        (l.note && l.note.toLowerCase().includes(q)) ||
        (l.routes && l.routes.some(r => r.name.toLowerCase().includes(q) || r.url.toLowerCase().includes(q)))
      );
    }

    // 父分类聚合：包含自身与所有子分类的链接
    if (selectedCategory !== 'all' && selectedCategory !== PRIVATE_CATEGORY_ID) {
      const scopeIds = new Set(getCategoryScopeIds(categories, selectedCategory));
      result = result.filter(l => scopeIds.has(l.categoryId));
    }

    return result.slice().sort((a, b) => {
      const aOrder = a.order !== undefined ? a.order : a.createdAt;
      const bOrder = b.order !== undefined ? b.order : b.createdAt;
      return aOrder - bOrder;
    });
  }, [visibleLinks, selectedCategory, searchQuery, categories]);

  const activeDisplayedLinks = isPrivateView ? displayedPrivateLinks : displayedLinks;

  const streamSections = useMemo(
    () => (isStreamMode ? buildStreamSections(visibleCategories, visibleLinks) : []),
    [isStreamMode, visibleCategories, visibleLinks]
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
    if (!searchQuery && selectedCategory !== 'all' && selectedCategory !== PRIVATE_CATEGORY_ID) {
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
    if (!ensureEditable('修改数据')) return;
    updateData(nextLinks, nextCategories);
  }, [ensureEditable, updateData]);

  const reorderLinksGuarded = useCallback((activeId: string, overId: string, targetCategory: string) => {
    if (!ensureEditable('排序')) return;
    reorderLinks(activeId, overId, targetCategory);
  }, [ensureEditable, reorderLinks]);

  const reorderPinnedLinksGuarded = useCallback((activeId: string, overId: string) => {
    if (!ensureEditable('排序')) return;
    reorderPinnedLinks(activeId, overId);
  }, [ensureEditable, reorderPinnedLinks]);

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
    updateData: updateDataForMutations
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
    togglePinFromContextMenu,
    toggleHiddenFromContextMenu,
    duplicateLinkFromContextMenu,
    moveLinkFromContextMenu
  } = useContextMenu({
    links,
    categories,
    updateData: updateDataForMutations,
    onEditLink: (link) => {
      if (!ensureEditable('编辑')) return;
      openEditLinkModal(link);
    },
    isBatchEditMode,
    activeRouteName: resolvedRoute.routeName
  });

  const {
    isSortingMode,
    isSortingPinned,
    isSortingCategory,
    startSorting,
    saveSorting,
    cancelSorting,
    startPinnedSorting,
    savePinnedSorting,
    cancelPinnedSorting,
    handleCategoryReorder,
    handlePinnedReorder
  } = useSorting({
    links,
    categories,
    selectedCategory,
    isStreamMode,
    updateData: updateDataForMutations,
    reorderLinks: reorderLinksGuarded,
    reorderPinnedLinks: reorderPinnedLinksGuarded
  });

  // 父分类是聚合视图（含子分类链接），跨分类拖拽排序语义不明确，因此父分类下不提供排序
  const selectedCategoryHasChildren = useMemo(
    () => getChildCategories(visibleCategories, selectedCategory).length > 0,
    [visibleCategories, selectedCategory]
  );
  const canSortPinned = !isReadOnly
    && !isPrivateView
    && !searchQuery
    && pinnedLinks.length > 1
    && (isStreamMode || selectedCategory === 'all');
  const canSortCategory = !isStreamMode
    && selectedCategory !== 'all'
    && !isReadOnly
    && selectedCategory !== PRIVATE_CATEGORY_ID
    && !selectedCategoryHasChildren
    && displayedLinks.length > 1;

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

  // === Idle Modal Prefetch (skipped for read-only visitors) ===
  useEffect(() => {
    if (!isLoaded || !initialCloudCheckDone || isReadOnly || (siteSettings.siteMode === 'webmaster' && !webmasterUnlocked)) {
      return;
    }

    let cancelled = false;
    let idleHandle: number | undefined;
    let timerHandle: ReturnType<typeof setTimeout> | undefined;

    const prefetchModals = () => {
      if (cancelled) return;
      void import('./components/modals/LinkModal');
      void import('./components/modals/CategoryManagerModal');
      void import('./components/modals/ImportModal');
      void import('./components/modals/ExportModal');
      void import('./components/modals/SettingsModal');
      void import('./components/modals/SearchConfigModal');
      void import('./components/modals/SyncConflictModal');
    };

    const scheduleIdlePrefetch = () => {
      if (cancelled) return;
      const idleWindow = window as IdleScheduler;
      if (typeof idleWindow.requestIdleCallback === 'function') {
        idleHandle = idleWindow.requestIdleCallback(prefetchModals, { timeout: 2500 });
      } else {
        timerHandle = setTimeout(prefetchModals, 1500);
      }
    };

    if (document.readyState === 'complete') {
      scheduleIdlePrefetch();
    } else {
      window.addEventListener('load', scheduleIdlePrefetch, { once: true });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('load', scheduleIdlePrefetch);
      const idleWindow = window as IdleScheduler;
      if (idleHandle !== undefined && typeof idleWindow.cancelIdleCallback === 'function') {
        idleWindow.cancelIdleCallback(idleHandle);
      }
      if (timerHandle !== undefined) clearTimeout(timerHandle);
    };
  }, [isLoaded, initialCloudCheckDone, isReadOnly, siteSettings.siteMode, webmasterUnlocked]);

  // === Link & Category Handlers ===
  const handleImportConfirm = (newLinks: LinkItem[], newCategories: Category[]) => {
    if (!ensureEditable('导入')) return;
    importData(newLinks, newCategories);
    setIsImportModalOpen(false);
    notify(`成功导入 ${newLinks.length} 个新书签!`, 'success');
  };

  const handleAddLink = (data: Omit<LinkItem, 'id' | 'createdAt'>) => {
    if (!ensureEditable('添加')) return;
    addLink(data);
    setPrefillLink(undefined);
  };

  const handleEditLink = (data: Omit<LinkItem, 'id' | 'createdAt'>) => {
    if (!ensureEditable('编辑')) return;
    if (!editingLink) return;
    updateLink({ ...data, id: editingLink.id });
    setEditingLink(undefined);
  };

  const handleDeleteLink = async (id: string) => {
    if (!ensureEditable('删除')) return;
    const shouldDelete = await confirm({
      title: '删除链接',
      message: '确定删除此链接吗？',
      confirmText: '删除',
      cancelText: '取消',
      variant: 'danger'
    });

    if (shouldDelete) {
      deleteLink(id);
    }
  };

  const handleAddLinkRequest = useCallback(() => {
    if (!ensureEditable('添加')) return;
    if (isPrivateView) {
      openPrivateAddModal();
      return;
    }
    openAddLinkModal();
  }, [ensureEditable, isPrivateView, openPrivateAddModal, openAddLinkModal]);

  const handleAddLinkInCategory = useCallback((categoryId: string) => {
    if (!ensureEditable('添加')) return;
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

  const handleOpenCategoryManager = useCallback(() => {
    if (!ensureEditable('管理分类')) return;
    setIsCatManagerOpen(true);
  }, [ensureEditable, setIsCatManagerOpen]);

  const handleOpenSettings = useCallback(() => {
    setIsSettingsModalOpen(true);
  }, [setIsSettingsModalOpen]);

  const handleOpenSearchConfig = useCallback(() => {
    setIsSearchConfigModalOpen(true);
  }, [setIsSearchConfigModalOpen]);

  const handleStartPinnedSorting = useCallback(() => {
    if (!ensureEditable('排序')) return;
    startPinnedSorting();
  }, [ensureEditable, startPinnedSorting]);

  const handleStartSelectedCategorySorting = useCallback(() => {
    if (!isPrivateView) {
      if (!ensureEditable('排序')) return;
      startSorting(selectedCategory);
    }
  }, [isPrivateView, ensureEditable, startSorting, selectedCategory]);

  const handleStartStreamCategorySorting = useCallback((categoryId: string) => {
    if (!ensureEditable('排序')) return;
    startSorting(categoryId);
  }, [ensureEditable, startSorting]);

  const handleLinkEdit = useCallback((link: LinkItem) => {
    if (!ensureEditable('编辑')) return;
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

  const handleUpdateCategories = (newCats: Category[]) => {
    if (!ensureEditable('修改分类')) return;
    updateData(links, newCats);
  };

  const handleDeleteCategory = (catId: string) => {
    if (!ensureEditable('删除分类')) return;
    deleteCategoryStore(catId);
  };

  const handleDeleteCategories = (catIds: string[]) => {
    if (!ensureEditable('删除分类')) return;
    deleteCategoriesStore(catIds);
  };

  const handleUpdateCustomIcons = useCallback((nextIcons: CustomIconItem[]) => {
    if (!ensureEditable('编辑自定义图标')) return;
    updateSiteSettings({ customIcons: nextIcons });
  }, [ensureEditable, updateSiteSettings]);

  const handleUpdateCustomIconLibraries = useCallback((nextLibraries: CustomIconLibrarySource[]) => {
    if (!ensureEditable('管理图标库')) return;
    updateSiteSettings({ customIconLibraries: nextLibraries });
  }, [ensureEditable, updateSiteSettings]);

  // === Bookmarklet URL Handler ===
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const addUrl = urlParams.get('add_url');
    if (addUrl) {
      const addTitle = urlParams.get('add_title') || '';
      window.history.replaceState({}, '', window.location.pathname);
      if (!ensureEditable('添加')) {
        return;
      }
      const safeAddUrl = normalizeSafeHttpUrl(addUrl);
      if (!safeAddUrl) {
        notify('仅支持 http:// 或 https:// 协议的链接', 'warning');
        return;
      }
      if (selectedCategory === PRIVATE_CATEGORY_ID) {
        if (!isPrivateUnlocked) {
          notify('请先解锁隐私分组', 'warning');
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
      setPrefillLink({
        title: addTitle,
        url: safeAddUrl,
        categoryId: fallbackCategoryId
      });
      setEditingLink(undefined);
      openAddLinkModal();
    }
  }, [
    ensureEditable,
    setPrefillLink,
    setEditingLink,
    openAddLinkModal,
    categories,
    selectedCategory,
    notify,
    isPrivateUnlocked,
    openPrivateAddModal
  ]);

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
  const backgroundMotion = effectiveSiteSettings.backgroundMotion ?? false;
  const backgroundBlur = effectiveSiteSettings.backgroundBlur ?? 0;
  const backgroundMaskLight = effectiveSiteSettings.backgroundMaskLight ?? 15;
  const backgroundMaskDark = effectiveSiteSettings.backgroundMaskDark ?? 55;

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

        {isImportModalOpen && (
          <ImportModal
            isOpen={isImportModalOpen}
            onClose={() => setIsImportModalOpen(false)}
            existingLinks={links}
            categories={categories}
            onImport={handleImportConfirm}
            onImportSearchConfig={restoreSearchConfig}
            onImportAIConfig={restoreAIConfig}
            closeOnBackdrop={closeOnBackdrop}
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
              if (!ensureEditable('保存设置')) return;
              saveAIConfig(nextConfig, nextSiteSettings);
              setPreviewSiteSettings(null);
            }}
            onPreviewSiteSettings={setPreviewSiteSettings}
            links={links}
            onUpdateLinks={(newLinks) => updateDataForMutations(newLinks, categories)}
            onOpenImport={() => {
              if (!ensureEditable('导入')) return;
              setIsImportModalOpen(true);
            }}
            onOpenExport={() => setIsExportModalOpen(true)}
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
      </Suspense>

      {/* Sync Status Indicator - Fixed bottom right */}
      <div className="fixed bottom-4 right-4 z-30">
        <SyncStatusIndicator
          status={isReadOnly && (syncStatus === 'error' || syncStatus === 'pending') ? 'idle' : syncStatus}
          errorMessage={syncError}
          lastSyncTime={lastSyncTime}
          onManualSync={isReadOnly ? undefined : () => {
            if (!ensureEditable('同步')) return;
            handleManualSync();
          }}
          onManualPull={handleManualPull}
        />
      </div>

      {/* Sidebar Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 lg:hidden backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
        />
      )}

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
      />

      {/* Main Content */}
      <main className={`flex-1 flex flex-col h-full overflow-hidden relative ${toneClasses.bg}`}>
        <div
          className="absolute inset-0 pointer-events-none overflow-hidden"
          style={{ contain: 'strict' }}
        >
          {useCustomBackground && (
            <>
              <div
                className="absolute bg-center bg-cover transition-[filter] duration-200"
                style={{
                  inset: backgroundBlur > 0 ? `-${Math.min(48, backgroundBlur * 2)}px` : '0px',
                  backgroundImage: `url("${safeBackgroundImage}")`,
                  filter: backgroundBlur > 0 ? `blur(${backgroundBlur}px)` : undefined,
                  transform: 'translateZ(0)'
                }}
              />
              <div
                className="absolute inset-0 dark:hidden"
                style={{ backgroundColor: `rgba(248, 250, 252, ${backgroundMaskLight / 100})` }}
              />
              <div
                className="absolute inset-0 hidden dark:block"
                style={{ backgroundColor: `rgba(5, 7, 15, ${backgroundMaskDark / 100})` }}
              />
            </>
          )}

          {/* Light Mode Background */}
          <div className={`absolute inset-0 dark:hidden ${useCustomBackground ? 'bg-transparent' : 'bg-[#f8fafc]'}`}>
            {backgroundMotion && (
              <>
                <div
                  className="absolute left-[4%] top-[6%] w-[520px] h-[520px] rounded-full animate-glow-drift"
                  style={{ background: 'radial-gradient(circle, rgb(var(--accent-color) / 0.16) 0%, rgb(var(--accent-color) / 0.05) 45%, transparent 72%)' }}
                ></div>
                <div
                  className="absolute right-[6%] top-[16%] w-[440px] h-[440px] rounded-full animate-glow-drift-alt"
                  style={{ background: 'radial-gradient(circle, rgb(var(--accent-color) / 0.10) 0%, rgb(var(--accent-color) / 0.03) 45%, transparent 72%)' }}
                ></div>
                <div
                  className="absolute left-[28%] bottom-[6%] w-[560px] h-[560px] rounded-full opacity-70 animate-glow-drift-slow"
                  style={{ background: 'radial-gradient(circle, rgb(var(--accent-color) / 0.14) 0%, rgb(var(--accent-color) / 0.04) 45%, transparent 72%)' }}
                ></div>
              </>
            )}
          </div>

          {/* Dark Mode Atmosphere */}
          <div className={`absolute inset-0 hidden dark:block ${useCustomBackground ? 'bg-transparent' : 'bg-[#0b1120]'}`}></div>
          {backgroundMotion && (
            <div
              className="absolute -inset-[8%] hidden dark:block animate-aurora-shift"
              style={{
                backgroundImage:
                  'radial-gradient(680px 420px at 14% 22%, rgb(var(--accent-color) / 0.15), transparent 62%), radial-gradient(560px 360px at 82% 18%, rgba(56,189,248,0.18), transparent 60%), radial-gradient(520px 320px at 54% 58%, rgb(var(--accent-color) / 0.08), transparent 70%), radial-gradient(820px 520px at 50% 88%, rgb(var(--accent-color) / 0.10), transparent 70%)'
              }}
            ></div>
          )}
        </div>

        <div className="relative z-10 flex flex-col h-full">
          <MainHeader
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
            onStartCategorySorting={handleStartSelectedCategorySorting}
            onSavePinnedSorting={savePinnedSorting}
            onCancelPinnedSorting={cancelPinnedSorting}
            onSaveCategorySorting={saveSorting}
            onCancelCategorySorting={cancelSorting}
            onAddLink={handleAddLinkRequest}
            onOpenSettings={handleOpenSettings}
          />

          <LinkSections
            linksCount={visibleLinks.length}
            pinnedLinks={pinnedLinks}
            displayedLinks={isStreamBrowsing ? streamDisplayedLinks : activeDisplayedLinks}
            allVisibleLinks={visibleLinks}
            streamSections={streamSections}
            selectedCategory={selectedCategory}
            searchQuery={searchQuery}
            categories={visibleCategories}
            siteTitle={siteSettings.title}
            siteCardStyle={effectiveSiteSettings.cardStyle}
            navigationLayout={navigationLayout}
            contentMaxWidth={effectiveSiteSettings.contentMaxWidth}
            activeRouteName={resolvedRoute.routeName}
            streamAnchorStore={streamAnchorStore}
            scrollRequest={scrollRequest}
            showGreeting={effectiveSiteSettings.showGreeting ?? true}
            showClock={effectiveSiteSettings.showClock ?? true}
            showHitokoto={effectiveSiteSettings.showHitokoto ?? true}
            isSortingPinned={isSortingPinned}
            isSortingMode={isSortingMode}
            isBatchEditMode={effectiveIsBatchEditMode}
            selectedLinksCount={effectiveSelectedLinksCount}
            onPinnedReorder={handlePinnedReorder}
            onCategoryReorder={handleCategoryReorder}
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
            onStartPinnedSorting={handleStartPinnedSorting}
            onStartCategorySorting={handleStartStreamCategorySorting}
            onSavePinnedSorting={savePinnedSorting}
            onCancelPinnedSorting={cancelPinnedSorting}
            onSaveCategorySorting={saveSorting}
            onCancelCategorySorting={cancelSorting}
            onExitPrivateView={handleExitPrivateView}
            onClearSearch={handleClearSearch}
            readOnly={isReadOnly}
            isPrivateUnlocked={isPrivateUnlocked}
            onPrivateUnlock={handleUnlockPrivateVault}
            privateUnlockHint={privateUnlockHint}
            privateUnlockSubHint={privateUnlockSubHint}
          />
        </div>
      </main>

      {/* Link Modal */}
      <Suspense fallback={null}>
        {isModalOpen && (
          <LinkModal
            isOpen={isModalOpen}
            onClose={closeLinkModal}
            onSave={editingLink ? handleEditLink : handleAddLink}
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
        onTogglePin={togglePinFromContextMenu}
        onToggleHidden={toggleHiddenFromContextMenu}
      />
    </div>
  );
}

export default App;
