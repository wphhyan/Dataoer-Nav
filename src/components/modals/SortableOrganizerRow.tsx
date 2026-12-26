import React, { useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDownToLine, ArrowUpToLine, GripVertical, Pin, PinOff } from 'lucide-react';
import type { LinkItem, Category } from '../../types';
import { useI18n } from '../../i18n';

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

export default SortableOrganizerRow;
