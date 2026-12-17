import React from 'react';
import { createPortal } from 'react-dom';
import {
  Pin,
  Trash2,
  CheckSquare,
  Upload,
  Search,
  X,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Plus,
  ArrowUpDown,
  ArrowUp,
  CheckCircle,
  ArrowLeft,
  Activity
} from 'lucide-react';
import { CardStyle, Category, LinkItem, NavigationLayout } from '../../types';
import { PRIVATE_CATEGORY_ID, SUBCATEGORY_COLLAPSED_GROUPS_KEY } from '../../utils/constants';
import { flattenCategoryTree, groupLinksBySubcategory } from '../../utils/categoryTree';
import {
  areAllSubgroupsCollapsed,
  buildSubgroupCollapseKey,
  setAllSubgroupsCollapsed,
  toggleSubgroupCollapsed
} from '../../utils/subgroupCollapse';
import {
  buildStreamSections,
  estimateStreamSectionHeight,
  getStreamCollapseKey,
  getStreamSectionDomId,
  resolveActiveStreamAnchor,
  STREAM_COLLAPSE_SCOPE,
  StreamAnchorPosition,
  StreamCategorySection
} from '../../utils/streamLayout';
import { StreamAnchorStore } from '../../utils/streamAnchorStore';
import {
  CONTENT_WIDTH_CSS_VAR,
  CONTENT_WIDTH_DEFAULT,
  getCardGridTemplateColumns,
  getContentMaxWidthCss,
  MAIN_SCROLL_CONTAINER_ID
} from '../../utils/pageWidth';
import { safeGetJsonStorage, safeSetJsonStorage } from '../../utils/storage';
import Icon from '../ui/Icon';
import LinkCard from '../ui/LinkCard';
import { useDialog } from '../ui/DialogProvider';
import { HealthResult } from '../../utils/healthCheck';

const SortableLinkGrid = React.lazy(() => import('../ui/SortableLinkGrid'));

interface HitokotoPayload {
  hitokoto: string;
  from?: string;
  from_who?: string | null;
}

const HITOKOTO_CACHE_KEY = 'ynav_hitokoto_cache_v1';

const getTodayKey = () => {
  return new Date().toLocaleDateString('sv-SE');
};

interface LinkSectionsProps {
  linksCount: number;
  pinnedLinks: LinkItem[];
  displayedLinks: LinkItem[];
  allVisibleLinks?: LinkItem[];
  streamSections?: StreamCategorySection[];
  selectedCategory: string;
  searchQuery: string;
  categories: Category[];
  siteTitle: string;
  siteCardStyle: CardStyle;
  navigationLayout?: NavigationLayout;
  contentMaxWidth?: number;
  activeRouteName?: string | null;
  streamAnchorStore?: StreamAnchorStore;
  activeStreamAnchor?: string;
  scrollRequest?: { targetId: string; nonce: number } | null;
  showGreeting?: boolean;
  showClock?: boolean;
  showHitokoto?: boolean;
  isSortingPinned: boolean;
  isSortingMode: string | null;
  isBatchEditMode: boolean;
  selectedLinksCount: number;
  selectedLinks: Set<string>;
  onPinnedReorder: (activeId: string, overId: string) => void;
  onCategoryReorder: (activeId: string, overId: string) => void;
  onToggleBatchEditMode: () => void;
  onBatchDelete: () => void;
  onBatchPin: () => void;
  onSelectAll: () => void;
  onBatchMove: (targetCategoryId: string) => void;
  onAddLink: () => void;
  onAddLinkInCategory?: (categoryId: string) => void;
  onLinkSelect: (id: string, event?: React.MouseEvent) => void;
  onLinkContextMenu: (e: React.MouseEvent, link: LinkItem) => void;
  onLinkEdit: (link: LinkItem) => void;
  onActiveStreamAnchorChange?: (anchorId: string) => void;
  onCollapsedSubgroupsChange?: (keys: Set<string>) => void;
  onStartPinnedSorting?: () => void;
  onStartCategorySorting?: (categoryId: string) => void;
  onSavePinnedSorting?: () => void;
  onCancelPinnedSorting?: () => void;
  onSaveCategorySorting?: () => void;
  onCancelCategorySorting?: () => void;
  onExitPrivateView?: () => void;
  onClearSearch?: () => void;
  readOnly?: boolean;
  isPrivateUnlocked: boolean;
  onPrivateUnlock: (password?: string) => Promise<boolean>;
  privateUnlockHint: string;
  privateUnlockSubHint?: string;
  availableTags?: Array<{ tag: string; count: number }>;
  selectedTags?: string[];
  tagFilterMode?: 'and' | 'or';
  healthMap?: Record<string, HealthResult>;
  healthTotalCount?: number;
  healthCheckedCount?: number;
  healthProblemCount?: number;
  isHealthChecking?: boolean;
  healthProgress?: { done: number; total: number } | null;
  healthError?: string | null;
  onRunHealthCheckCurrent?: () => void;
  onRunHealthCheckAll?: () => void;
  onClearHealthResults?: () => void;
  onToggleTag?: (tag: string) => void;
  onClearTags?: () => void;
  onTagFilterModeChange?: (mode: 'and' | 'or') => void;
}

const ClockWidget: React.FC = React.memo(() => {
  const [time, setTime] = React.useState(() => new Date());

  React.useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const now = new Date();
    const msUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 20;
    const timeoutId = setTimeout(() => {
      setTime(new Date());
      intervalId = setInterval(() => setTime(new Date()), 60_000);
    }, Math.max(50, msUntilNextMinute));

    return () => {
      clearTimeout(timeoutId);
      if (intervalId !== null) clearInterval(intervalId);
    };
  }, []);

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
  };

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
  };

  return (
    <div className="flex flex-col items-end pointer-events-none select-none">
      <div className="text-4xl font-mono font-bold text-slate-800 dark:text-slate-100 tracking-tight leading-none bg-clip-text text-transparent bg-gradient-to-br from-slate-700 to-slate-900 dark:from-white dark:to-slate-400">
        {formatTime(time)}
      </div>
      <div className="text-xs font-medium text-accent mt-1 opacity-80">
        {formatDate(time)}
      </div>
    </div>
  );
});

const StreamBackToTopButton: React.FC<{
  visibleRef: React.MutableRefObject<((visible: boolean) => void) | null>;
  onBackToTop: () => void;
}> = React.memo(({ visibleRef, onBackToTop }) => {
  const [visible, setVisible] = React.useState(false);

  React.useEffect(() => {
    visibleRef.current = setVisible;
    return () => {
      visibleRef.current = null;
    };
  }, [visibleRef]);

  if (!visible) return null;

  return (
    <button
      type="button"
      onClick={onBackToTop}
      className="fixed bottom-16 right-4 z-30 h-9 w-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md text-slate-600 dark:text-slate-300 hover:text-accent hover:border-accent/50 flex items-center justify-center transition-colors duration-150"
      title="回到顶部"
      aria-label="回到顶部"
    >
      <ArrowUp size={16} />
    </button>
  );
});

