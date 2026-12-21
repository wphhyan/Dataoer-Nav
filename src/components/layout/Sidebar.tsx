import React from 'react';
import { Settings, ChevronLeft, ChevronDown, ChevronRight, HelpCircle } from 'lucide-react';
import { Category, Workspace } from '../../types';
import Icon from '../ui/Icon';
import { DEFAULT_NAV_TITLE, FOOTER_BRAND_NAME, PRIVATE_CATEGORY_ID, SIDEBAR_COLLAPSED_CATEGORIES_KEY } from '../../utils/constants';
import { flattenCategoryTree } from '../../utils/categoryTree';
import { resolveSidebarHighlightId } from '../../utils/streamLayout';
import { StreamAnchorStore } from '../../utils/streamAnchorStore';
import { safeGetJsonStorage, safeSetJsonStorage } from '../../utils/storage';
import { useI18n } from '../../i18n';

const NOOP_SUBSCRIBE = () => () => {};

interface SidebarProps {
  sidebarOpen: boolean;
  sidebarWidthClass: string;
  isSidebarCollapsed: boolean;
  navTitleText: string;
  navTitleShort: string;
  selectedCategory: string;
  isStreamMode?: boolean;
  streamAnchorStore?: StreamAnchorStore;
  activeAnchorId?: string;
  categories: Category[];
  linkCounts: Record<string, number>;
  workspaces?: Workspace[];
  activeWorkspaceId?: string;
  onSelectWorkspace?: (workspaceId: string) => void;
  privacyGroupEnabled: boolean;
  isPrivateUnlocked: boolean;
  privateCount: number;
  repoUrl: string;
  readOnly?: boolean;
  onSelectAll: () => void;
  onSelectCategory: (category: Category) => void;
  onSelectPrivate: () => void;
  onToggleCollapsed: () => void;
  onOpenCategoryManager: () => void;
  onOpenSettings: () => void;
  onOpenHelp?: () => void;
}

const SidebarBrand = React.memo<{ navTitleText: string }>(({ navTitleText }) => {
  const brandLabel = React.useMemo(() => navTitleText.trim() || DEFAULT_NAV_TITLE, [navTitleText]);

  return (
    <div
      className="flex items-center font-mono font-bold text-base max-w-[148px] overflow-hidden select-none"
      title={brandLabel}
    >
      <span className="text-accent mr-1.5 shrink-0">~/</span>
      <span className="text-slate-700 dark:text-slate-200 tracking-tight truncate">{brandLabel}</span>
    </div>
  );
});

