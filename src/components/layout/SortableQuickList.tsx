import React, { useMemo, useState } from 'react';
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
import { ArrowDown, ArrowDownToLine, ArrowUp, ArrowUpToLine, GripVertical } from 'lucide-react';
import { LinkItem } from '../../types';
import { useI18n } from '../../i18n';
import LazyIcon from '../ui/LazyIcon';

interface SortableQuickRowProps {
  link: LinkItem;
  href: string;
  index: number;
  total: number;
  prevId?: string;
  nextId?: string;
  onReorder: (activeId: string, overId: string) => void;
  onMoveToEdge?: (linkId: string, edge: 'top' | 'bottom') => void;
}

const SortableQuickRow: React.FC<SortableQuickRowProps> = ({
  link,
  href,
  index,
  total,
  prevId,
  nextId,
  onReorder,
  onMoveToEdge
}) => {
  const { t } = useI18n();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: link.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? 'none' : transition,
    zIndex: isDragging ? 30 : 'auto',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`quick-row quick-row-sorting ${isDragging ? 'opacity-35 bg-accent/5' : ''}`}
    >
      <button
        type="button"
        className="touch-none cursor-grab active:cursor-grabbing px-2 py-2 text-slate-400 hover:text-accent shrink-0"
        aria-label={`${t('quickLinks.dragHandle')} ${link.title}`}
        title={t('quickLinks.dragHandle')}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={15} />
      </button>
      <div className="flex items-center gap-2.5 flex-1 min-w-0 py-2.5 pr-2">
        <LazyIcon src={link.icon} fallback={link.title.charAt(0)} />
        <b className="truncate">{link.title}</b>
        <span className="truncate text-xs text-slate-400">{link.description || href}</span>
      </div>
      <div className="quick-sort-actions">
        {onMoveToEdge && total > 2 && (
          <button
            type="button"
            disabled={index === 0}
            aria-label={`${t('quickLinks.moveTop')} ${link.title}`}
            title={t('quickLinks.moveTop')}
            onClick={() => onMoveToEdge(link.id, 'top')}
          >
            <ArrowUpToLine size={13} />
          </button>
        )}
        <button
          type="button"
          disabled={index === 0 || !prevId}
          aria-label={`${t('quickLinks.moveUp')} ${link.title}`}
          title={t('quickLinks.moveUp')}
          onClick={() => prevId && onReorder(link.id, prevId)}
        >
          <ArrowUp size={14} />
        </button>
        <button
          type="button"
          disabled={index === total - 1 || !nextId}
          aria-label={`${t('quickLinks.moveDown')} ${link.title}`}
          title={t('quickLinks.moveDown')}
          onClick={() => nextId && onReorder(link.id, nextId)}
        >
          <ArrowDown size={14} />
        </button>
        {onMoveToEdge && total > 2 && (
          <button
            type="button"
            disabled={index === total - 1}
            aria-label={`${t('quickLinks.moveBottom')} ${link.title}`}
            title={t('quickLinks.moveBottom')}
            onClick={() => onMoveToEdge(link.id, 'bottom')}
          >
            <ArrowDownToLine size={13} />
          </button>
        )}
      </div>
    </div>
  );
};

interface SortableQuickListProps {
  entries: Array<{ link: LinkItem; href: string }>;
  onReorder: (activeId: string, overId: string) => void;
  onMoveToEdge?: (linkId: string, edge: 'top' | 'bottom') => void;
}

const SortableQuickList: React.FC<SortableQuickListProps> = ({
  entries,
  onReorder,
  onMoveToEdge
}) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const itemIds = useMemo(() => entries.map((entry) => entry.link.id), [entries]);
  const activeEntry = useMemo(
    () => (activeId ? entries.find((entry) => entry.link.id === activeId) ?? null : null),
    [activeId, entries]
  );

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    const { active, over } = event;
    if (over && active.id !== over.id) {
      onReorder(String(active.id), String(over.id));
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <SortableContext items={itemIds} strategy={verticalListSortingStrategy}>
        {entries.map((entry, index) => (
          <SortableQuickRow
            key={entry.link.id}
            link={entry.link}
            href={entry.href}
            index={index}
            total={entries.length}
            prevId={entries[index - 1]?.link.id}
            nextId={entries[index + 1]?.link.id}
            onReorder={onReorder}
            onMoveToEdge={onMoveToEdge}
          />
        ))}
      </SortableContext>
      <DragOverlay dropAnimation={null}>
        {activeEntry ? (
          <div className="quick-row quick-row-overlay flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-white dark:bg-slate-800 border border-accent shadow-xl pointer-events-none">
            <GripVertical size={15} className="text-accent shrink-0" />
            <LazyIcon src={activeEntry.link.icon} fallback={activeEntry.link.title.charAt(0)} />
            <b className="truncate text-sm">{activeEntry.link.title}</b>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
};

export default SortableQuickList;
