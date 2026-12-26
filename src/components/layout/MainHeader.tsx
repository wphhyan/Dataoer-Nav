import ClockWidget from './ClockWidget';
import HitokotoInline from './HitokotoInline';
import { useRecentVisits } from '../../hooks/useRecentVisits';
import QuickLinks from './QuickLinks';
import { Layers } from 'lucide-react';
import type { LinkItem } from '../../types';
import React, { useState } from 'react';
import {
  Search,
  Moon,
  Sun,
  Menu,
  Monitor,
  Settings,
  GripVertical,
  X,
  LayoutGrid,
  List,
  ListOrdered,
  Grid3X3,
  Network,
  ChevronDown,
  Check,
  CheckCircle,
  MoveHorizontal,
  MoreHorizontal, FolderSearch, Server,
  RotateCcw
} from 'lucide-react';
import { CardStyle, ExternalSearchSource, SearchMode } from '../../types';
import { buildFaviconProxyUrlFromLink } from '../../utils/iconUrl';
import {
  CONTENT_WIDTH_DEFAULT,
  CONTENT_WIDTH_MIN,
  CONTENT_WIDTH_PRESETS,
  CONTENT_WIDTH_SLIDER_MAX,
  CONTENT_WIDTH_STEP,
  applyContentMaxWidthCssVar,
  contentWidthToSliderValue,
  estimateGridColumns,
  formatContentWidthPresetLabel,
  formatContentWidthPresetShortLabel,
  formatContentWidthLabel,
  getEffectiveRenderedWidth,
  measureAvailableContentWidth,
  normalizeContentMaxWidth,
  sliderValueToContentWidth
} from '../../utils/pageWidth';
import { useI18n } from '../../i18n';

interface MainHeaderProps {
  showGreeting: boolean;
  showClock: boolean;
  showClockSeconds?: boolean;
  showHitokoto?: boolean;
  quickLinks: LinkItem[];
  trackableRecentIds?: Set<string> | null;
  pinned: LinkItem[];
  categoryCount: number;
  privateView: boolean;
  navTitleText: string;
  siteCardStyle: CardStyle;
  contentMaxWidth?: number;
  themeMode: 'light' | 'dark' | 'system';
  darkMode: boolean;
  isMobileSearchOpen: boolean;
  searchMode: SearchMode;
  searchQuery: string;
  externalSearchSources: ExternalSearchSource[];
  selectedSearchSource: ExternalSearchSource | null;
  activeRouteMode?: string;
  effectiveRouteName?: string | null;
  matchedRulePattern?: string;
  availableRoutes?: Array<{ name: string; count: number }>;
  routeRulesCount?: number;
  canSortPinned: boolean;
  canSortCategory: boolean;
  isSortingPinned: boolean;
  isSortingCategory: boolean;
  hasPinnedChanges?: boolean;
  hasCategoryChanges?: boolean;
  readOnly?: boolean;
  onOpenSidebar: () => void;
  onSetTheme: (mode: 'light' | 'dark' | 'system') => void;
  onViewModeChange: (mode: CardStyle) => void;
  onContentWidthChange?: (width: number) => void;
  onRouteModeChange?: (mode: string) => void;
  onSearchModeChange: (mode: SearchMode) => void;
  onOpenSearchConfig: () => void;
  onSearchQueryChange: (value: string) => void;
  onExternalSearch: () => void;
  onSearchSourceSelect: (source: ExternalSearchSource) => void;
  onToggleMobileSearch: () => void;
  onStartPinnedSorting: () => void;
  onPinnedReorder: (activeId: string, overId: string) => void;
  onMovePinnedToEdge?: (linkId: string, edge: 'top' | 'bottom') => void;
  onSelectAll: () => void;
  onStartCategorySorting: () => void;
  onSavePinnedSorting: () => void;
  onCancelPinnedSorting: () => void;
  onSaveCategorySorting: () => void;
  onCancelCategorySorting: () => void;
  onAddLink: () => void;
  onOpenServices: () => void;
  servicesDue: number;
  onOpenSmart: () => void;
  onOpenOrganizer?: () => void;
  onOpenSettings: () => void;
  onOpenCommandPalette: () => void;
}