const Sidebar: React.FC<SidebarProps> = ({
  sidebarOpen,
  sidebarWidthClass,
  isSidebarCollapsed,
  navTitleText,
  navTitleShort,
  selectedCategory,
  isStreamMode = false,
  streamAnchorStore,
  activeAnchorId = 'all',
  categories,
  linkCounts,
  workspaces = [],
  activeWorkspaceId = 'all',
  onSelectWorkspace,
  privacyGroupEnabled,
  isPrivateUnlocked,
  privateCount,
  repoUrl,
  readOnly = false,
  onSelectAll,
  onSelectCategory,
  onSelectPrivate,
  onToggleCollapsed,
  onOpenCategoryManager,
  onOpenSettings,
  onOpenHelp
}: SidebarProps) => {
  const { t } = useI18n();

  // 被手动折叠的父分类（默认全部展开，折叠状态记在本地）
  const [collapsedCategoryIds, setCollapsedCategoryIds] = React.useState<Set<string>>(() => {
    const parsed = safeGetJsonStorage<string[]>(SIDEBAR_COLLAPSED_CATEGORIES_KEY, []);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  });

  const toggleCategoryCollapsed = (categoryId: string) => {
    setCollapsedCategoryIds(prev => {
      const next = new Set(prev);
      if (next.has(categoryId)) {
        next.delete(categoryId);
      } else {
        next.add(categoryId);
      }
      safeSetJsonStorage(SIDEBAR_COLLAPSED_CATEGORIES_KEY, Array.from(next));
      return next;
    });
  };

  // 展开成带层级的展示顺序
  const categoryTree = React.useMemo(() => flattenCategoryTree(categories), [categories]);

  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const anchorButtonRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const setAnchorButtonRef = React.useCallback((id: string) => (el: HTMLButtonElement | null) => {
    if (el) {
      anchorButtonRefs.current.set(id, el);
    } else {
      anchorButtonRefs.current.delete(id);
    }
  }, []);

  const subscribeAnchor = React.useCallback(
    (listener: () => void) => (streamAnchorStore ? streamAnchorStore.subscribe(listener) : NOOP_SUBSCRIBE()),
    [streamAnchorStore]
  );
  const getAnchorSnapshot = React.useCallback(
    () => (streamAnchorStore ? streamAnchorStore.getSnapshot() : activeAnchorId),
    [streamAnchorStore, activeAnchorId]
  );
  const subscribedAnchorId = React.useSyncExternalStore(
    subscribeAnchor,
    getAnchorSnapshot,
    getAnchorSnapshot
  );

  const rawHighlightId = isStreamMode && selectedCategory !== PRIVATE_CATEGORY_ID
    ? (subscribedAnchorId || 'all')
    : selectedCategory;
  const highlightedId = React.useMemo(
    () => resolveSidebarHighlightId(rawHighlightId, categories, collapsedCategoryIds, isSidebarCollapsed),
    [rawHighlightId, categories, collapsedCategoryIds, isSidebarCollapsed]
  );

  React.useEffect(() => {
    if (!isStreamMode || selectedCategory === PRIVATE_CATEGORY_ID) return;
    const container = scrollContainerRef.current;
    const el = anchorButtonRefs.current.get(highlightedId);
    if (!container || !el) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    if (elRect.top < containerRect.top + 8 || elRect.bottom > containerRect.bottom - 8) {
      el.scrollIntoView({ block: 'nearest', behavior: 'auto' });
    }
  }, [isStreamMode, selectedCategory, highlightedId]);

  const pinnedCount = linkCounts['pinned'] || 0;
  const topButtonLabel = isStreamMode && pinnedCount === 0 ? t('sidebar.backToTop') : t('sidebar.pinnedSites');
  const isTopHighlighted = highlightedId === 'all';

  return (
    <aside
      className={`
        nav-sidebar fixed lg:static inset-y-0 left-0 z-30 ${sidebarWidthClass} transform transition-[transform,width] duration-200 ease-out
        bg-white dark:bg-slate-950 border-r border-slate-200/80 dark:border-slate-800/80 flex flex-col
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
      `}
    >
      {/* Header */}
      <div className={`h-14 flex items-center justify-center border-b border-slate-100/80 dark:border-slate-800/80 shrink-0 relative ${isSidebarCollapsed ? 'px-2' : 'px-4'}`}>
        <div className={`flex items-center ${isSidebarCollapsed ? 'w-full justify-center' : 'gap-2'}`}>
          {isSidebarCollapsed ? (
            <button
              onClick={onToggleCollapsed}
              className="h-9 w-9 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center transition-colors cursor-pointer shadow-sm hover:border-accent/40 hover:bg-white dark:hover:bg-slate-800 group"
              title={t('sidebar.expand')}
            >
              <span className="font-mono font-black text-xl text-slate-700 dark:text-slate-200 group-hover:text-accent transition-colors">{navTitleShort || '大'}</span>
            </button>
          ) : (
            <div className="lg:hidden"><SidebarBrand navTitleText={navTitleText} /></div>
          )}
        </div>

        {!isSidebarCollapsed && (
          <button
            onClick={onToggleCollapsed}
            className="hidden lg:inline-flex absolute right-2 p-1.5 text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-accent/50 transition-colors"
            title={t('sidebar.collapse')}
            aria-label={t('sidebar.collapse')}
          >
            <ChevronLeft size={16} />
          </button>
        )}
      </div>

      {/* Categories - 减少顶部间距 */}
      <div
        ref={scrollContainerRef}
        className={`flex-1 overflow-y-auto scrollbar-hide ${isSidebarCollapsed ? 'px-2 pt-2 pb-4' : 'px-3 pt-2 pb-4'}`}
      >
        {/* All / Pinned */}
        <button
          ref={setAnchorButtonRef('all')}
          onClick={onSelectAll}
          title={topButtonLabel}
          className={`relative w-full rounded-xl transition-colors duration-150 mb-1 group ${isSidebarCollapsed ? 'flex items-center justify-center p-2.5' : 'flex items-center gap-3 px-3 py-2.5'} ${isTopHighlighted
            ? 'bg-gradient-to-r from-accent/20 via-accent/5 to-transparent text-accent shadow-sm border border-accent/10'
            : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
            }`}
        >
          {!isSidebarCollapsed && isTopHighlighted && (
            <span className="absolute left-0.5 top-1/2 -translate-y-1/2 h-6 w-1 rounded-full bg-accent"></span>
          )}
          <div className={`flex items-center justify-center transition-colors ${isSidebarCollapsed ? 'p-2 rounded-lg' : 'p-1'} ${isTopHighlighted ? 'text-accent' : 'text-slate-500 dark:text-slate-400'}`}>
            <Icon name="Pin" size={18} />
          </div>
          {!isSidebarCollapsed && (
            <>
              <span className="font-medium flex-1 text-left">{topButtonLabel}</span>
              {pinnedCount > 0 && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${isTopHighlighted ? 'bg-accent/20 text-accent' : 'bg-slate-50 dark:bg-slate-800/50 text-slate-400 border border-slate-200/50 dark:border-slate-700/50'}`}>
                  {pinnedCount}
                </span>
              )}
            </>
          )}
        </button>

        {!isSidebarCollapsed && workspaces.length > 0 && (
          <div className="mb-3 px-1">
            <label
              htmlFor="ynav-sidebar-workspace"
              className="block px-2 mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500"
            >
              {t('sidebar.workspace')}
            </label>
            <select
              id="ynav-sidebar-workspace"
              value={activeWorkspaceId || 'all'}
              onChange={(event) => onSelectWorkspace?.(event.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-accent"
            >
              <option value="all">{t('sidebar.allSites')}</option>
              {workspaces.map(workspace => (
                <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
              ))}
            </select>
          </div>
        )}

        {/* Category Header */}
        <div className={`flex items-center mt-4 mb-2 ${isSidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'}`}>
          {!isSidebarCollapsed && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                {t('sidebar.categories')}
              </span>
              {isStreamMode && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-400">
                  {t('sidebar.locate')}
                </span>
              )}
            </div>
          )}
          {!readOnly && (
            <button
              onClick={onOpenCategoryManager}
              className="p-1 text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md focus:outline-none focus:ring-2 focus:ring-accent/50 transition-colors"
              title={t('sidebar.manageCategories')}
              aria-label={t('sidebar.manageCategories')}
            >
              <Settings size={13} />
            </button>
          )}
        </div>

        {/* Category List */}
        <div className="space-y-0.5">
          {categoryTree.map(({ cat, depth, hasChildren }) => {
            // 收起成纯图标条时，只显示顶级分类
            if (isSidebarCollapsed && depth > 0) return null;
            // 父分类被折叠时，隐藏其子分类
            if (depth > 0 && cat.parentId && collapsedCategoryIds.has(cat.parentId)) return null;

            const isSelected = highlightedId === cat.id;
            const count = linkCounts[cat.id] || 0;
            const isCollapsed = collapsedCategoryIds.has(cat.id);

            const rowPadding = isSidebarCollapsed
              ? 'p-2.5'
              : hasChildren
                ? 'pl-6 pr-3 py-2'
                : depth > 0
                  ? 'pl-9 pr-3 py-2'
                  : 'px-3 py-2';

            return (
              <div key={cat.id} className="relative flex items-center">
                {!isSidebarCollapsed && hasChildren && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCategoryCollapsed(cat.id);
                    }}
                    className="absolute left-1 z-10 p-0.5 rounded text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    title={isCollapsed ? t('sidebar.expandSub') : t('sidebar.collapseSub')}
                    aria-label={isCollapsed ? t('sidebar.expandSub') : t('sidebar.collapseSub')}
                    aria-expanded={!isCollapsed}
                  >
                    {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </button>
                )}
                <button
                  ref={setAnchorButtonRef(cat.id)}
                  onClick={() => onSelectCategory(cat)}
                  title={isSidebarCollapsed ? cat.name : undefined}
                  className={`relative w-full rounded-xl transition-colors duration-150 group ${isSidebarCollapsed
                    ? 'flex items-center justify-center p-2.5'
                    : `flex items-center gap-3 ${rowPadding}`
                    } ${isSelected
                      ? 'bg-gradient-to-r from-accent/20 via-accent/5 to-transparent text-accent shadow-sm border border-accent/10'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                    }`}
                >
                  {!isSidebarCollapsed && isSelected && (
                    <span className="absolute left-0.5 top-1/2 -translate-y-1/2 h-6 w-1 rounded-full bg-accent"></span>
                  )}
                  <div className={`flex items-center justify-center transition-colors ${isSidebarCollapsed ? 'p-2 rounded-lg' : depth > 0 ? 'p-1 rounded-md' : 'p-1.5 rounded-md'
                    } ${isSelected
                      ? 'text-accent'
                      : 'text-slate-500 dark:text-slate-500'
                    }`}>
                    <Icon name={cat.icon} size={depth > 0 ? 14 : 16} />
                  </div>
                  {!isSidebarCollapsed && (
                    <>
                      <span className={`truncate flex-1 text-left ${depth > 0 ? 'text-[13px]' : 'text-sm'} ${isSelected ? 'font-medium' : ''}`}>{cat.name}</span>
                      {count > 0 && (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold transition-all ${isSelected ? 'bg-accent/20 text-accent' : 'bg-slate-50 dark:bg-slate-800/50 text-slate-400 border border-slate-200/50 dark:border-slate-700/50 group-hover:bg-slate-100 dark:group-hover:bg-slate-700 group-hover:border-transparent'}`}>
                          {count}
                        </span>
                      )}
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-auto">
        {privacyGroupEnabled && (
          <div className={`${isSidebarCollapsed ? 'px-2' : 'px-3'} pb-3`}>
            <button
              onClick={onSelectPrivate}
              title={t('sidebar.privacyGroup')}
              className={`relative w-full rounded-xl transition-colors duration-150 group ${isSidebarCollapsed ? 'flex items-center justify-center p-2.5' : 'flex items-center gap-3 px-3 py-2.5'} ${selectedCategory === PRIVATE_CATEGORY_ID
                ? 'bg-gradient-to-r from-accent/20 via-accent/5 to-transparent text-accent shadow-sm border border-accent/10'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-200 border border-transparent'
                }`}
            >
              {!isSidebarCollapsed && selectedCategory === PRIVATE_CATEGORY_ID && (
                <span className="absolute left-0.5 top-1/2 -translate-y-1/2 h-6 w-1 rounded-full bg-accent"></span>
              )}
              <div className={`flex items-center justify-center transition-colors ${isSidebarCollapsed ? 'p-2 rounded-lg' : 'p-1'} ${selectedCategory === PRIVATE_CATEGORY_ID ? 'text-accent' : 'text-slate-500 dark:text-slate-400'}`}>
                <Icon name="Lock" size={18} />
              </div>
              {!isSidebarCollapsed && (
                <>
                  <span className="font-medium flex-1 text-left">{t('sidebar.privacyGroup')}</span>
                  {isPrivateUnlocked && privateCount > 0 && (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${selectedCategory === PRIVATE_CATEGORY_ID ? 'bg-accent/20 text-accent' : 'bg-slate-50 dark:bg-slate-800/50 text-slate-400 border border-slate-200/50 dark:border-slate-700/50'}`}>
                      {privateCount}
                    </span>
                  )}
                </>
              )}
            </button>
          </div>
        )}

        {!isSidebarCollapsed && (
          <div className="px-3 pb-4">
            {onOpenHelp && (
              <button
                type="button"
                onClick={onOpenHelp}
                className="mb-3 flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] text-slate-500 hover:bg-slate-100 hover:text-accent dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
              >
                <HelpCircle size={12} />
                {t('sidebar.help')}
              </button>
            )}
            <div className="flex w-full items-center justify-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="font-mono font-semibold truncate max-w-[140px]" title={`${FOOTER_BRAND_NAME} v${__APP_VERSION__}`}>{FOOTER_BRAND_NAME} v{__APP_VERSION__}</span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <a
                href={repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-slate-600 dark:hover:text-slate-300 transition-colors"
              >
                GitHub
              </a>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

export default React.memo(Sidebar);
