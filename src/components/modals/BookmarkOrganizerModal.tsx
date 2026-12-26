import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import NumberFlow from '@number-flow/react';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Check,
  FolderInput,
  GripVertical,
  Merge,
  Pin,
  PinOff,
  Redo2,
  Search,
  Trash2,
  Undo2,
  X
} from 'lucide-react';
import { Category, LinkItem } from '../../types';
import { useI18n } from '../../i18n';
import { LAST_VISITS_KEY, PRIVATE_CATEGORY_ID, RECENT_LINKS_KEY } from '../../utils/constants';
import { safeGetJsonStorage } from '../../utils/storage';
import {
  SortPreset,
  getLinkOrderValue,
  moveCategoryLinkToEdge,
  moveCategoryLinkToPosition,
  reorderLinksPreservingHidden,
  sortCategoryLinksByPreset
} from '../../utils/sorting';
import { useDialog } from '../ui/DialogProvider';
import { filterKeys, filterOrganizer, planMove, type OrganizerFilter } from '../../utils/organizer';
import { HEALTH_IGNORED_KEY, HEALTH_RESULTS_KEY, pruneHealthResults } from '../../utils/healthCheck';
import DuplicateReview from './DuplicateReview';
import OrganizerTags from './OrganizerTags';
import { getDuplicateLinkGroups, mergeDuplicateLinksByGroups } from '../../utils/linkMerge';
import { recordChangeLog } from '../../utils/changeLog';
import AutoSortMenu from '../ui/AutoSortMenu';

interface BookmarkOrganizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  links: LinkItem[];
  categories: Category[];
  initialCategoryId?: string;
  hiddenCategories: ReadonlySet<string>;
  canRevealHidden: boolean;
  onUpdateLinks: (previous: LinkItem[], next: LinkItem[]) => boolean;
  closeOnBackdrop?: boolean;
}

const MAX_HISTORY_STEPS = 30;
const ORGANIZER_PAGE_SIZE = 100;

interface OrganizerRowProps {
  link: LinkItem;
  index: number;
  totalCount: number;
  categoryName: string;
  categories: Category[];
  isSelected: boolean;
  canReorder: boolean;
  onToggleSelect: (id: string) => void;
  onMoveToPosition: (id: string, pos: number) => void;
  onMoveToEdge: (id: string, edge: 'top' | 'bottom') => void;
  onTogglePin: (id: string) => void;
  onMoveCategory: (id: string, categoryId: string) => void;
}