const LinkSections: React.FC<LinkSectionsProps> = ({
  linksCount,
  pinnedLinks,
  displayedLinks,
  allVisibleLinks,
  streamSections: propStreamSections,
  selectedCategory,
  searchQuery,
  categories,
  siteTitle,
  siteCardStyle,
  navigationLayout = 'stream',
  contentMaxWidth = CONTENT_WIDTH_DEFAULT,
  activeRouteName = null,
  streamAnchorStore,
  activeStreamAnchor = 'all',
  scrollRequest,
  showGreeting = true,
  showClock = true,
  showHitokoto = true,
  isSortingPinned,
  isSortingMode,
  isBatchEditMode,
  selectedLinksCount,
  selectedLinks,
  onPinnedReorder,
  onCategoryReorder,
  onToggleBatchEditMode,
  onBatchDelete,
  onBatchPin,
  onSelectAll,
  onBatchMove,
  onAddLink,
  onAddLinkInCategory,
  onLinkSelect,
  onLinkContextMenu,
  onLinkEdit,
  onActiveStreamAnchorChange,
  onCollapsedSubgroupsChange,
  onStartPinnedSorting,
  onStartCategorySorting,
  onSavePinnedSorting,
  onCancelPinnedSorting,
  onSaveCategorySorting,
  onCancelCategorySorting,
  onExitPrivateView,
  onClearSearch,
  readOnly = false,
  isPrivateUnlocked,
  onPrivateUnlock,
  privateUnlockHint,
  privateUnlockSubHint,
  availableTags,
  selectedTags,
  tagFilterMode,
  healthMap,
  healthTotalCount,
  healthCheckedCount,
  healthProblemCount,
  isHealthChecking = false,
  healthProgress,
  healthError,
  onRunHealthCheckCurrent,
  onRunHealthCheckAll,
  onClearHealthResults,
  onToggleTag,
  onClearTags,
  onTagFilterModeChange
}) => {
  const tagCounts: Array<{ tag: string; count: number }> = availableTags ?? [];
  const selectedTagList: string[] = selectedTags ?? [];
  const tagMode: 'and' | 'or' = tagFilterMode ?? 'and';
  const healthResults: Record<string, HealthResult> = healthMap ?? {};
  const totalHealthLinks = healthTotalCount ?? 0;
  const checkedHealthLinks = healthCheckedCount ?? 0;
  const problemHealthLinks = healthProblemCount ?? 0;
  const isPrivateCategory = selectedCategory === PRIVATE_CATEGORY_ID;
  const isStreamView = navigationLayout === 'stream' && !isPrivateCategory && !searchQuery.trim();
  const showPinnedSection = !isStreamView && pinnedLinks.length > 0 && !searchQuery && (selectedCategory === 'all');
  const showMainSection = !isStreamView && (selectedCategory !== 'all' || Boolean(searchQuery));
  const isCompactView = siteCardStyle === 'compact';
  const gridClassName = '';
  const gridStyle = React.useMemo<React.CSSProperties>(
    () => ({ gridTemplateColumns: getCardGridTemplateColumns(siteCardStyle) }),
    [siteCardStyle]
  );
  const gridGapClassName = isCompactView ? 'gap-2.5 sm:gap-3' : 'gap-4';
  const { notify } = useDialog();
  const [hitokoto, setHitokoto] = React.useState<HitokotoPayload | null>(null);
  const [isHitokotoLoading, setIsHitokotoLoading] = React.useState(false);
  const hitokotoFetchingRef = React.useRef(false);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const contentWrapperRef = React.useRef<HTMLDivElement | null>(null);
  const clickLockRef = React.useRef<{ targetId: string; until: number } | null>(null);
  const lastActiveAnchorRef = React.useRef<string>(
    streamAnchorStore ? streamAnchorStore.getSnapshot() : activeStreamAnchor
  );
  const anchorsCacheRef = React.useRef<StreamAnchorPosition[]>([]);
  const metricsCacheRef = React.useRef({ clientHeight: 0, scrollHeight: 0 });
  const setBackToTopVisibleRef = React.useRef<((visible: boolean) => void) | null>(null);
  const lastShowBackToTopRef = React.useRef(false);
  const moveMenuButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const moveMenuCloseTimeoutRef = React.useRef<number | null>(null);
  const [moveMenuOpen, setMoveMenuOpen] = React.useState(false);
  const [moveMenuPosition, setMoveMenuPosition] = React.useState<{ top?: number; bottom?: number; left: number }>({ top: 0, left: 0 });
  const [privatePassword, setPrivatePassword] = React.useState('');
  const [privateUnlockError, setPrivateUnlockError] = React.useState<string | null>(null);
  const [isPrivateUnlocking, setIsPrivateUnlocking] = React.useState(false);
  const [collapsedSubgroups, setCollapsedSubgroups] = React.useState<Set<string>>(() => {
    const parsed = safeGetJsonStorage<string[]>(SUBCATEGORY_COLLAPSED_GROUPS_KEY, []);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  });
  const lastHandledNonceRef = React.useRef<number>(0);
  const categoriesRef = React.useRef(categories);
  categoriesRef.current = categories;
  const collapsedSubgroupsRef = React.useRef(collapsedSubgroups);
  collapsedSubgroupsRef.current = collapsedSubgroups;

  React.useEffect(() => {
    onCollapsedSubgroupsChange?.(collapsedSubgroups);
  }, [collapsedSubgroups, onCollapsedSubgroupsChange]);

  React.useEffect(() => {
    if (!streamAnchorStore) {
      lastActiveAnchorRef.current = activeStreamAnchor;
    }
  }, [streamAnchorStore, activeStreamAnchor]);

  const publishActiveAnchor = React.useCallback((nextAnchor: string) => {
    lastActiveAnchorRef.current = nextAnchor;
    if (streamAnchorStore) {
      streamAnchorStore.setAnchor(nextAnchor);
    } else {
      onActiveStreamAnchorChange?.(nextAnchor);
    }
  }, [streamAnchorStore, onActiveStreamAnchorChange]);

  const updateBackToTop = React.useCallback((nextShow: boolean) => {
    if (nextShow === lastShowBackToTopRef.current) return;
    lastShowBackToTopRef.current = nextShow;
    setBackToTopVisibleRef.current?.(nextShow);
  }, []);

  const computedStreamSections = React.useMemo(() => {
    if (!isStreamView) return [];
    if (propStreamSections) return propStreamSections;
    return buildStreamSections(categories, allVisibleLinks || displayedLinks);
  }, [isStreamView, propStreamSections, categories, allVisibleLinks, displayedLinks]);

  const measureAnchors = React.useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) {
      anchorsCacheRef.current = [];
      metricsCacheRef.current = { clientHeight: 0, scrollHeight: 0 };
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const scrollTop = container.scrollTop;
    const anchorEls = container.querySelectorAll('[data-stream-anchor]');
    const nextAnchors: StreamAnchorPosition[] = [];
    anchorEls.forEach((node) => {
      const el = node as HTMLElement;
      const id = el.dataset.streamAnchor || '';
      if (!id) return;
      nextAnchors.push({
        id,
        top: scrollTop + (el.getBoundingClientRect().top - containerRect.top),
      });
    });
    anchorsCacheRef.current = nextAnchors;
    metricsCacheRef.current = {
      clientHeight: container.clientHeight,
      scrollHeight: container.scrollHeight,
    };
  }, []);

  React.useEffect(() => {
    if (!isPrivateCategory) {
      setPrivatePassword('');
      setPrivateUnlockError(null);
      setIsPrivateUnlocking(false);
    }
  }, [isPrivateCategory]);

  /**
   * 父分类视图：按子分类分块展示卡片。
   * 纯逻辑在 groupLinksBySubcategory 里（可单测），这里只负责"什么时候分块"：
   * 搜索时保持平铺（跨分类结果更好扫读），'all' 与隐私分组不分块。
   */
  const categoryGroups = React.useMemo(() => {
    if (searchQuery) return null;
    if (selectedCategory === 'all' || selectedCategory === PRIVATE_CATEGORY_ID) return null;
    return groupLinksBySubcategory(categories, selectedCategory, displayedLinks);
  }, [searchQuery, selectedCategory, categories, displayedLinks]);

  const renderLinkCard = (link: LinkItem) => (
    <LinkCard
      key={link.id}
      link={link}
      siteCardStyle={siteCardStyle}
      activeRouteName={activeRouteName}
      isBatchEditMode={isBatchEditMode}
      isSelected={selectedLinks.has(link.id)}
      readOnly={readOnly}
      health={healthResults[link.id] || null}
      onSelect={onLinkSelect}
      onContextMenu={onLinkContextMenu}
      onEdit={onLinkEdit}
    />
  );

  const handleToggleSubgroup = (groupId: string) => {
    const key = buildSubgroupCollapseKey(selectedCategory, groupId);
    setCollapsedSubgroups((prev) => {
      const next = toggleSubgroupCollapsed(prev, key);
      safeSetJsonStorage(SUBCATEGORY_COLLAPSED_GROUPS_KEY, Array.from(next));
      return next;
    });
  };

  const subgroupIds = React.useMemo(
    () => (categoryGroups ? categoryGroups.map((g) => g.id) : []),
    [categoryGroups]
  );
  const allSubgroupsCollapsed = React.useMemo(
    () => areAllSubgroupsCollapsed(selectedCategory, subgroupIds, collapsedSubgroups),
    [selectedCategory, subgroupIds, collapsedSubgroups]
  );

  const handleToggleAllSubgroups = () => {
    if (subgroupIds.length === 0) return;
    setCollapsedSubgroups((prev) => {
      const next = setAllSubgroupsCollapsed(selectedCategory, subgroupIds, prev, !allSubgroupsCollapsed);
      safeSetJsonStorage(SUBCATEGORY_COLLAPSED_GROUPS_KEY, Array.from(next));
      return next;
    });
  };

  const handleToggleStreamBlock = (categoryId: string) => {
    const key = getStreamCollapseKey(categoryId);
    setCollapsedSubgroups((prev) => {
      const next = toggleSubgroupCollapsed(prev, key);
      safeSetJsonStorage(SUBCATEGORY_COLLAPSED_GROUPS_KEY, Array.from(next));
      return next;
    });
  };

  const handleToggleAllStreamChildren = (childIds: string[], collapseAll: boolean) => {
    if (childIds.length === 0) return;
    setCollapsedSubgroups((prev) => {
      const next = setAllSubgroupsCollapsed(STREAM_COLLAPSE_SCOPE, childIds, prev, collapseAll);
      safeSetJsonStorage(SUBCATEGORY_COLLAPSED_GROUPS_KEY, Array.from(next));
      return next;
    });
  };

  const scrollToStreamTarget = React.useCallback((targetId: string, waitTwoFrames = false) => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const performScroll = () => {
      const activeContainer = scrollContainerRef.current;
      if (!activeContainer) return;
      if (targetId === 'all') {
        activeContainer.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      const targetEl = document.getElementById(getStreamSectionDomId(targetId));
      if (!targetEl) return;
      const containerRect = activeContainer.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      const nextTop = Math.max(0, activeContainer.scrollTop + (targetRect.top - containerRect.top) - 16);
      activeContainer.scrollTo({ top: nextTop, behavior: 'auto' });
    };

    requestAnimationFrame(() => {
      if (waitTwoFrames) {
        requestAnimationFrame(performScroll);
      } else {
        performScroll();
      }
    });
  }, []);

  // 处理点击侧边栏后的锚点定位与折叠自动展开
  React.useEffect(() => {
    if (!isStreamView || !scrollRequest) return;
    if (lastHandledNonceRef.current === scrollRequest.nonce) return;
    lastHandledNonceRef.current = scrollRequest.nonce;

    const { targetId } = scrollRequest;
    let expandedAny = false;

    if (targetId !== 'all') {
      const targetCat = categoriesRef.current.find((c) => c.id === targetId);
      const keysToExpand = [getStreamCollapseKey(targetId)];
      if (targetCat?.parentId) {
        keysToExpand.push(getStreamCollapseKey(targetCat.parentId));
      }
      if (keysToExpand.some((k) => collapsedSubgroupsRef.current.has(k))) {
        expandedAny = true;
        setCollapsedSubgroups((prev) => {
          const next = new Set(prev);
          keysToExpand.forEach((k) => next.delete(k));
          safeSetJsonStorage(SUBCATEGORY_COLLAPSED_GROUPS_KEY, Array.from(next));
          return next;
        });
      }
    }

    publishActiveAnchor(targetId);
    clickLockRef.current = { targetId, until: Date.now() + 800 };
    scrollToStreamTarget(targetId, expandedAny);
  }, [isStreamView, scrollRequest, publishActiveAnchor, scrollToStreamTarget]);

  // 结构或可视高度变动时重建锚点缓存（含 content-visibility 展开引起的变化）
  React.useEffect(() => {
    if (!isStreamView) {
      anchorsCacheRef.current = [];
      metricsCacheRef.current = { clientHeight: 0, scrollHeight: 0 };
      return;
    }

    let rafId: number | null = requestAnimationFrame(() => {
      rafId = null;
      measureAnchors();
    });

    const scheduleMeasure = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        measureAnchors();
      });
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(scheduleMeasure);
      if (scrollContainerRef.current) resizeObserver.observe(scrollContainerRef.current);
      if (contentWrapperRef.current) resizeObserver.observe(contentWrapperRef.current);
    }

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
    };
  }, [
    isStreamView,
    computedStreamSections,
    pinnedLinks.length,
    siteCardStyle,
    contentMaxWidth,
    collapsedSubgroups,
    showGreeting,
    showClock,
    isBatchEditMode,
    measureAnchors
  ]);

  // 瀑布流滚动监听（仅读 cached 几何坐标与 scrollTop，零布局重排）
  React.useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container || !isStreamView) {
      updateBackToTop(false);
      return;
    }

    let rafId: number | null = null;

    const evaluateScroll = () => {
      rafId = null;
      const activeContainer = scrollContainerRef.current;
      if (!activeContainer) return;

      const scrollTop = activeContainer.scrollTop;
      updateBackToTop(scrollTop > 360);

      if (clickLockRef.current && Date.now() < clickLockRef.current.until) {
        return;
      }
      clickLockRef.current = null;

      if (isSortingPinned || isSortingMode !== null) {
        return;
      }

      if (anchorsCacheRef.current.length === 0) {
        measureAnchors();
      }

      const nextActive = resolveActiveStreamAnchor({
        anchors: anchorsCacheRef.current,
        scrollTop,
        clientHeight: metricsCacheRef.current.clientHeight || activeContainer.clientHeight,
        scrollHeight: metricsCacheRef.current.scrollHeight || activeContainer.scrollHeight,
      });

      if (nextActive && nextActive !== lastActiveAnchorRef.current) {
        publishActiveAnchor(nextActive);
      }
    };

    const handleScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(evaluateScroll);
    };

    const handleUserScrollIntent = () => {
      clickLockRef.current = null;
    };

    updateBackToTop(container.scrollTop > 360);
    container.addEventListener('scroll', handleScroll, { passive: true });
    container.addEventListener('wheel', handleUserScrollIntent, { passive: true });
    container.addEventListener('touchstart', handleUserScrollIntent, { passive: true });
    container.addEventListener('keydown', handleUserScrollIntent);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', handleScroll);
      container.removeEventListener('wheel', handleUserScrollIntent);
      container.removeEventListener('touchstart', handleUserScrollIntent);
      container.removeEventListener('keydown', handleUserScrollIntent);
    };
  }, [isStreamView, isSortingPinned, isSortingMode, measureAnchors, publishActiveAnchor, updateBackToTop]);

  const handleBackToTop = React.useCallback(() => {
    publishActiveAnchor('all');
    clickLockRef.current = { targetId: 'all', until: Date.now() + 800 };
    scrollToStreamTarget('all');
  }, [publishActiveAnchor, scrollToStreamTarget]);

  const handlePrivateUnlock = React.useCallback(async () => {
    setIsPrivateUnlocking(true);
    setPrivateUnlockError(null);
    try {
      const success = await onPrivateUnlock(privatePassword);
      if (!success) {
        setPrivateUnlockError('解锁失败，请检查密码');
      } else {
        setPrivatePassword('');
      }
    } finally {
      setIsPrivateUnlocking(false);
    }
  }, [onPrivateUnlock, privatePassword]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 6) return '凌晨好';
    if (hour < 11) return '上午好';
    if (hour < 14) return '中午好';
    if (hour < 19) return '下午好';
    return '晚上好';
  };

  const readHitokotoCache = () => {
    const parsed = safeGetJsonStorage<{ date?: string; data?: HitokotoPayload } | null>(HITOKOTO_CACHE_KEY, null);
    if (!parsed?.date || !parsed?.data?.hitokoto) return null;
    return parsed;
  };

  const writeHitokotoCache = (payload: HitokotoPayload) => {
    const cache = { date: getTodayKey(), data: payload };
    safeSetJsonStorage(HITOKOTO_CACHE_KEY, cache);
  };

  const fetchHitokoto = React.useCallback(async (notifyOnError = false) => {
    if (hitokotoFetchingRef.current) return;
    hitokotoFetchingRef.current = true;
    setIsHitokotoLoading(true);
    try {
      const response = await fetch('https://v1.hitokoto.cn');
      if (!response.ok) {
        throw new Error(`Hitokoto request failed: ${response.status}`);
      }
      const payload = (await response.json()) as HitokotoPayload;
      if (!payload?.hitokoto) {
        throw new Error('Hitokoto payload missing text');
      }
      const normalized = {
        hitokoto: payload.hitokoto,
        from: payload.from,
        from_who: payload.from_who ?? null
      };
      setHitokoto(normalized);
      writeHitokotoCache(normalized);
    } catch (error) {
      if (notifyOnError) {
        notify('获取一言失败，请稍后再试。', 'warning');
      }
    } finally {
      hitokotoFetchingRef.current = false;
      setIsHitokotoLoading(false);
    }
  }, [notify]);

  React.useEffect(() => {
    if (!showHitokoto) return;
    const cache = readHitokotoCache();
    const todayKey = getTodayKey();
    if (cache?.data) {
      setHitokoto(cache.data);
    }
    if (!cache || cache.date !== todayKey) {
      fetchHitokoto(false);
    }
  }, [fetchHitokoto, showHitokoto]);

  const hitokotoAuthor = React.useMemo(() => {
    if (!hitokoto) return '';
    const from = hitokoto.from?.trim();
    const fromWho = hitokoto.from_who?.trim();
    if (from && fromWho) return `${from} · ${fromWho}`;
    if (from) return from;
    if (fromWho) return fromWho;
    return '佚名';
  }, [hitokoto]);

  const hitokotoText = hitokoto?.hitokoto?.trim() || '';
  const activeCategory = React.useMemo(() => {
    if (isPrivateCategory) {
      return { name: '隐私分组', icon: 'Lock' };
    }
    return categories.find((c) => c.id === selectedCategory) || null;
  }, [categories, isPrivateCategory, selectedCategory]);

  const handleCopyHitokoto = async () => {
    if (!hitokotoText) return;
    const textToCopy = hitokotoAuthor ? `${hitokotoText} — ${hitokotoAuthor}` : hitokotoText;
    try {
      await navigator.clipboard.writeText(textToCopy);
      notify('已复制到剪贴板', 'success');
    } catch (error) {
      notify('复制失败，请手动复制。', 'warning');
    }
  };

  const updateMoveMenuPosition = React.useCallback(() => {
    if (typeof window === 'undefined') return;
    const trigger = moveMenuButtonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = 176;
    const padding = 8;
    const left = Math.max(
      padding,
      Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - padding)
    );
    const estimatedHeight = Math.min(256, Math.max(88, categories.length * 40 + 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceBelow < estimatedHeight + 16 && rect.top > estimatedHeight + 16) {
      setMoveMenuPosition({
        bottom: Math.max(padding, window.innerHeight - rect.top + 8),
        left
      });
    } else {
      setMoveMenuPosition({
        top: rect.bottom + 8,
        left
      });
    }
  }, [categories.length]);

  const openMoveMenu = React.useCallback(() => {
    if (moveMenuCloseTimeoutRef.current) {
      window.clearTimeout(moveMenuCloseTimeoutRef.current);
      moveMenuCloseTimeoutRef.current = null;
    }
    updateMoveMenuPosition();
    setMoveMenuOpen(true);
  }, [updateMoveMenuPosition]);

  const scheduleCloseMoveMenu = React.useCallback(() => {
    if (moveMenuCloseTimeoutRef.current) {
      window.clearTimeout(moveMenuCloseTimeoutRef.current);
    }
    moveMenuCloseTimeoutRef.current = window.setTimeout(() => {
      setMoveMenuOpen(false);
    }, 120);
  }, []);

  const cancelCloseMoveMenu = React.useCallback(() => {
    if (moveMenuCloseTimeoutRef.current) {
      window.clearTimeout(moveMenuCloseTimeoutRef.current);
      moveMenuCloseTimeoutRef.current = null;
    }
  }, []);

  const handleBatchMoveSelect = React.useCallback((targetCategoryId: string) => {
    onBatchMove(targetCategoryId);
    setMoveMenuOpen(false);
  }, [onBatchMove]);

  React.useEffect(() => {
    if (!moveMenuOpen) return;
    const handleReposition = () => updateMoveMenuPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [moveMenuOpen, updateMoveMenuPosition]);

  React.useEffect(() => {
    if (!isBatchEditMode) {
      setMoveMenuOpen(false);
    }
  }, [isBatchEditMode]);

  const isAnySorting = isSortingPinned || isSortingMode !== null;

  const renderBatchToolbar = (compact = false) => (
    <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-lg">
      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
        批量编辑
      </span>
      <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap">
        已选 {selectedLinksCount}
      </span>
      {!compact && (
        <span className="hidden md:inline text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap ml-1">
          Shift+点连选 · Esc 退出
        </span>
      )}
      <div className="w-px h-3 bg-slate-200 dark:bg-slate-700 mx-1"></div>
      <button
        onClick={onBatchPin}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-accent hover:bg-accent/10 transition-colors"
        title="批量置顶"
      >
        <Pin size={13} />
        <span>置顶</span>
      </button>
      <button
        onClick={onBatchDelete}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
        title="批量删除"
      >
        <Trash2 size={13} />
        <span>删除</span>
      </button>
      <button
        onClick={onSelectAll}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-700/60 transition-colors"
        title="全选/取消全选"
      >
        <CheckSquare size={13} />
        <span>{selectedLinksCount === displayedLinks.length && displayedLinks.length > 0 ? '取消全选' : '全选'}</span>
      </button>
      <div
        className="relative"
        onMouseEnter={openMoveMenu}
        onMouseLeave={scheduleCloseMoveMenu}
      >
        <button
          ref={moveMenuButtonRef}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-700/60 transition-colors"
          title="批量移动"
        >
          <Upload size={13} />
          <span>移动</span>
        </button>
      </div>
      <button
        onClick={onToggleBatchEditMode}
        className="p-1.5 rounded-full text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
        title="退出批量编辑"
      >
        <X size={14} />
      </button>
    </div>
  );

  return (
    <div id={MAIN_SCROLL_CONTAINER_ID} ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 lg:px-8 pb-0 scrollbar-hide">
      {/* Content wrapper with max-width - Added min-h and flex to push footer to bottom */}
      <div
        ref={contentWrapperRef}
        className="w-full mx-auto min-h-full flex flex-col"
        style={{ maxWidth: `var(${CONTENT_WIDTH_CSS_VAR}, ${getContentMaxWidthCss(contentMaxWidth)})` }}
      >


        {/* Dashboard Header / Greeting */}
        {!searchQuery && (isStreamView || selectedCategory === 'all') && (showGreeting || showClock) && (
          <div className="pt-8 pb-4 flex items-end justify-between">
            {showGreeting ? (
              <div>
                <h1 className="text-3xl font-bold text-slate-800 dark:text-slate-100 mb-1">
                  {getGreeting()}，<span className="text-accent">{siteTitle}</span>
                </h1>
                <p className="text-slate-500 dark:text-slate-400 text-sm">
                  准备开始高效的一天了吗？
                </p>
              </div>
            ) : <div />}
            {/* Clock Widget */}
            {showClock && (
              <div className="hidden sm:block text-right">
                <ClockWidget />
              </div>
            )}
          </div>
        )}

        {/* 链接巡检栏 */}
        {!isPrivateCategory && !readOnly && !isBatchEditMode && totalHealthLinks > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-3 pb-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-400 dark:text-slate-500">
              <Activity size={12} />
              链接巡检
            </span>
            {isHealthChecking && healthProgress ? (
              <span>正在检查 {healthProgress.done} / {healthProgress.total}…</span>
            ) : (
              <span>
                已检查 {checkedHealthLinks} 条{problemHealthLinks > 0 ? `，发现 ${problemHealthLinks} 条异常` : ''}
              </span>
            )}
            <button
              type="button"
              onClick={onRunHealthCheckCurrent}
              disabled={isHealthChecking}
              className="rounded-full border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-medium hover:text-accent hover:border-accent/50 disabled:opacity-50 transition-colors"
              title="检查当前筛选结果中的链接"
            >
              巡检当前视图
            </button>
            <button
              type="button"
              onClick={onRunHealthCheckAll}
              disabled={isHealthChecking}
              className="rounded-full border border-slate-200 dark:border-slate-700 px-2 py-0.5 font-medium hover:text-accent hover:border-accent/50 disabled:opacity-50 transition-colors"
              title="检查全部可见链接"
            >
              巡检全部
            </button>
            {checkedHealthLinks > 0 && !isHealthChecking && (
              <button
                type="button"
                onClick={onClearHealthResults}
                className="px-1.5 py-0.5 text-slate-400 hover:text-red-500 transition-colors"
              >
                清除结果
              </button>
            )}
          </div>
        )}
        {healthError && !isPrivateCategory && !readOnly && !isBatchEditMode && (
          <div role="alert" className="mt-1 rounded-lg border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
            {healthError}
          </div>
        )}

        {/* 标签筛选栏 */}
        {!isPrivateCategory && !isBatchEditMode && tagCounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-3 pb-1" role="group" aria-label="按标签筛选">
            <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 mr-1">标签</span>
            {tagCounts.slice(0, 24).map(({ tag, count }) => {
              const active = selectedTagList.some(item => item.toLowerCase() === tag.toLowerCase());
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onToggleTag?.(tag)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border transition-colors ${
                    active
                      ? 'bg-accent text-white border-accent'
                      : 'bg-white/70 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/50 hover:text-accent'
                  }`}
                >
                  #{tag}
                  <span className={active ? 'text-white/75' : 'text-slate-400 dark:text-slate-500'}>{count}</span>
                </button>
              );
            })}
            {selectedTagList.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => onTagFilterModeChange?.(tagMode === 'and' ? 'or' : 'and')}
                  className="ml-1 px-2 py-0.5 rounded-full text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 transition-colors"
                  title="切换多个标签的匹配方式"
                >
                  {tagMode === 'and' ? '同时满足全部标签' : '满足任一标签'}
                </button>
                <button
                  type="button"
                  onClick={() => onClearTags?.()}
                  className="px-2 py-0.5 rounded-full text-[11px] text-slate-400 hover:text-red-500 transition-colors"
                >
                  清空
                </button>
              </>
            )}
          </div>
        )}

        {/* Stream Mode: Continuous Waterfall Layout */}
        {isStreamView && (
          <div className="pb-6">
            {pinnedLinks.length > 0 && (() => {
              const pinnedEstimatedHeight = estimateStreamSectionHeight({
                ownCount: pinnedLinks.length,
                cardStyle: siteCardStyle,
                contentMaxWidth,
              });
              return (
                <section
                  id={getStreamSectionDomId('all')}
                  data-stream-anchor="all"
                  className="pt-6 scroll-mt-4"
                  style={isSortingPinned ? undefined : {
                    contentVisibility: 'auto',
                    containIntrinsicSize: `auto ${pinnedEstimatedHeight}px`,
                    contain: 'layout style',
                  }}
                >
                <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 mb-5 pb-3.5 border-b border-slate-200/50 dark:border-white/5">
                  <div className="flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-accent/10">
                      <Pin size={16} className="text-accent" />
                    </div>
                    <h2 className="text-lg font-bold bg-clip-text text-transparent bg-gradient-to-r from-slate-700 to-slate-900 dark:from-slate-100 dark:to-slate-400">
                      置顶 / 常用
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500">
                      <span className="px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800">{linksCount} 站点</span>
                      <span className="px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800">{categories.length} 分类</span>
                      <span className="px-2 py-1 rounded-full bg-accent/10 dark:bg-accent/20 text-accent">{pinnedLinks.length} 置顶</span>
                    </div>

                    {!readOnly && pinnedLinks.length > 1 && !isBatchEditMode && (
                      isSortingPinned ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={onSavePinnedSorting}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition-colors"
                          >
                            <CheckCircle size={13} />
                            <span>保存排序</span>
                          </button>
                          <button
                            type="button"
                            onClick={onCancelPinnedSorting}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-red-500 transition-colors"
                          >
                            <X size={13} />
                            <span>取消</span>
                          </button>
                        </div>
                      ) : !isAnySorting && (
                        <button
                          type="button"
                          onClick={onStartPinnedSorting}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white/60 dark:bg-slate-800/60 transition-colors"
                          title="排序置顶链接"
                        >
                          <ArrowUpDown size={12} />
                          <span>排序</span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                {isSortingPinned ? (
                  <React.Suspense fallback={<div className={`grid ${gridGapClassName}`} style={gridStyle}>{pinnedLinks.map(renderLinkCard)}</div>}>
                    <SortableLinkGrid
                      links={pinnedLinks}
                      gridClassName={gridClassName}
                      gridStyle={gridStyle}
                      gridGapClassName={gridGapClassName}
                      siteCardStyle={siteCardStyle}
                      isSortingMode={false}
                      isSortingPinned={isSortingPinned}
                      onReorder={onPinnedReorder}
                    />
                  </React.Suspense>
                ) : (
                  <div className={`grid ${gridGapClassName}`} style={gridStyle}>
                    {pinnedLinks.map(renderLinkCard)}
                  </div>
                )}
              </section>
              );
            })()}

            {computedStreamSections.map((section) => {
              const parentKey = getStreamCollapseKey(section.category.id);
              const isParentCollapsed = collapsedSubgroups.has(parentKey);
              const hasChildren = section.children.length > 0;
              const childIds = section.children.map((c) => c.category.id);
              const allChildrenCollapsed = hasChildren && areAllSubgroupsCollapsed(STREAM_COLLAPSE_SCOPE, childIds, collapsedSubgroups);
              const isSortingThisParent = isSortingMode === section.category.id;
              const isSectionSorting = isSortingThisParent || section.children.some((c) => isSortingMode === c.category.id);
              const estimatedHeight = estimateStreamSectionHeight({
                ownCount: section.ownLinks.length,
                children: section.children.map((c) => ({
                  count: c.links.length,
                  collapsed: collapsedSubgroups.has(getStreamCollapseKey(c.category.id)),
                })),
                cardStyle: siteCardStyle,
                isParentCollapsed,
                contentMaxWidth,
              });

              return (
                <section
                  key={section.category.id}
                  id={getStreamSectionDomId(section.category.id)}
                  data-stream-anchor={section.category.id}
                  className="pt-8 scroll-mt-4"
                  style={isSectionSorting ? undefined : {
                    contentVisibility: 'auto',
                    containIntrinsicSize: `auto ${estimatedHeight}px`,
                    contain: 'layout style',
                  }}
                >
                  {/* Top-Level Category Header */}
                  <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-200/50 dark:border-white/5">
                    <button
                      type="button"
                      onClick={() => handleToggleStreamBlock(section.category.id)}
                      aria-expanded={!isParentCollapsed}
                      className="flex items-center gap-2.5 min-w-0 text-left group/section"
                    >
                      <span className="p-2 rounded-lg bg-accent/10 shrink-0">
                        <Icon name={section.category.icon || 'Folder'} size={16} className="text-accent" />
                      </span>
                      <span className="text-base font-semibold text-slate-700 dark:text-slate-200 group-hover/section:text-accent transition-colors truncate">
                        {section.category.name}
                      </span>
                      {section.totalCount > 0 && (
                        <span className="px-2 py-0.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-full shrink-0">
                          {section.totalCount}
                        </span>
                      )}
                      {isParentCollapsed && (
                        <span className="text-xs text-slate-400 dark:text-slate-500 shrink-0">
                          已折叠
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!readOnly && !isBatchEditMode && (
                        <>
                          {section.children.length >= 2 && !isParentCollapsed && !isAnySorting && (
                            <button
                              type="button"
                              onClick={() => handleToggleAllStreamChildren(childIds, !allChildrenCollapsed)}
                              className="hidden sm:flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-full border border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white/60 dark:bg-slate-800/60 transition-colors"
                              title={allChildrenCollapsed ? '展开所有子分类' : '折叠所有子分类'}
                            >
                              {allChildrenCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                              <span>{allChildrenCollapsed ? '全部展开' : '全部折叠'}</span>
                            </button>
                          )}

                          {isSortingThisParent ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={onSaveCategorySorting}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition-colors"
                              >
                                <CheckCircle size={13} />
                                <span>保存排序</span>
                              </button>
                              <button
                                type="button"
                                onClick={onCancelCategorySorting}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-red-500 transition-colors"
                              >
                                <X size={13} />
                                <span>取消</span>
                              </button>
                            </div>
                          ) : !isAnySorting && (
                            <>
                              {section.ownLinks.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => onStartCategorySorting?.(section.category.id)}
                                  className="flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium border border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white/60 dark:bg-slate-800/60 transition-colors"
                                  title={`排序「${section.category.name}」`}
                                >
                                  <ArrowUpDown size={12} />
                                  <span className="hidden sm:inline">排序</span>
                                </button>
                              )}
                              {section.totalCount > 0 && (
                                <button
                                  type="button"
                                  onClick={onToggleBatchEditMode}
                                  className="px-2.5 py-1 rounded-full text-xs font-medium border border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white/60 dark:bg-slate-800/60 transition-colors"
                                  title="批量编辑"
                                >
                                  批量
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onAddLinkInCategory?.(section.category.id)}
                                className="p-1.5 rounded-full border border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white/60 dark:bg-slate-800/60 transition-colors"
                                title={`添加到「${section.category.name}」`}
                                aria-label={`添加到「${section.category.name}」`}
                              >
                                <Plus size={13} />
                              </button>
                            </>
                          )}
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => handleToggleStreamBlock(section.category.id)}
                        className="p-1.5 rounded-full text-slate-400 hover:text-accent hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors"
                        title={isParentCollapsed ? '展开分类' : '折叠分类'}
                        aria-label={isParentCollapsed ? '展开分类' : '折叠分类'}
                        aria-expanded={!isParentCollapsed}
                      >
                        {isParentCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                      </button>
                    </div>
                  </div>

                  {/* Category Body */}
                  {!isParentCollapsed && (
                    !hasChildren ? (
                      section.ownLinks.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-200/80 dark:border-slate-700/70 px-4 py-3 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
                          <span>该分类暂无链接</span>
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => onAddLinkInCategory?.(section.category.id)}
                              className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
                            >
                              <Plus size={12} />
                              <span>添加链接</span>
                            </button>
                          )}
                        </div>
                      ) : isSortingThisParent ? (
                        <React.Suspense fallback={<div className={`grid ${gridGapClassName}`} style={gridStyle}>{section.ownLinks.map(renderLinkCard)}</div>}>
                          <SortableLinkGrid
                            links={section.ownLinks}
                            gridClassName={gridClassName}
                            gridStyle={gridStyle}
                            gridGapClassName={gridGapClassName}
                            siteCardStyle={siteCardStyle}
                            isSortingMode={true}
                            isSortingPinned={false}
                            onReorder={onCategoryReorder}
                          />
                        </React.Suspense>
                      ) : (
                        <div className={`grid ${gridGapClassName}`} style={gridStyle}>
                          {section.ownLinks.map(renderLinkCard)}
                        </div>
                      )
                    ) : (
                      <div className="space-y-5">
                        {section.ownLinks.length > 0 && (
                          isSortingThisParent ? (
                            <React.Suspense fallback={<div className={`grid ${gridGapClassName}`} style={gridStyle}>{section.ownLinks.map(renderLinkCard)}</div>}>
                              <SortableLinkGrid
                                links={section.ownLinks}
                                gridClassName={gridClassName}
                                gridStyle={gridStyle}
                                gridGapClassName={gridGapClassName}
                                siteCardStyle={siteCardStyle}
                                isSortingMode={true}
                                isSortingPinned={false}
                                onReorder={onCategoryReorder}
                              />
                            </React.Suspense>
                          ) : (
                            <div className={`grid ${gridGapClassName}`} style={gridStyle}>
                              {section.ownLinks.map(renderLinkCard)}
                            </div>
                          )
                        )}

                        {section.children.map((child) => {
                          const childKey = getStreamCollapseKey(child.category.id);
                          const isChildCollapsed = collapsedSubgroups.has(childKey);
                          const isSortingThisChild = isSortingMode === child.category.id;

                          return (
                            <div
                              key={child.category.id}
                              id={getStreamSectionDomId(child.category.id)}
                              data-stream-anchor={child.category.id}
                              className="scroll-mt-4"
                            >
                              <div className={`flex items-center justify-between gap-2 pb-2 border-b border-slate-200/50 dark:border-white/5 ${isChildCollapsed ? 'mb-1' : 'mb-3'}`}>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStreamBlock(child.category.id)}
                                  aria-expanded={!isChildCollapsed}
                                  className="flex items-center gap-2 min-w-0 text-left group/subgroup"
                                >
                                  <span className="p-1.5 rounded-md bg-accent/10 shrink-0">
                                    <Icon name={child.category.icon || 'Folder'} size={14} className="text-accent" />
                                  </span>
                                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 group-hover/subgroup:text-accent transition-colors truncate">
                                    {child.category.name}
                                  </span>
                                  <span className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-full shrink-0">
                                    {child.links.length}
                                  </span>
                                  {isChildCollapsed && (
                                    <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                                      已折叠
                                    </span>
                                  )}
                                </button>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {!readOnly && !isBatchEditMode && (
                                    isSortingThisChild ? (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={onSaveCategorySorting}
                                          className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition-colors"
                                        >
                                          <CheckCircle size={12} />
                                          <span>保存排序</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={onCancelCategorySorting}
                                          className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-red-500 transition-colors"
                                        >
                                          <X size={12} />
                                          <span>取消</span>
                                        </button>
                                      </div>
                                    ) : !isAnySorting && (
                                      <>
                                        {child.links.length > 1 && (
                                          <button
                                            type="button"
                                            onClick={() => onStartCategorySorting?.(child.category.id)}
                                            className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white/60 dark:bg-slate-800/60 transition-colors"
                                            title={`排序「${child.category.name}」`}
                                          >
                                            <ArrowUpDown size={11} />
                                            <span className="hidden sm:inline">排序</span>
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => onAddLinkInCategory?.(child.category.id)}
                                          className="p-1 rounded-full border border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white/60 dark:bg-slate-800/60 transition-colors"
                                          title={`添加到「${child.category.name}」`}
                                          aria-label={`添加到「${child.category.name}」`}
                                        >
                                          <Plus size={12} />
                                        </button>
                                      </>
                                    )
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleToggleStreamBlock(child.category.id)}
                                    className="p-1 rounded-full text-slate-400 hover:text-accent hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors"
                                    title={isChildCollapsed ? '展开子分类' : '折叠子分类'}
                                    aria-label={isChildCollapsed ? '展开子分类' : '折叠子分类'}
                                    aria-expanded={!isChildCollapsed}
                                  >
                                    {isChildCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                                  </button>
                                </div>
                              </div>

                              {!isChildCollapsed && (
                                child.links.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-slate-200/80 dark:border-slate-700/70 px-4 py-2.5 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
                                    <span>该子分类暂无链接</span>
                                    {!readOnly && (
                                      <button
                                        type="button"
                                        onClick={() => onAddLinkInCategory?.(child.category.id)}
                                        className="inline-flex items-center gap-1 text-accent hover:underline font-medium"
                                      >
                                        <Plus size={12} />
                                        <span>添加链接</span>
                                      </button>
                                    )}
                                  </div>
                                ) : isSortingThisChild ? (
                                  <React.Suspense fallback={<div className={`grid ${gridGapClassName}`} style={gridStyle}>{child.links.map(renderLinkCard)}</div>}>
                                    <SortableLinkGrid
                                      links={child.links}
                                      gridClassName={gridClassName}
                                      gridStyle={gridStyle}
                                      gridGapClassName={gridGapClassName}
                                      siteCardStyle={siteCardStyle}
                                      isSortingMode={true}
                                      isSortingPinned={false}
                                      onReorder={onCategoryReorder}
                                    />
                                  </React.Suspense>
                                ) : (
                                  <div className={`grid ${gridGapClassName}`} style={gridStyle}>
                                    {child.links.map(renderLinkCard)}
                                  </div>
                                )
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}
                </section>
              );
            })}
          </div>
        )}

        {/* Stream Mode Floating Batch Edit Toolbar */}
        {isStreamView && isBatchEditMode && !readOnly && (
          <div className="sticky bottom-4 z-30 flex justify-center py-2 pointer-events-none">
            <div className="pointer-events-auto">
              {renderBatchToolbar()}
            </div>
          </div>
        )}

        {/* Pinned Section */}
        {showPinnedSection && (
          <section className="pt-6" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 320px' }}>
            {/* Section Header with Stats Badge */}
            <div className="relative z-30 flex items-center justify-between mb-6 pb-4 border-b border-slate-200/50 dark:border-white/5">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-accent/10">
                  <Pin size={16} className="text-accent" />
                </div>
                <h2 className="text-lg font-bold bg-clip-text text-transparent bg-gradient-to-r from-slate-700 to-slate-900 dark:from-slate-100 dark:to-slate-400">
                  置顶 / 常用
                </h2>
              </div>
              {/* Stats as badge */}
              <div className="flex items-center gap-3 text-xs text-slate-400 dark:text-slate-500">
                <span className="px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800">{linksCount} 站点</span>
                <span className="px-2 py-1 rounded-full bg-slate-100 dark:bg-slate-800">{categories.length} 分类</span>
                <span className="px-2 py-1 rounded-full bg-accent/10 dark:bg-accent/20 text-accent">{pinnedLinks.length} 置顶</span>
              </div>
            </div>

            {isSortingPinned ? (
              <React.Suspense fallback={<div className={`grid ${gridGapClassName}`} style={gridStyle}>{pinnedLinks.map(renderLinkCard)}</div>}>
                <SortableLinkGrid
                  links={pinnedLinks}
                  gridClassName={gridClassName}
                  gridStyle={gridStyle}
                  gridGapClassName={gridGapClassName}
                  siteCardStyle={siteCardStyle}
                  isSortingMode={false}
                  isSortingPinned={isSortingPinned}
                  onReorder={onPinnedReorder}
                />
              </React.Suspense>
            ) : (
              <div className={`grid ${gridGapClassName}`} style={gridStyle}>
                {pinnedLinks.map(renderLinkCard)}
              </div>
            )}
          </section>
        )}

        {/* Main Section */}
        {showMainSection && (
          <section className="pt-6" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 320px' }}>
            {/* Section Header */}
            <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-200/50 dark:border-white/5">
              <div className="flex items-center gap-3">
                {selectedCategory !== 'all' && (
                  <div className="p-2 rounded-lg bg-accent/10">
                    <Icon name={activeCategory?.icon || 'Folder'} size={16} className="text-accent" />
                  </div>
                )}
                <h2 className="text-base font-semibold text-slate-700 dark:text-slate-200">
                  {selectedCategory === 'all'
                    ? (searchQuery ? '搜索结果' : '所有链接')
                    : (activeCategory?.name || '未命名分类')
                  }
                </h2>
                {displayedLinks.length > 0 && (
                  <span className="px-2 py-0.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-full">
                    {displayedLinks.length}
                  </span>
                )}
              </div>

              {/* Subgroup Collapse All & Batch Edit Controls */}
              <div className="flex items-center gap-2">
                {navigationLayout === 'stream' && isPrivateCategory && onExitPrivateView && (
                  <button
                    type="button"
                    onClick={onExitPrivateView}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-colors border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-accent hover:border-accent/50 bg-white dark:bg-slate-800"
                  >
                    <ArrowLeft size={13} />
                    <span>返回全部导航</span>
                  </button>
                )}
                {searchQuery.trim() && onClearSearch && (
                  <button
                    type="button"
                    onClick={onClearSearch}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-colors border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-accent hover:border-accent/50 bg-white dark:bg-slate-800"
                  >
                    <X size={13} />
                    <span>清空搜索</span>
                  </button>
                )}
                {categoryGroups && categoryGroups.length >= 2 && !isSortingMode && (
                  <button
                    type="button"
                    onClick={handleToggleAllSubgroups}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-full transition-colors border border-slate-200/70 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white dark:bg-slate-800"
                    title={allSubgroupsCollapsed ? '展开所有子分组' : '折叠所有子分组'}
                  >
                    {allSubgroupsCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    <span>{allSubgroupsCollapsed ? '全部展开' : '全部折叠'}</span>
                  </button>
                )}

                {selectedCategory !== 'all' && !isSortingMode && !isPrivateCategory && !readOnly && (
                  <div className="flex items-center gap-2">
                    {!isBatchEditMode ? (
                      <button
                        onClick={onToggleBatchEditMode}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-offset-1 border border-slate-200/70 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-accent hover:border-accent/50 focus:ring-accent/50 bg-white dark:bg-slate-800"
                        title="批量编辑"
                      >
                        批量编辑
                      </button>
                    ) : (
                      renderBatchToolbar()
                    )}
                  </div>
                )}
              </div>
            </div>

            {isPrivateCategory && !isPrivateUnlocked ? (
              <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                <div className="p-4 rounded-full bg-slate-100 dark:bg-slate-800 mb-4">
                  <Icon name="Lock" size={28} className="text-slate-400" />
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300">{privateUnlockHint}</p>
                {privateUnlockSubHint && (
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">{privateUnlockSubHint}</p>
                )}
                <div className="mt-4 w-full max-w-xs">
                  <input
                    type="password"
                    value={privatePassword}
                    onChange={(e) => setPrivatePassword(e.target.value)}
                    placeholder="请输入密码"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-accent/20 focus:border-accent transition-all"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handlePrivateUnlock();
                      }
                    }}
                  />
                  {privateUnlockError && (
                    <div className="mt-2 text-xs text-red-600 dark:text-red-400">{privateUnlockError}</div>
                  )}
                  <button
                    type="button"
                    onClick={handlePrivateUnlock}
                    disabled={isPrivateUnlocking}
                    className="mt-3 w-full px-3 py-2 rounded-lg text-sm font-semibold bg-accent text-white hover:bg-accent/90 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isPrivateUnlocking ? '解锁中...' : '解锁'}
                  </button>
                </div>
              </div>
            ) : (
              displayedLinks.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <div className="p-4 rounded-full bg-slate-100 dark:bg-slate-800 mb-4">
                    <Search size={32} className="opacity-40" />
                  </div>
                  <p className="text-sm">没有找到相关内容</p>
                  {selectedCategory !== 'all' && !readOnly && (
                    <button onClick={onAddLink} className="mt-4 text-sm text-accent hover:underline focus:outline-none focus:ring-2 focus:ring-accent/50 rounded">添加一个?</button>
                  )}
                </div>
              ) : (
                isSortingMode === selectedCategory ? (
                  <React.Suspense fallback={<div className={`grid ${gridGapClassName}`} style={gridStyle}>{displayedLinks.map(renderLinkCard)}</div>}>
                    <SortableLinkGrid
                      links={displayedLinks}
                      gridClassName={gridClassName}
                      gridStyle={gridStyle}
                      gridGapClassName={gridGapClassName}
                      siteCardStyle={siteCardStyle}
                      isSortingMode={true}
                      isSortingPinned={false}
                      onReorder={onCategoryReorder}
                    />
                  </React.Suspense>
                ) : categoryGroups ? (
                  <div className="space-y-6">
                    {categoryGroups.map((group) => {
                      const subgroupKey = buildSubgroupCollapseKey(selectedCategory, group.id);
                      const isGroupCollapsed = collapsedSubgroups.has(subgroupKey);
                      return (
                        <div key={group.id}>
                          {/* 分块标题（支持点击折叠并持久化） */}
                          <button
                            type="button"
                            onClick={() => handleToggleSubgroup(group.id)}
                            aria-expanded={!isGroupCollapsed}
                            className={`w-full flex items-center justify-between gap-2 pb-2 border-b border-slate-200/50 dark:border-white/5 text-left group/subgroup transition-colors ${isGroupCollapsed ? 'mb-1' : 'mb-3'}`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span className="p-1.5 rounded-md bg-accent/10 shrink-0">
                                <Icon name={group.icon} size={14} className="text-accent" />
                              </span>
                              <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 group-hover/subgroup:text-accent transition-colors truncate">
                                {group.name}
                              </span>
                              <span className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-full shrink-0">
                                {group.links.length}
                              </span>
                              {isGroupCollapsed && (
                                <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                                  已折叠
                                </span>
                              )}
                            </span>
                            <span className="text-slate-400 group-hover/subgroup:text-accent transition-colors shrink-0">
                              {isGroupCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                            </span>
                          </button>
                          {!isGroupCollapsed && (
                            <div className={`grid ${gridGapClassName}`} style={gridStyle}>
                              {group.links.map(renderLinkCard)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className={`grid ${gridGapClassName}`} style={gridStyle}>
                    {displayedLinks.map(renderLinkCard)}
                  </div>
                )
              )
            )}
          </section>
        )}

        {/* Footer - Pushed to bottom */}
        {showHitokoto && (
          <footer className="mt-auto pt-6 pb-3 flex justify-center">
            <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500">
              <button
                type="button"
                onClick={handleCopyHitokoto}
                className="flex min-w-0 max-w-[70vw] items-center gap-1.5 text-left hover:text-slate-500 dark:hover:text-slate-300 transition-colors"
                title={hitokotoText || '一言获取中'}
                aria-label="点击复制一言"
              >
                <span className="truncate">
                  {hitokotoText || (isHitokotoLoading ? '一言获取中…' : '点击刷新获取一言')}
                </span>
                {hitokotoText && (
                  <span className="shrink-0 text-slate-400/80 dark:text-slate-500">
                    — {hitokotoAuthor}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => fetchHitokoto(true)}
                className="h-6 w-6 inline-flex items-center justify-center rounded-full text-slate-400 hover:text-slate-500 transition-colors disabled:opacity-60"
                title="刷新一言"
                aria-label="刷新一言"
                disabled={isHitokotoLoading}
              >
                <RefreshCw size={13} className={isHitokotoLoading ? 'animate-spin' : ''} />
              </button>
            </div>
          </footer>
        )}
      </div>
      {/* Stream Mode: Back to Top Button */}
      {isStreamView && (
        <StreamBackToTopButton visibleRef={setBackToTopVisibleRef} onBackToTop={handleBackToTop} />
      )}
      {/* Mobile floating add button */}
      {!readOnly && !isPrivateCategory && !isBatchEditMode && (
        <button
          type="button"
          onClick={onAddLink}
          aria-label="添加链接"
          title="添加链接"
          className="md:hidden fixed bottom-20 right-4 z-30 h-12 w-12 rounded-full bg-accent text-white shadow-lg shadow-accent/30 flex items-center justify-center active:scale-95 transition-transform"
        >
          <Plus size={22} />
        </button>
      )}
      {moveMenuOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed z-[70] w-44 max-h-64 overflow-y-auto bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200/60 dark:border-slate-700/60"
          style={{
            ...(moveMenuPosition.top !== undefined ? { top: moveMenuPosition.top } : {}),
            ...(moveMenuPosition.bottom !== undefined ? { bottom: moveMenuPosition.bottom } : {}),
            left: moveMenuPosition.left
          }}
          onMouseEnter={cancelCloseMoveMenu}
          onMouseLeave={scheduleCloseMoveMenu}
        >
          {flattenCategoryTree(categories).filter(({ cat }) => isStreamView || cat.id !== selectedCategory).map(({ cat, depth }) => (
            <button
              key={cat.id}
              onClick={() => handleBatchMoveSelect(cat.id)}
              className={`w-full text-left py-2.5 pr-4 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${depth > 0 ? 'pl-7' : 'pl-4'}`}
            >
              {depth > 0 && <span className="text-slate-300 dark:text-slate-600 mr-1.5">└</span>}
              {cat.name}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
};

export default React.memo(LinkSections);
