import React from 'react';
import { createPortal } from 'react-dom';
import { Pin, Trash2, CheckSquare, Upload, Search, X, RefreshCw, ChevronDown, ChevronRight } from 'lucide-react';
import { CardStyle, Category, LinkItem } from '../../types';
import { PRIVATE_CATEGORY_ID, SUBCATEGORY_COLLAPSED_GROUPS_KEY } from '../../utils/constants';
import { flattenCategoryTree, groupLinksBySubcategory } from '../../utils/categoryTree';
import {
  areAllSubgroupsCollapsed,
  buildSubgroupCollapseKey,
  setAllSubgroupsCollapsed,
  toggleSubgroupCollapsed
} from '../../utils/subgroupCollapse';
import { safeGetJsonStorage, safeSetJsonStorage } from '../../utils/storage';
import Icon from '../ui/Icon';
import LinkCard from '../ui/LinkCard';
import { useDialog } from '../ui/DialogProvider';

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
  selectedCategory: string;
  searchQuery: string;
  categories: Category[];
  siteTitle: string;
  siteCardStyle: CardStyle;
  activeRouteName?: string | null;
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
  onLinkSelect: (id: string, event?: React.MouseEvent) => void;
  onLinkContextMenu: (e: React.MouseEvent, link: LinkItem) => void;
  onLinkEdit: (link: LinkItem) => void;
  readOnly?: boolean;
  isPrivateUnlocked: boolean;
  onPrivateUnlock: (password?: string) => Promise<boolean>;
  privateUnlockHint: string;
  privateUnlockSubHint?: string;
}

const ClockWidget: React.FC = () => {
  const [time, setTime] = React.useState(new Date());

  React.useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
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
};

const LinkSections: React.FC<LinkSectionsProps> = ({
  linksCount,
  pinnedLinks,
  displayedLinks,
  selectedCategory,
  searchQuery,
  categories,
  siteTitle,
  siteCardStyle,
  activeRouteName = null,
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
  onLinkSelect,
  onLinkContextMenu,
  onLinkEdit,
  readOnly = false,
  isPrivateUnlocked,
  onPrivateUnlock,
  privateUnlockHint,
  privateUnlockSubHint
}) => {
  const isPrivateCategory = selectedCategory === PRIVATE_CATEGORY_ID;
  const showPinnedSection = pinnedLinks.length > 0 && !searchQuery && (selectedCategory === 'all');
  const showMainSection = (selectedCategory !== 'all' || searchQuery);
  const isCompactView = siteCardStyle === 'compact';
  const gridClassName = isCompactView
    ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8 2xl:grid-cols-10'
    : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5';
  const gridGapClassName = isCompactView ? 'gap-2.5 sm:gap-3' : 'gap-4';
  const { notify } = useDialog();
  const [hitokoto, setHitokoto] = React.useState<HitokotoPayload | null>(null);
  const [isHitokotoLoading, setIsHitokotoLoading] = React.useState(false);
  const hitokotoFetchingRef = React.useRef(false);
  const moveMenuButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const moveMenuCloseTimeoutRef = React.useRef<number | null>(null);
  const [moveMenuOpen, setMoveMenuOpen] = React.useState(false);
  const [moveMenuPosition, setMoveMenuPosition] = React.useState({ top: 0, left: 0 });
  const [privatePassword, setPrivatePassword] = React.useState('');
  const [privateUnlockError, setPrivateUnlockError] = React.useState<string | null>(null);
  const [isPrivateUnlocking, setIsPrivateUnlocking] = React.useState(false);
  const [collapsedSubgroups, setCollapsedSubgroups] = React.useState<Set<string>>(() => {
    const parsed = safeGetJsonStorage<string[]>(SUBCATEGORY_COLLAPSED_GROUPS_KEY, []);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  });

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
    const top = rect.bottom + 8;
    setMoveMenuPosition({ top, left });
  }, []);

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

  return (
    <div className="flex-1 overflow-y-auto px-4 lg:px-8 pb-0 scrollbar-hide">
      {/* Content wrapper with max-width - Added min-h and flex to push footer to bottom */}
      <div className="max-w-[1600px] mx-auto min-h-full flex flex-col">


        {/* Dashboard Header / Greeting */}
        {!searchQuery && selectedCategory === 'all' && (showGreeting || showClock) && (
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
              <React.Suspense fallback={<div className={`grid ${gridGapClassName} ${gridClassName}`}>{pinnedLinks.map(renderLinkCard)}</div>}>
                <SortableLinkGrid
                  links={pinnedLinks}
                  gridClassName={gridClassName}
                  gridGapClassName={gridGapClassName}
                  siteCardStyle={siteCardStyle}
                  isSortingMode={false}
                  isSortingPinned={isSortingPinned}
                  onReorder={onPinnedReorder}
                />
              </React.Suspense>
            ) : (
              <div className={`grid ${gridGapClassName} ${gridClassName}`}>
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
                {categoryGroups && categoryGroups.length >= 2 && !isSortingMode && (
                  <button
                    type="button"
                    onClick={handleToggleAllSubgroups}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-full transition-all border border-slate-200/60 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/50 bg-white/60 dark:bg-slate-800/60 backdrop-blur-sm"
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
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full transition-all focus:outline-none focus:ring-2 focus:ring-offset-1 border border-slate-200/60 dark:border-slate-700/60 text-slate-600 dark:text-slate-400 hover:text-accent hover:border-accent/50 focus:ring-accent/50 bg-white/60 dark:bg-slate-800/60 backdrop-blur-sm"
                        title="批量编辑"
                      >
                        批量编辑
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-full bg-white/70 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 shadow-sm backdrop-blur-sm">
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          批量编辑
                        </span>
                        <span className="text-xs text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          已选 {selectedLinksCount}
                        </span>
                        <span className="hidden md:inline text-[11px] text-slate-400 dark:text-slate-500 whitespace-nowrap ml-1">
                          Shift+点连选 · Esc 退出
                        </span>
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
                          <span>{selectedLinksCount === displayedLinks.length ? '取消全选' : '全选'}</span>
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
                  <React.Suspense fallback={<div className={`grid ${gridGapClassName} ${gridClassName}`}>{displayedLinks.map(renderLinkCard)}</div>}>
                    <SortableLinkGrid
                      links={displayedLinks}
                      gridClassName={gridClassName}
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
                            <div className={`grid ${gridGapClassName} ${gridClassName}`}>
                              {group.links.map(renderLinkCard)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className={`grid ${gridGapClassName} ${gridClassName}`}>
                    {displayedLinks.map(renderLinkCard)}
                  </div>
                )
              )
            )}
          </section>
        )}

        {/* Footer - Pushed to bottom */}
        {showHitokoto && (
          <footer className="mt-auto pt-6 pb-3 flex justify-center animate-in fade-in duration-700 delay-300">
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
      {moveMenuOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed z-[70] w-44 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200/60 dark:border-slate-700/60 overflow-hidden"
          style={{ top: moveMenuPosition.top, left: moveMenuPosition.left }}
          onMouseEnter={cancelCloseMoveMenu}
          onMouseLeave={scheduleCloseMoveMenu}
        >
          {flattenCategoryTree(categories).filter(({ cat }) => cat.id !== selectedCategory).map(({ cat, depth }) => (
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

export default LinkSections;