const SortableOrganizerRow: React.FC<OrganizerRowProps> = ({
  link,
  index,
  totalCount,
  categoryName,
  categories,
  isSelected,
  canReorder,
  onToggleSelect,
  onMoveToPosition,
  onMoveToEdge,
  onTogglePin,
  onMoveCategory
}) => {
  const { t } = useI18n();
  const [editingPos, setEditingPos] = useState(false);
  const [posDraft, setPosDraft] = useState(String(index + 1));

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: link.id, disabled: !canReorder });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition
  };

  const commitPosition = () => {
    const parsed = Number.parseInt(posDraft.trim(), 10);
    setEditingPos(false);
    if (Number.isFinite(parsed) && parsed !== index + 1) {
      onMoveToPosition(link.id, parsed);
    } else {
      setPosDraft(String(index + 1));
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-organizer-row={link.id}
      className={`group flex items-center gap-2 px-3 py-2 rounded-xl border transition-colors ${
        isDragging
          ? 'opacity-40 border-dashed border-accent bg-accent/5'
          : isSelected
            ? 'border-accent/50 bg-accent/5 dark:bg-accent/10'
            : 'border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900/70 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      <input
        type="checkbox"
        checked={isSelected}
        onChange={() => onToggleSelect(link.id)}
        aria-label={t('organizer.selectItem', { title: link.title })}
        className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-accent focus:ring-accent/30 shrink-0 cursor-pointer"
      />

      {canReorder ? (
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing touch-none select-none shrink-0"
          title={t('organizer.dragHandle')}
          aria-label={t('organizer.dragHandle')}
        >
          <GripVertical size={15} />
        </button>
      ) : (
        <span className="w-6 shrink-0" />
      )}

      {/* 1-based position badge (click to jump to exact position) */}
      {canReorder && editingPos ? (
        <input
          type="number"
          min={1}
          max={totalCount}
          value={posDraft}
          autoFocus
          onChange={(e) => setPosDraft(e.target.value)}
          onBlur={commitPosition}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitPosition();
            if (e.key === 'Escape') {
              setPosDraft(String(index + 1));
              setEditingPos(false);
            }
          }}
          aria-label={t('organizer.moveToPosition')}
          className="w-12 px-1.5 py-0.5 text-xs font-mono text-center rounded-md border border-accent bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none shrink-0"
        />
      ) : (
        <button
          type="button"
          disabled={!canReorder}
          onClick={() => {
            setPosDraft(String(index + 1));
            setEditingPos(true);
          }}
          title={canReorder ? t('organizer.clickToSetPosition') : undefined}
          className={`w-9 px-1 py-0.5 text-xs font-mono text-center rounded-md shrink-0 transition-colors ${
            canReorder
              ? 'text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 hover:bg-accent/15 hover:text-accent cursor-pointer'
              : 'text-slate-400 dark:text-slate-500 bg-slate-100/60 dark:bg-slate-800/60 cursor-default'
          }`}
        >
          {String(index + 1).padStart(2, '0')}
        </button>
      )}

      {/* Title, URL and tags */}
      <div className="min-w-0 flex-1 flex items-center gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">{link.title}</div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400" title={link.url}>{link.url}</div>
          {!!link.tags?.length && <div className="truncate text-[11px] text-accent">{link.tags.map(tag => '#' + tag).join('  ')}</div>}
        </div>
      </div>

      {/* Category badge / quick move */}
      <select
        value={link.categoryId}
        onChange={(e) => onMoveCategory(link.id, e.target.value)}
        aria-label={t('organizer.changeCategory', { title: link.title })}
        title={categoryName}
        className="max-w-[120px] px-2 py-1 text-xs rounded-lg border border-slate-200/80 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 focus:outline-none focus:border-accent shrink-0"
      >
        {categories.map((cat) => (
          <option key={cat.id} value={cat.id}>
            {cat.parentId ? `↳ ${cat.name}` : cat.name}
          </option>
        ))}
      </select>

      {/* Quick actions */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => onTogglePin(link.id)}
          title={link.pinned ? t('organizer.unpin') : t('organizer.pin')}
          aria-label={link.pinned ? t('organizer.unpin') : t('organizer.pin')}
          className={`p-1.5 rounded-lg transition-colors ${
            link.pinned
              ? 'text-amber-500 bg-amber-500/10 hover:bg-amber-500/20'
              : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {link.pinned ? <Pin size={13} /> : <PinOff size={13} />}
        </button>

        {canReorder && (
          <>
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onMoveToEdge(link.id, 'top')}
              title={t('dashboard.moveToTop')}
              aria-label={t('dashboard.moveToTop')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <ArrowUpToLine size={13} />
            </button>
            <button
              type="button"
              disabled={index === totalCount - 1}
              onClick={() => onMoveToEdge(link.id, 'bottom')}
              title={t('dashboard.moveToBottom')}
              aria-label={t('dashboard.moveToBottom')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-accent hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <ArrowDownToLine size={13} />
            </button>
          </>
        )}
      </div>
    </div>
  );
};

const BookmarkOrganizerModal: React.FC<BookmarkOrganizerModalProps> = ({
  isOpen,
  onClose,
  links,
  categories,
  initialCategoryId,
  hiddenCategories,
  canRevealHidden,
  onUpdateLinks,
  closeOnBackdrop = true
}) => {
  const { t } = useI18n();
  const { confirm } = useDialog();
  const historyLinksRef = useRef(links);
  const currentHistory = historyLinksRef.current === links;

  const publicCategories = useMemo(
    () => categories.filter(c => c.id !== PRIVATE_CATEGORY_ID && (canRevealHidden || !hiddenCategories.has(c.id))),
    [categories, canRevealHidden, hiddenCategories]
  );

  const defaultCategoryId = useMemo(() => {
    if (
      initialCategoryId &&
      initialCategoryId !== 'all' &&
      initialCategoryId !== PRIVATE_CATEGORY_ID &&
      publicCategories.some((c) => c.id === initialCategoryId)
    ) {
      return initialCategoryId;
    }
    return publicCategories[0]?.id || 'all';
  }, [initialCategoryId, publicCategories]);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(defaultCategoryId);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState<OrganizerFilter>('all');
  const [review, setReview] = useState(false);
  const [health] = useState(() => pruneHealthResults(safeGetJsonStorage(HEALTH_RESULTS_KEY, {})));
  const [ignored] = useState(() => {
    const raw = safeGetJsonStorage<unknown>(HEALTH_IGNORED_KEY, []);
    return new Set<string>(Array.isArray(raw) ? raw : []);
  });
  const [visits] = useState(() => safeGetJsonStorage<Record<string, number>>(LAST_VISITS_KEY, {}) ?? {});
  const [batchTargetCategory, setBatchTargetCategory] = useState<string>(
    publicCategories[0]?.id || ''
  );
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<LinkItem[][]>([]);
  const [redoStack, setRedoStack] = useState<LinkItem[][]>([]);
  const [renderLimit, setRenderLimit] = useState<number>(ORGANIZER_PAGE_SIZE);

  useEffect(() => {
    if (isOpen) {
      setSelectedCategoryId(defaultCategoryId);
      setSearchQuery('');
      setSelectedIds(new Set());
      setUndoStack([]);
      setRedoStack([]);
      setRenderLimit(ORGANIZER_PAGE_SIZE);
      setBatchTargetCategory(publicCategories[0]?.id || '');
    }
  }, [isOpen, defaultCategoryId, publicCategories]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    publicCategories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [publicCategories]);

  const scopedLinks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return links
      .filter((link) => {
        if (link.categoryId === PRIVATE_CATEGORY_ID) return false;
        if (!canRevealHidden && (link.hidden || hiddenCategories.has(link.categoryId))) return false;
        if (selectedCategoryId !== 'all' && link.categoryId !== selectedCategoryId) return false;
        if (!q) return true;
        return (
          link.title.toLowerCase().includes(q) ||
          link.url.toLowerCase().includes(q) ||
          Boolean(link.tags?.some((tag) => tag.toLowerCase().includes(q)))
        );
      })
      .slice()
      .sort((a, b) => getLinkOrderValue(a) - getLinkOrderValue(b));
  }, [links, selectedCategoryId, searchQuery, canRevealHidden, hiddenCategories]);

  const visibleLinks = useMemo(() => filterOrganizer(scopedLinks, filter, health, ignored, visits),
    [scopedLinks, filter, health, ignored, visits]);
  const selected = useMemo(() => new Set(visibleLinks.filter(link => selectedIds.has(link.id)).map(link => link.id)),
    [visibleLinks, selectedIds]);
  const move = useMemo(() => selected.size ? planMove(links, selected, batchTargetCategory, hiddenCategories) : null,
    [links, selected, batchTargetCategory, hiddenCategories]);
  useEffect(() => {
    if (selected.size !== selectedIds.size) setSelectedIds(selected);
  }, [selected, selectedIds]);
  useEffect(() => {
    setReview(false);
    setRenderLimit(ORGANIZER_PAGE_SIZE);
  }, [filter, searchQuery, selectedCategoryId]);

  const visibleIds = useMemo(() => visibleLinks.map((l) => l.id), [visibleLinks]);
  const duplicateGroups = useMemo(() => getDuplicateLinkGroups(visibleLinks), [visibleLinks]);
  const duplicateExtraCount = useMemo(
    () => duplicateGroups.reduce((sum, g) => sum + (g.length - 1), 0),
    [duplicateGroups]
  );
  const renderedLinks = useMemo(
    () => (visibleLinks.length > renderLimit ? visibleLinks.slice(0, renderLimit) : visibleLinks),
    [visibleLinks, renderLimit]
  );
  const renderedIds = useMemo(() => renderedLinks.map((l) => l.id), [renderedLinks]);
  const hasMoreToRender = visibleLinks.length > renderedLinks.length;
  const grouped = filter === 'exact' || filter === 'similar' || filter === 'domain';
  const canReorder = !grouped && visibleLinks.length > 1;
  const reviewing = review && duplicateGroups.length > 0;

  const commitChange = useCallback(
    (nextLinks: LinkItem[]) => {
      if (nextLinks === links || !onUpdateLinks(links, nextLinks)) return false;
      setUndoStack((prev) => [...(currentHistory ? prev.slice(-(MAX_HISTORY_STEPS - 1)) : []), links]);
      setRedoStack([]);
      historyLinksRef.current = nextLinks;
      return true;
    },
    [links, onUpdateLinks, currentHistory]
  );

  const handleUndo = useCallback(() => {
    if (!currentHistory || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    if (!onUpdateLinks(links, previous)) return;
    historyLinksRef.current = previous;
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-(MAX_HISTORY_STEPS - 1)), links]);
  }, [undoStack, links, onUpdateLinks, currentHistory]);

  const handleRedo = useCallback(() => {
    if (!currentHistory || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    if (!onUpdateLinks(links, next)) return;
    historyLinksRef.current = next;
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY_STEPS - 1)), links]);
  }, [redoStack, links, onUpdateLinks, currentHistory]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.getElementById('ynav-confirm-title')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleUndo, handleRedo, onClose]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const next = reorderLinksPreservingHidden(
      links,
      selectedCategoryId,
      String(active.id),
      String(over.id),
      visibleIds
    );
    commitChange(next);
  };

  const handleMoveToPosition = useCallback(
    (linkId: string, pos: number) => {
      const next = moveCategoryLinkToPosition(links, selectedCategoryId, linkId, pos, visibleIds);
      commitChange(next);
    },
    [links, selectedCategoryId, visibleIds, commitChange]
  );

  const handleMoveToEdge = useCallback(
    (linkId: string, edge: 'top' | 'bottom') => {
      const next = moveCategoryLinkToEdge(links, selectedCategoryId, linkId, edge, visibleIds);
      commitChange(next);
    },
    [links, selectedCategoryId, visibleIds, commitChange]
  );

  const handleAutoSort = useCallback(
    (preset: SortPreset) => {
      const recentRaw = safeGetJsonStorage<unknown>(RECENT_LINKS_KEY, []);
      const recentIds = Array.isArray(recentRaw)
        ? recentRaw.filter((id): id is string => typeof id === 'string')
        : [];
      const next = sortCategoryLinksByPreset(
        links,
        selectedCategoryId,
        preset,
        recentIds,
        visibleIds
      );
      commitChange(next);
    },
    [links, selectedCategoryId, visibleIds, commitChange]
  );

  const handleTogglePin = useCallback(
    (linkId: string) => {
      const next = links.map((l) =>
        l.id === linkId ? { ...l, pinned: !l.pinned } : l
      );
      commitChange(next);
    },
    [links, commitChange]
  );

  const handleMoveSingleCategory = useCallback(
    (linkId: string, targetCategoryId: string) => {
      const plan = planMove(links, new Set([linkId]), targetCategoryId, hiddenCategories);
      if (plan.changed) commitChange(plan.next);
    },
    [links, hiddenCategories, commitChange]
  );

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const allVisibleSelected =
    visibleLinks.length > 0 && visibleLinks.every((l) => selectedIds.has(l.id));

  const handleToggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleIds));
    }
  };

  const applyBatch = (next: LinkItem[]) => {
    if (!commitChange(next)) return false;
    setSelectedIds(new Set());
    return true;
  };

  const handleBatchMove = () => {
    if (move?.changed && categoryNameMap.has(batchTargetCategory)) applyBatch(move.next);
  };

  const handleBatchPin = (pinned: boolean) => {
    if (!visibleLinks.some(link => selected.has(link.id) && Boolean(link.pinned) !== pinned)) return;
    applyBatch(links.map(link => selected.has(link.id) && Boolean(link.pinned) !== pinned
      ? { ...link, pinned, pinnedOrder: undefined } : link));
  };

  const handleBatchDelete = async () => {
    const ids = new Set(visibleIds.filter(id => selectedIds.has(id)));
    const count = ids.size;
    if (count === 0) return;
    if (count > 1 && !await confirm({
      title: t('organizer.deleteConfirm', { count }),
      message: t('organizer.deleteRecycleHint'),
      variant: 'danger'
    })) return;
    const next = links.filter(link => !ids.has(link.id));
    if (!commitChange(next)) return;
    setSelectedIds(new Set());
  };

  const handleMergeDuplicates = (group: LinkItem[]) => {
    const { links: next, mergedCount } = mergeDuplicateLinksByGroups(links, [group], hiddenCategories);
    if (mergedCount > 0 && commitChange(next)) {
      if (duplicateGroups.length === 1) setReview(false);
      recordChangeLog({ action: 'merge', summary: '', count: mergedCount });
      setSelectedIds(new Set());
    }
  };

  const activeDragLink = useMemo(
    () => (activeDragId ? visibleLinks.find((l) => l.id === activeDragId) || null : null),
    [activeDragId, visibleLinks]
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-sm"
      onClick={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={t('organizer.title')}
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white truncate">
              {t('organizer.title')}
            </h2>
            <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              <NumberFlow value={visibleLinks.length} />
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!currentHistory || undoStack.length === 0}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-accent disabled:opacity-40 disabled:pointer-events-none transition-colors"
              title={t('organizer.undo')}
            >
              <Undo2 size={13} />
              <span>{t('organizer.undo')}</span>
              {undoStack.length > 0 && (
                <span className="text-[10px] opacity-70">({undoStack.length})</span>
              )}
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!currentHistory || redoStack.length === 0}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-accent disabled:opacity-40 disabled:pointer-events-none transition-colors"
              title={t('organizer.redo')}
            >
              <Redo2 size={13} />
              <span>{t('organizer.redo')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-accent text-white hover:opacity-90 transition-opacity"
            >
              <Check size={13} />
              <span>{t('dashboard.doneSort')}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-slate-200/70 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
          <label className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={reviewing}
              checked={allVisibleSelected}
              onChange={handleToggleSelectAll}
              className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-accent focus:ring-accent/30"
            />
            <span>{t('organizer.selectAll')}</span>
          </label>

          <select
            value={selectedCategoryId}
            onChange={(e) => {
              setSelectedCategoryId(e.target.value);
              setSelectedIds(new Set());
            }}
            aria-label={t('organizer.categoryFilter')}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-accent"
          >
            <option value="all">{t('organizer.allCategories')}</option>
            {publicCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.parentId ? `↳ ${cat.name}` : cat.name}
              </option>
            ))}
          </select>

          <select value={filter} aria-label={t('organizer.filter')}
            className="max-w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            onChange={e => { setFilter(e.target.value as OrganizerFilter); setSelectedIds(new Set()); }}>
            {filterKeys.map(key => <option key={key} value={key}>{t(`organizer.filter.${key}`)}</option>)}
          </select>
          <div className="relative flex-1 min-w-[160px]">
            <Search
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSelectedIds(new Set());
              }}
              placeholder={t('organizer.searchPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-accent"
            />
          </div>

          {duplicateExtraCount > 0 && (
            <button
              type="button"
              onClick={() => { setReview(!reviewing); setSelectedIds(new Set()); }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25 transition-colors"
              title={t('organizer.mergeDuplicates', { count: duplicateExtraCount })}
            >
              <Merge size={12} />
              <span>{t('organizer.mergeDuplicates', { count: duplicateExtraCount })}</span>
            </button>
          )}

          {canReorder && !reviewing && <AutoSortMenu onSelect={handleAutoSort} />}
          {(filter === 'inactive' || filter === 'dead' || filter === 'timeout' || grouped) &&
            <p className="w-full text-xs text-slate-500 dark:text-slate-400">{t(filter === 'inactive' ? 'organizer.visitHint' : grouped ? 'organizer.matchHint' : 'organizer.healthHint')}</p>}
        </div>

        {/* Compact list */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-1.5">
          {reviewing ? (
            <DuplicateReview groups={duplicateGroups} categories={categoryNameMap} hidden={hiddenCategories}
              onClose={() => setReview(false)} onMerge={handleMergeDuplicates} />
          ) : visibleLinks.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400 dark:text-slate-500">
              {t('organizer.empty')}
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={() => setActiveDragId(null)}
            >
              <SortableContext items={renderedIds} strategy={verticalListSortingStrategy}>
                {renderedLinks.map((link, idx) => (
                  <SortableOrganizerRow
                    key={link.id}
                    link={link}
                    index={idx}
                    totalCount={visibleLinks.length}
                    categoryName={categoryNameMap.get(link.categoryId) || ''}
                    categories={publicCategories}
                    isSelected={selectedIds.has(link.id)}
                    canReorder={canReorder}
                    onToggleSelect={toggleSelect}
                    onMoveToPosition={handleMoveToPosition}
                    onMoveToEdge={handleMoveToEdge}
                    onTogglePin={handleTogglePin}
                    onMoveCategory={handleMoveSingleCategory}
                  />
                ))}
              </SortableContext>
              {hasMoreToRender && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-3 pb-1 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    {t('organizer.showingPartial', { shown: renderedLinks.length, total: visibleLinks.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRenderLimit((prev) => prev + ORGANIZER_PAGE_SIZE)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:text-accent transition-colors"
                  >
                    {t('organizer.showMore', { count: Math.min(ORGANIZER_PAGE_SIZE, visibleLinks.length - renderedLinks.length) })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenderLimit(visibleLinks.length)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:text-accent transition-colors"
                  >
                    {t('organizer.showAll')}
                  </button>
                </div>
              )}
              <DragOverlay>
                {activeDragLink ? (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-xl border border-accent bg-white dark:bg-slate-800 shadow-xl">
                    <GripVertical size={15} className="text-accent shrink-0" />
                    <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {activeDragLink.title}
                    </span>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          )}
        </div>

        {/* Batch action footer */}
        {!reviewing && selected.size > 0 && (
          <div className="flex flex-wrap max-h-[36vh] overflow-y-auto items-center justify-between gap-2 px-5 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-accent">
                {t('organizer.selectedCount', { count: selected.size })}
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 underline"
              >
                {t('organizer.clearSelection')}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={batchTargetCategory}
                onChange={(e) => setBatchTargetCategory(e.target.value)}
                aria-label={t('organizer.batchTargetCategory')}
                className="px-2 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {publicCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.parentId ? `↳ ${cat.name}` : cat.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!move?.changed || !categoryNameMap.has(batchTargetCategory)}
                onClick={handleBatchMove}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
              >
                <FolderInput size={12} />
                <span>{t('organizer.moveSelected')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleBatchPin(true)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25 transition-colors"
              >
                <Pin size={12} />
                <span>{t('organizer.pin')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleBatchPin(false)}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                <PinOff size={12} />
                <span>{t('organizer.unpin')}</span>
              </button>
              <button
                type="button"
                onClick={handleBatchDelete}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:bg-rose-500/25 transition-colors"
              >
                <Trash2 size={12} />
                <span>{t('common.delete')}</span>
              </button>
            </div>
            {move && move.changed > 0 && <p className="w-full text-xs text-slate-500 dark:text-slate-400">
              {t('organizer.movePreview', { count: move.changed, target: categoryNameMap.get(batchTargetCategory) ?? '', skipped: selected.size - move.changed })}
              {move.protectedCount > 0 && t('organizer.moveProtected', { count: move.protectedCount })}
            </p>}
            <OrganizerTags links={links} ids={selected} apply={applyBatch} />
          </div>
        )}
      </div>
    </div>
  );
};

export default BookmarkOrganizerModal;