const MainHeader: React.FC<MainHeaderProps> = ({
  navTitleText, showGreeting, showClock, showClockSeconds = true, showHitokoto = true, quickLinks, trackableRecentIds = null, pinned, categoryCount, privateView,
  siteCardStyle,
  contentMaxWidth = CONTENT_WIDTH_DEFAULT,
  themeMode,
  darkMode,
  isMobileSearchOpen,
  searchMode,
  searchQuery,
  externalSearchSources,
  selectedSearchSource,
  activeRouteMode = 'auto',
  effectiveRouteName,
  matchedRulePattern,
  availableRoutes = [] as Array<{ name: string; count: number }>,
  routeRulesCount = 0,
  canSortPinned,
  canSortCategory,
  isSortingPinned,
  isSortingCategory,
  hasPinnedChanges = false,
  hasCategoryChanges = false,
  readOnly = false,
  onOpenSidebar,
  onSetTheme,
  onViewModeChange,
  onContentWidthChange,
  onRouteModeChange,
  onSearchModeChange,
  onOpenSearchConfig,
  onSearchQueryChange,
  onExternalSearch,
  onSearchSourceSelect,
  onToggleMobileSearch,
  onStartPinnedSorting,
  onPinnedReorder,
  onMovePinnedToEdge,
  onSelectAll,
  onStartCategorySorting,
  onSavePinnedSorting,
  onCancelPinnedSorting,
  onSaveCategorySorting,
  onCancelCategorySorting,
  onAddLink,
  onOpenServices, servicesDue, onOpenSmart, onOpenOrganizer,
  onOpenSettings,
  onOpenCommandPalette
}) => {
  const { t, language } = useI18n();
  const showSortControls = canSortPinned || canSortCategory || isSortingPinned || isSortingCategory;
  const sortLabel = canSortPinned ? t('header.sortPinned') : t('header.sortCategory');
  const isSorting = isSortingPinned || isSortingCategory;

  const visits = useRecentVisits(trackableRecentIds, privateView);

  // Search source popup hover state (kept local so hover never re-renders App)
  const [showSearchSourcePopup, setShowSearchSourcePopup] = useState(false);
  const [hoveredSearchSource, setHoveredSearchSource] = useState<ExternalSearchSource | null>(null);
  const [isIconHovered, setIsIconHovered] = useState(false);
  const [isPopupHovered, setIsPopupHovered] = useState(false);
  const hideTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Dropdown states
  const [showRouteMenu, setShowRouteMenu] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [mobileMenuView, setMobileMenuView] = useState<'closed' | 'main' | 'theme' | 'route'>('closed');
  const showRouteSwitcher = availableRoutes.length > 0 || routeRulesCount > 0;

  // Keep the slider in place during a drag; apply the layout once on release.
  const normalizedPropWidth = normalizeContentMaxWidth(contentMaxWidth);
  const [showWidthMenu, setShowWidthMenu] = useState(false);
  const [draftWidth, setDraftWidth] = useState<number>(normalizedPropWidth);
  const draftWidthRef = React.useRef<number>(normalizedPropWidth);
  const [availableWidth, setAvailableWidth] = useState<number | null>(null);

  const setDraftWidthSync = React.useCallback((next: number) => {
    draftWidthRef.current = next;
    setDraftWidth(next);
  }, []);

  React.useEffect(() => {
    if (!showWidthMenu) {
      setDraftWidthSync(normalizedPropWidth);
    }
  }, [normalizedPropWidth, showWidthMenu, setDraftWidthSync]);

  React.useEffect(() => {
    if (!showWidthMenu) return;
    const syncAvailable = () => setAvailableWidth(measureAvailableContentWidth());
    syncAvailable();
    const scrollRoot = document.getElementById('ynav-main-scroll');
    const observer = typeof ResizeObserver !== 'undefined' && scrollRoot ? new ResizeObserver(syncAvailable) : null;
    if (scrollRoot) observer?.observe(scrollRoot);
    window.addEventListener('resize', syncAvailable);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', syncAvailable);
    };
  }, [showWidthMenu]);

  const commitWidth = React.useCallback((nextWidth: number) => {
    const normalized = normalizeContentMaxWidth(nextWidth);
    applyContentMaxWidthCssVar(normalized);
    if (normalized !== normalizedPropWidth) {
      onContentWidthChange?.(normalized);
    }
  }, [normalizedPropWidth, onContentWidthChange]);

  const closeWidthMenu = React.useCallback(() => {
    setShowWidthMenu(false);
    commitWidth(draftWidthRef.current);
  }, [commitWidth]);

  const displayWidth = showWidthMenu ? draftWidth : normalizedPropWidth;
  const effectiveWidth = getEffectiveRenderedWidth(displayWidth, availableWidth);
  const estimatedCols = effectiveWidth !== null ? estimateGridColumns(effectiveWidth, siteCardStyle, displayWidth) : null;
  const routeButtonLabel = activeRouteMode === 'auto'
    ? (effectiveRouteName ? t('header.autoRouteWith', { route: effectiveRouteName }) : t('header.autoRoute'))
    : activeRouteMode === 'default'
      ? t('header.defaultRoute')
      : activeRouteMode;
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const isComposingRef = React.useRef(false);

  React.useEffect(() => {
    if (isIconHovered || isPopupHovered) {
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
        hideTimeoutRef.current = null;
      }
      setShowSearchSourcePopup(true);
      return;
    }

    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
    }
    hideTimeoutRef.current = setTimeout(() => {
      setShowSearchSourcePopup(false);
      setHoveredSearchSource(null);
    }, 100);

    return () => {
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
      }
    };
  }, [isIconHovered, isPopupHovered]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        e.preventDefault();
        onOpenCommandPalette();
        return;
      }

      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/') {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
          return;
        }
        if (document.querySelector('.fixed.inset-0.z-50')) {
          return;
        }
        const inputEl = searchInputRef.current;
        if (inputEl && inputEl.offsetParent !== null) {
          e.preventDefault();
          inputEl.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onOpenCommandPalette]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 11) return t('dashboard.greetingMorning');
    if (hour < 14) return t('dashboard.greetingNoon');
    if (hour < 19) return t('dashboard.greetingAfternoon');
    return t('dashboard.greetingEvening');
  };

  const expanded = !privateView && (showGreeting || showClock || pinned.length > 0);
  const [quickTab, setQuickTab] = React.useState<"home" | "recent" | "pinned">("home");
  const searchBar = (
    <div className="relative w-full group">
      {searchMode === 'external' && showSearchSourcePopup && (
        <div
          className="absolute left-0 top-full mt-2 w-full bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200/80 dark:border-slate-700 p-3 z-50"
          onMouseEnter={() => setIsPopupHovered(true)}
          onMouseLeave={() => setIsPopupHovered(false)}
        >
          <div className="grid grid-cols-5 sm:grid-cols-5 gap-1.5">
            {externalSearchSources
              .filter((source) => source.enabled)
              .map((source, index) => (
                <button
                  key={index}
                  onClick={() => {
                    onSearchSourceSelect(source);
                    setShowSearchSourcePopup(false);
                    setHoveredSearchSource(null);
                  }}
                  onMouseEnter={() => setHoveredSearchSource(source)}
                  onMouseLeave={() => setHoveredSearchSource(null)}
                  aria-label={t('header.useSearchSource', { name: source.name })}
                  aria-pressed={selectedSearchSource?.id === source.id}
                  className={`px-2 py-2.5 text-sm rounded-lg transition-all flex flex-col items-center gap-1.5 ${selectedSearchSource?.id === source.id
                    ? 'bg-accent/15 text-accent'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                >
                  <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                    <img
                      src={buildFaviconProxyUrlFromLink(source.url)}
                      alt={source.name}
                      className="w-4 h-4"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.src = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9ImN1cnJlbnRDb2xvciIgc3Ryb2tlLXdpZHRoPSIyIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIGNsYXNzPSJsdWNpZGUgbHVjaWRlLXNlYXJjaCI+PHBhdGggZD0ibTIxIDIxLTQuMzQtNC4zNCI+PC9wYXRoPjxjaXJjbGUgY3g9IjExIiBjeT0iMTEiIHI9IjgiPjwvY2lyY2xlPjwvc3ZnPg==';
                      }}
                    />
                  </div>
                  <span className="truncate text-xs hidden sm:block">{source.name}</span>
                </button>
              ))}
          </div>
        </div>
      )}

      <div className="nav-search flex items-center h-11 rounded-2xl border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-900 shadow-sm transition-colors duration-150 group-focus-within:ring-2 group-focus-within:ring-accent/20 group-focus-within:border-accent/50 group-focus-within:bg-white dark:group-focus-within:bg-slate-900">
        <div className="flex items-center gap-1 pl-1.5 py-1">
          <button
            onClick={() => onSearchModeChange('internal')}
            className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${searchMode === 'internal'
              ? 'bg-white dark:bg-slate-800 text-accent shadow-sm ring-1 ring-slate-200 dark:ring-slate-700'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/50'
              }`}
            title={t('header.searchInternal')}
          >
            {t('header.internal')}
          </button>
          <button
            onClick={() => onSearchModeChange('external')}
            className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${searchMode === 'external'
              ? 'bg-white dark:bg-slate-800 text-accent shadow-sm ring-1 ring-slate-200 dark:ring-slate-700'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800/50'
              }`}
            title={t('header.external')}
          >
            {t('header.external')}
          </button>
        </div>

        {/* Vertical Separator */}
        <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 mx-2"></div>

        <div className="relative flex-1">
          <button
            type="button"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500 hover:text-accent transition-colors"
            onMouseEnter={() => searchMode === 'external' && setIsIconHovered(true)}
            onMouseLeave={() => setIsIconHovered(false)}
            onClick={() => {
              if (searchMode === 'external') {
                setShowSearchSourcePopup(prev => !prev);
              }
            }}
            title={searchMode === 'external' ? t('header.chooseSearchSource') : t('header.searchInternal')}
            aria-label={searchMode === 'external' ? t('header.chooseSearchSource') : t('header.searchInternal')}
          >
            {searchMode === 'internal' ? (
              <Search size={15} />
            ) : (hoveredSearchSource || selectedSearchSource) ? (
              <img
                src={buildFaviconProxyUrlFromLink((hoveredSearchSource || selectedSearchSource).url)}
                alt={(hoveredSearchSource || selectedSearchSource).name}
                className="w-4 h-4"
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  target.src = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiIgdmlld0JveD0iMCAwIDI0IDI0IiBmaWxsPSJub25lIiBzdHJva2U9ImN1cnJlbnRDb2xvciIgc3Ryb2tlLXdpZHRoPSIyIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIGNsYXNzPSJsdWNpZGUgbHVjaWRlLXNlYXJjaCI+PHBhdGggZD0ibTIxIDIxLTQuMzQtNC4zNCI+PC9wYXRoPjxjaXJjbGUgY3g9IjExIiBjeT0iMTEiIHI9IjgiPjwvY2lyY2xlPjwvc3ZnPg==';
                }}
              />
            ) : (
              <Search size={15} />
            )}
          </button>

          <input
            ref={searchInputRef}
            type="text"
            aria-label={t('header.searchAria')}
            title={searchMode === 'internal' ? t('header.searchSyntax') : undefined}
            placeholder={
              searchMode === 'internal'
                ? t('header.searchInternalPlaceholder')
                : selectedSearchSource
                  ? `${selectedSearchSource.name} · ${t('header.searchPlaceholder')}`
                  : t('header.searchWebPlaceholder')
            }
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            onCompositionStart={() => {
              isComposingRef.current = true;
            }}
            onCompositionEnd={() => {
              isComposingRef.current = false;
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.currentTarget.blur();
                return;
              }
              if (e.key === 'Enter' && searchMode === 'external') {
                if (isComposingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) {
                  return;
                }
                onExternalSearch();
              }
            }}
            className={`w-full h-full pl-10 ${searchQuery ? "pr-10" : "pr-24"} bg-transparent text-sm text-slate-800 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 outline-none focus:ring-0`}
            style={{ fontSize: '14px' }}
            inputMode="search"
            enterKeyHint="search"
          />

          {searchQuery ? (
            <button
              type="button"
              className="search-clear absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-slate-400 hover:text-slate-900 hover:bg-slate-100 dark:hover:text-slate-100 dark:hover:bg-slate-800"
              title={t('header.clearSearch')}
              aria-label={t('header.clearSearch')}
              onClick={() => {
                onSearchQueryChange('');
                searchInputRef.current?.focus();
              }}
            >
              <X size={18} />
            </button>
          ) : <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 pointer-events-none select-none">
            <kbd className="hidden md:inline-flex h-5 items-center rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 font-mono text-[10px] font-medium text-slate-500 dark:text-slate-400 border-b-2">
              /
            </kbd>
            <kbd className="hidden md:inline-flex h-5 items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 font-mono text-[10px] font-medium text-slate-500 dark:text-slate-400 border-b-2">
              <span className="text-xs">⌘</span>K
            </kbd>
          </div>}
        </div>

        {searchMode === 'external' && (
          <button
            onClick={onOpenSearchConfig}
            className="px-3 text-slate-400 hover:text-accent transition-colors"
            title={t('header.manageSearchSources')}
            aria-label={t('header.manageSearchSources')}
          >
            <Settings size={14} />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <header className="nav-header relative z-10 shrink-0">
      <div className="nav-tools flex items-center gap-3">
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={onOpenSidebar} aria-label={t('header.openSidebar')} className="lg:hidden p-2 -ml-2 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <Menu size={20} />
          </button>
        </div>

        <div className="nav-brand flex-1 md:flex-initial"><Layers size={26} /><span className="truncate">{navTitleText || 'Dataoer'}</span></div>
        {expanded && <nav className="nav-top-tabs" aria-label={t('header.navAria')}>
          <button onClick={() => { setQuickTab('home'); onSelectAll(); }} aria-pressed={quickTab === 'home'}>{t('header.myNav')}</button>
          <button onClick={() => setQuickTab('recent')} aria-pressed={quickTab === 'recent'}>{t('quickLinks.recent')}</button>
          <button onClick={() => setQuickTab('pinned')} aria-pressed={quickTab === 'pinned'}>{t('quickLinks.pinned')}</button>
        </nav>}
        {!expanded && <div className="flex-1 hidden md:flex justify-center">
          <div className="w-full max-w-xl transition-all duration-300 ease-out focus-within:max-w-2xl">
            {searchBar}
          </div>
        </div>}

        <div className="ml-auto flex items-center gap-2 shrink-0">
          {/* Mobile Search Toggle */}
          <button
            onClick={expanded ? () => searchInputRef.current?.focus() : onToggleMobileSearch}
            className="md:hidden p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-accent/50"
            title={t('common.search')}
            aria-label={t('common.search')}
          >
            <Search size={18} />
          </button>

          {/* View Mode Toggles (Desktop) */}
          <div className="hidden md:flex items-center p-1 rounded-xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 mr-1">
            <button
              onClick={() => onViewModeChange('detailed')}
              className={`p-1.5 rounded-lg transition-all ${siteCardStyle === 'detailed'
                ? 'bg-white dark:bg-slate-700 text-accent shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100/50 dark:hover:bg-slate-700/50'
                }`}
              title={t('header.detailedView')}
              aria-label={t('header.detailedView')}
            >
              <LayoutGrid size={16} />
            </button>
            <button
              onClick={() => onViewModeChange('simple')}
              className={`p-1.5 rounded-lg transition-all ${siteCardStyle === 'simple'
                ? 'bg-white dark:bg-slate-700 text-accent shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100/50 dark:hover:bg-slate-700/50'
                }`}
              title={t('header.simpleView')}
              aria-label={t('header.simpleView')}
            >
              <List size={16} />
            </button>
            <button
              onClick={() => onViewModeChange('compact')}
              className={`p-1.5 rounded-lg transition-all ${siteCardStyle === 'compact'
                ? 'bg-white dark:bg-slate-700 text-accent shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 hover:bg-slate-100/50 dark:hover:bg-slate-700/50'
                }`}
              title={t('header.compactView')}
              aria-label={t('header.compactView')}
            >
              <Grid3X3 size={16} />
            </button>
          </div>

          {/* Live Page Width Control (Desktop) */}
          {onContentWidthChange && (
            <div className="hidden md:block relative mr-1">
              <button
                type="button"
                onClick={() => {
                  if (showWidthMenu) {
                    closeWidthMenu();
                  } else {
                    setDraftWidthSync(normalizedPropWidth);
                    setAvailableWidth(measureAvailableContentWidth());
                    setShowWidthMenu(true);
                  }
                }}
                className={`p-2 rounded-xl border transition-colors ${
                  showWidthMenu || normalizedPropWidth !== CONTENT_WIDTH_DEFAULT
                    ? 'bg-accent/10 border-accent/30 text-accent'
                    : 'bg-slate-100/80 dark:bg-slate-800 border-slate-200/70 dark:border-slate-700/70 text-slate-500 dark:text-slate-400 hover:text-accent hover:border-accent/40'
                }`}
                title={t('header.widthTitle', { value: formatContentWidthLabel(displayWidth, language) })}
                aria-label={t('header.adjustWidth')}
                aria-expanded={showWidthMenu}
              >
                <MoveHorizontal size={16} />
              </button>

              {showWidthMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={closeWidthMenu}
                  />
                  <div className="absolute right-0 top-full mt-2 w-72 bg-white dark:bg-slate-800 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-700 p-4 z-50">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">{t('settings.width.label')}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-accent/10 text-accent font-mono text-xs font-semibold">
                          {formatContentWidthLabel(draftWidth, language)}
                        </span>
                        {draftWidth !== CONTENT_WIDTH_DEFAULT && (
                          <button
                            type="button"
                            onClick={() => {
                              setDraftWidthSync(CONTENT_WIDTH_DEFAULT);
                              commitWidth(CONTENT_WIDTH_DEFAULT);
                            }}
                            className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 hover:text-accent transition-colors"
                            title={t('header.widthResetTitle')}
                          >
                            <RotateCcw size={11} />
                            <span>{t('header.widthDefault')}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-3">
                      {estimatedCols !== null && availableWidth !== null ? (
                        draftWidth !== 0 && draftWidth > availableWidth
                          ? t('header.widthColumnsCapped', { available: availableWidth, cols: estimatedCols })
                          : t('header.widthColumns', { cols: estimatedCols, available: availableWidth })
                      ) : estimatedCols !== null ? (
                        t('header.widthColumnsNoWidth', { cols: estimatedCols })
                      ) : (
                        t('header.widthAuto')
                      )}
                    </div>

                    <input
                      type="range"
                      min={CONTENT_WIDTH_MIN}
                      max={CONTENT_WIDTH_SLIDER_MAX}
                      step={CONTENT_WIDTH_STEP}
                      value={contentWidthToSliderValue(draftWidth)}
                      onChange={(e) => {
                        const next = sliderValueToContentWidth(Number(e.target.value));
                        setDraftWidthSync(next);

                      }}
                      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
                      onPointerUp={(e) => commitWidth(sliderValueToContentWidth(Number(e.currentTarget.value)))}
                      onPointerCancel={(e) => commitWidth(sliderValueToContentWidth(Number(e.currentTarget.value)))}
                      onKeyUp={(e) => commitWidth(sliderValueToContentWidth(Number(e.currentTarget.value)))}
                      onBlur={(e) => commitWidth(sliderValueToContentWidth(Number(e.currentTarget.value)))}
                      className="w-full accent-accent cursor-pointer"
                      aria-label={t('header.widthSliderAria')}
                    />
                    <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-500 mt-1 mb-3">
                      <span>960px</span>
                      <span>1600px</span>
                      <span>{t('header.widthFull')}</span>
                    </div>

                    <div className="grid grid-cols-5 gap-1.5">
                      {CONTENT_WIDTH_PRESETS.map((preset) => {
                        const isActive = draftWidth === preset.value;
                        return (
                          <button
                            key={preset.value}
                            type="button"
                            onClick={() => {
                              setDraftWidthSync(preset.value);
                              commitWidth(preset.value);
                            }}
                            className={`py-1.5 px-1 rounded-lg text-[11px] font-medium border transition-colors ${
                              isActive
                                ? 'bg-accent text-white border-accent'
                                : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/50 hover:text-accent'
                            }`}
                            title={formatContentWidthPresetLabel(preset.value, language)}
                          >
                            {formatContentWidthPresetShortLabel(preset.value, language)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Multi-Route Switcher */}
          {showRouteSwitcher && onRouteModeChange && (
            <div className="relative mr-1 mobile-toolbar-secondary">
              <button
                type="button"
                onClick={() => setShowRouteMenu((prev) => !prev)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors duration-150 ${
                  effectiveRouteName
                    ? 'bg-accent/10 border-accent/30 text-accent'
                    : 'bg-slate-100/80 dark:bg-slate-800 border-slate-200/70 dark:border-slate-700/70 text-slate-600 dark:text-slate-300 hover:text-accent hover:border-accent/40'
                }`}
                title={matchedRulePattern ? t('header.routeRuleTitle', { pattern: matchedRulePattern }) : t('header.routeSwitchTitle')}
              >
                <Network size={14} />
                <span className="max-w-[84px] truncate">{routeButtonLabel}</span>
                <ChevronDown size={12} className="opacity-70" />
              </button>

              {showRouteMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowRouteMenu(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 w-56 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 overflow-hidden z-50 py-1 animate-in fade-in slide-in-from-top-2 duration-200">
                    <button
                      type="button"
                      onClick={() => {
                        onRouteModeChange('auto');
                        setShowRouteMenu(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors ${
                        activeRouteMode === 'auto'
                          ? 'bg-accent/10 text-accent font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <div className="text-left min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span>{t('header.routeAuto')}</span>
                        </div>
                        <div className="text-[10px] opacity-75 truncate">
                          {activeRouteMode === 'auto' && matchedRulePattern
                            ? t('header.routeRuleHit', { pattern: matchedRulePattern, route: effectiveRouteName || t('header.defaultRoute') })
                            : (routeRulesCount > 0 ? t('header.routeByRules') : t('header.routeNoRules'))}
                        </div>
                      </div>
                      {activeRouteMode === 'auto' && <Check size={14} className="shrink-0" />}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onRouteModeChange('default');
                        setShowRouteMenu(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors ${
                        activeRouteMode === 'default'
                          ? 'bg-accent/10 text-accent font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      <span>{t('header.routeDefaultMain')}</span>
                      {activeRouteMode === 'default' && <Check size={14} className="shrink-0" />}
                    </button>

                    {availableRoutes.length > 0 && (
                      <div className="my-1 border-t border-slate-100 dark:border-slate-700/70" />
                    )}

                    {availableRoutes.map((route) => {
                      const isActive = activeRouteMode.trim().toLowerCase() === route.name.trim().toLowerCase();
                      return (
                        <button
                          key={route.name}
                          type="button"
                          onClick={() => {
                            onRouteModeChange(route.name);
                            setShowRouteMenu(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs transition-colors ${
                            isActive
                              ? 'bg-accent/10 text-accent font-semibold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          <span className="truncate">{route.name}</span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400">
                              {route.count}
                            </span>
                            {isActive && <Check size={13} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Sort Controls */}
          {showSortControls && (
            isSorting ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm animate-in fade-in zoom-in-95 duration-200">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap" title={t('dashboard.sortingAutoSaved')}>
                  {t('header.sorting')}
                </span>
                <div className="w-px h-3 bg-slate-200 dark:bg-slate-700 mx-0.5"></div>
                {(isSortingPinned ? hasPinnedChanges : hasCategoryChanges) && (
                  <button
                    type="button"
                    onClick={isSortingPinned ? onCancelPinnedSorting : onCancelCategorySorting}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-colors"
                    title={t('dashboard.undoSort')}
                    aria-label={t('dashboard.undoSort')}
                  >
                    <RotateCcw size={12} />
                    <span>{t('dashboard.undoSort')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={isSortingPinned ? onSavePinnedSorting : onSaveCategorySorting}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition-colors"
                  title={t('dashboard.doneSort')}
                  aria-label={t('dashboard.doneSort')}
                >
                  <CheckCircle size={13} />
                  <span>{t('dashboard.doneSort')}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={canSortPinned ? () => { setQuickTab('pinned'); onStartPinnedSorting(); } : onStartCategorySorting}
                className="mobile-toolbar-secondary p-2 rounded-xl text-slate-500 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-800 transition-all border border-transparent hover:border-slate-200/50 dark:hover:border-white/5"
                title={sortLabel}
                aria-label={sortLabel}
              >
                <GripVertical size={18} />
              </button>
            )
          )}

          {/* Theme Toggle */}
          {/* Settings Group */}
          <div className="mobile-toolbar-secondary flex items-center gap-1 p-1 rounded-xl bg-slate-100/80 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 mr-2">
            {/* Theme Dropdown */}
            <div className="relative">
              <button
                onClick={() => setShowThemeMenu(!showThemeMenu)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-700 transition-all"
                title={t('header.theme')}
                aria-label={t('header.theme')}
              >
                {themeMode === 'system' ? <Monitor size={16} /> : darkMode ? <Moon size={16} /> : <Sun size={16} />}
              </button>

              {showThemeMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowThemeMenu(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 w-36 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 overflow-hidden z-50 animate-in fade-in slide-in-from-top-2 duration-200">
                    <button
                      onClick={() => { onSetTheme('light'); setShowThemeMenu(false); }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm transition-colors ${themeMode === 'light'
                        ? 'bg-accent/10 text-accent font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                    >
                      <Sun size={16} />
                      <span>{t('header.themeLight')}</span>
                    </button>
                    <button
                      onClick={() => { onSetTheme('dark'); setShowThemeMenu(false); }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm transition-colors ${themeMode === 'dark'
                        ? 'bg-accent/10 text-accent font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                    >
                      <Moon size={16} />
                      <span>{t('header.themeDark')}</span>
                    </button>
                    <button
                      onClick={() => { onSetTheme('system'); setShowThemeMenu(false); }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm transition-colors ${themeMode === 'system'
                        ? 'bg-accent/10 text-accent font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                        }`}
                    >
                      <Monitor size={16} />
                      <span>{t('header.themeSystem')}</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {!privateView && !readOnly && <button type="button" onClick={onOpenServices}
              className="relative rounded-lg p-1.5 text-slate-400 hover:text-accent"
              aria-label={t('services.title')} title={t('services.title') + ' · ' + t('services.due',{ count: servicesDue })}>
              <Server size={16}/>
              {servicesDue > 0 && <span className="absolute -right-1 -top-1 rounded-full bg-amber-500 px-1 text-[10px] text-black">{servicesDue}</span>}
            </button>}
            {!privateView && <button type="button" onClick={onOpenSmart} aria-label={t('smart.title')}
              title={t('smart.title')} className="rounded-lg p-1.5 text-slate-400 hover:text-accent">
              <FolderSearch size={16} />
            </button>}
            {/* Bookmark Organizer */}
            {!readOnly && onOpenOrganizer && (
              <button
                type="button"
                onClick={onOpenOrganizer}
                className="p-1.5 rounded-lg text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-700 transition-all"
                title={t('header.openOrganizer')}
                aria-label={t('header.openOrganizer')}
              >
                <ListOrdered size={16} />
              </button>
            )}

            {/* Settings Toggle */}
            <button
              onClick={onOpenSettings}
              className="p-1.5 rounded-lg text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-700 transition-all"
              title={t('header.openSettings')}
              aria-label={t('header.openSettings')}
            >
              <Settings size={16} />
            </button>
          </div>

          {/* Add Link - Primary Action */}
          {!readOnly && (
            <button
              onClick={onAddLink}
              className="nav-add flex items-center gap-1 px-3 py-2 text-sm font-semibold rounded-lg"
              title={t('header.addLink')}
              aria-label={t('header.addLink')}
            >
              <span className="flex items-center gap-0.5">
                <span className="text-lg leading-none">+</span> <span className="hidden sm:inline">{t('header.addLink')}</span>
              </span>
            </button>
          )}

          {/* Mobile overflow menu */}
          <div className="mobile-toolbar-more relative">
            <button
              type="button"
              onClick={() => setMobileMenuView(current => (current === 'closed' ? 'main' : 'closed'))}
              aria-label={t('header.more')}
              aria-expanded={mobileMenuView !== 'closed'}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <MoreHorizontal size={18} />
            </button>
            {mobileMenuView !== 'closed' && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMobileMenuView('closed')} />
                <div className="absolute right-0 top-full mt-2 z-50 w-56 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xl p-1">
                  {mobileMenuView === 'main' && (
                    <>
                      <button type="button" onClick={() => setMobileMenuView('theme')} className="mobile-more-item">
                        {themeMode === 'system' ? <Monitor size={16} /> : darkMode ? <Moon size={16} /> : <Sun size={16} />}
                        <span>{t('header.theme')}</span>
                      </button>
                      {showRouteSwitcher && onRouteModeChange && (
                        <button type="button" onClick={() => setMobileMenuView('route')} className="mobile-more-item">
                          <Network size={16} />
                          <span className="truncate">{routeButtonLabel}</span>
                        </button>
                      )}
                      {!privateView && !readOnly && <button type="button" className="mobile-more-item"
                        aria-label={t('services.title')} onClick={() => { setMobileMenuView('closed'); onOpenServices(); }}>
                        <Server size={16}/>{t('services.title')}
                        {servicesDue > 0 && <span className="text-amber-600">{servicesDue}</span>}
                      </button>}
                      {!privateView && <button type="button" className="mobile-more-item"
                        onClick={() => { setMobileMenuView('closed'); onOpenSmart(); }}>
                        <FolderSearch size={16} />{t('smart.title')}
                      </button>}
                      {!readOnly && onOpenOrganizer && (
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuView('closed');
                            onOpenOrganizer();
                          }}
                          className="mobile-more-item"
                        >
                          <ListOrdered size={16} />
                          <span>{t('header.openOrganizer')}</span>
                        </button>
                      )}
                      {showSortControls && !isSorting && (
                        <button
                          type="button"
                          onClick={() => {
                            setMobileMenuView('closed');
                            if (canSortPinned) {
                              setQuickTab('pinned');
                              onStartPinnedSorting();
                            } else {
                              onStartCategorySorting();
                            }
                          }}
                          className="mobile-more-item"
                        >
                          <GripVertical size={16} />
                          <span>{sortLabel}</span>
                        </button>
                      )}
                      <button type="button" onClick={() => { onOpenSettings(); setMobileMenuView('closed'); }} className="mobile-more-item">
                        <Settings size={16} />
                        <span>{t('header.openSettings')}</span>
                      </button>
                    </>
                  )}

                  {mobileMenuView === 'theme' && (
                    <>
                      <button
                        type="button"
                        onClick={() => { onSetTheme('light'); setMobileMenuView('closed'); }}
                        className={`mobile-more-item justify-between ${themeMode === 'light' ? 'bg-accent/10 text-accent font-medium' : ''}`}
                      >
                        <span className="flex items-center gap-2.5"><Sun size={16} /><span>{t('header.themeLight')}</span></span>
                        {themeMode === 'light' && <Check size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => { onSetTheme('dark'); setMobileMenuView('closed'); }}
                        className={`mobile-more-item justify-between ${themeMode === 'dark' ? 'bg-accent/10 text-accent font-medium' : ''}`}
                      >
                        <span className="flex items-center gap-2.5"><Moon size={16} /><span>{t('header.themeDark')}</span></span>
                        {themeMode === 'dark' && <Check size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => { onSetTheme('system'); setMobileMenuView('closed'); }}
                        className={`mobile-more-item justify-between ${themeMode === 'system' ? 'bg-accent/10 text-accent font-medium' : ''}`}
                      >
                        <span className="flex items-center gap-2.5"><Monitor size={16} /><span>{t('header.themeSystem')}</span></span>
                        {themeMode === 'system' && <Check size={14} />}
                      </button>
                    </>
                  )}

                  {mobileMenuView === 'route' && onRouteModeChange && (
                    <>
                      <button
                        type="button"
                        onClick={() => { onRouteModeChange('auto'); setMobileMenuView('closed'); }}
                        className={`mobile-more-item justify-between ${activeRouteMode === 'auto' ? 'bg-accent/10 text-accent font-semibold' : ''}`}
                      >
                        <div className="text-left min-w-0">
                          <div>{t('header.routeAuto')}</div>
                          <div className="text-[10px] opacity-75 truncate">
                            {activeRouteMode === 'auto' && matchedRulePattern
                              ? t('header.routeRuleHit', { pattern: matchedRulePattern, route: effectiveRouteName || t('header.defaultRoute') })
                              : (routeRulesCount > 0 ? t('header.routeByRules') : t('header.routeNoRules'))}
                          </div>
                        </div>
                        {activeRouteMode === 'auto' && <Check size={14} className="shrink-0" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => { onRouteModeChange('default'); setMobileMenuView('closed'); }}
                        className={`mobile-more-item justify-between ${activeRouteMode === 'default' ? 'bg-accent/10 text-accent font-semibold' : ''}`}
                      >
                        <span>{t('header.routeDefaultMain')}</span>
                        {activeRouteMode === 'default' && <Check size={14} className="shrink-0" />}
                      </button>
                      {availableRoutes.length > 0 && (
                        <div className="my-1 border-t border-slate-100 dark:border-slate-700/70" />
                      )}
                      {availableRoutes.map((route) => {
                        const isActive = activeRouteMode.trim().toLowerCase() === route.name.trim().toLowerCase();
                        return (
                          <button
                            key={route.name}
                            type="button"
                            onClick={() => { onRouteModeChange(route.name); setMobileMenuView('closed'); }}
                            className={`mobile-more-item justify-between ${isActive ? 'bg-accent/10 text-accent font-semibold' : ''}`}
                          >
                            <span className="truncate">{route.name}</span>
                            <span className="flex items-center gap-1.5 shrink-0">
                              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400">
                                {route.count}
                              </span>
                              {isActive && <Check size={13} />}
                            </span>
                          </button>
                        );
                      })}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {expanded && (
        <div className={`nav-hero ${!(showGreeting || showClock) ? "nav-hero-compact" : ""}`}>
          <div className="min-w-0 flex-1">
            <div className="nav-greeting">
              {showGreeting && <h1>{getGreeting()}{language === 'en' ? '.' : '。'}</h1>}
              {showClock && <ClockWidget showSeconds={showClockSeconds} />}
            </div>
            <div className="nav-meta">
              <span className="shrink-0">{t('header.summaryCount', { categories: categoryCount, links: quickLinks.length })}</span>
              {showHitokoto && <HitokotoInline />}
            </div>
            {searchBar}
          </div>
          {quickLinks.length > 0 && <QuickLinks {...visits} links={quickLinks} trackableIds={trackableRecentIds} pinned={pinned} route={effectiveRouteName} showRecent={!isSortingPinned && quickTab === "recent"} onShowRecent={value => setQuickTab(value ? "recent" : "pinned")} isSorting={isSortingPinned} onStartSorting={canSortPinned ? () => { setQuickTab('pinned'); onStartPinnedSorting(); } : undefined} onReorder={onPinnedReorder} onMoveToEdge={onMovePinnedToEdge} readOnly={readOnly} disabled={privateView} />}
        </div>
      )}
      {!expanded && isMobileSearchOpen && (
        <div className="md:hidden px-4 pb-3">
          {searchBar}
        </div>
      )}
    </header>
  );
};

export default React.memo(MainHeader);
