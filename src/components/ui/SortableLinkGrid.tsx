import React, { useMemo, useState } from 'react';
import {
    DndContext,
    DragEndEvent,
    DragOverlay,
    DragStartEvent,
    closestCorners,
    KeyboardSensor,
    PointerSensor,
    TouchSensor,
    useSensor,
    useSensors
} from '@dnd-kit/core';
import {
    SortableContext,
    rectSortingStrategy,
    sortableKeyboardCoordinates
} from '@dnd-kit/sortable';
import { CardStyle, LinkItem } from '../../types';
import SortableLinkCard, { SortableCardContent } from './SortableLinkCard';

interface SortableLinkGridProps {
    links: LinkItem[];
    gridClassName: string;
    gridStyle?: React.CSSProperties;
    gridGapClassName?: string;
    siteCardStyle: CardStyle;
    isSortingMode: boolean;
    isSortingPinned: boolean;
    onReorder: (activeId: string, overId: string) => void;
    onMoveToEdge?: (linkId: string, edge: 'top' | 'bottom') => void;
}

const SortableLinkGrid: React.FC<SortableLinkGridProps> = ({
    links,
    gridClassName,
    gridStyle,
    gridGapClassName = 'gap-4',
    siteCardStyle,
    isSortingMode,
    isSortingPinned,
    onReorder,
    onMoveToEdge
}) => {
    const [activeId, setActiveId] = useState<string | null>(null);
    const activeLink = useMemo(
        () => (activeId ? links.find((link) => link.id === activeId) ?? null : null),
        [activeId, links]
    );
    const itemIds = useMemo(() => links.map((link) => link.id), [links]);

    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 6,
            },
        }),
        useSensor(TouchSensor, {
            activationConstraint: {
                delay: 180,
                tolerance: 6,
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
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

    const handleDragCancel = () => {
        setActiveId(null);
    };

    const isDetailedView = siteCardStyle === 'detailed';
    const isCompactView = siteCardStyle === 'compact';

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={handleDragCancel}
        >
            <SortableContext
                items={itemIds}
                strategy={rectSortingStrategy}
            >
                <div className={`grid ${gridGapClassName} ${gridClassName}`} style={gridStyle}>
                    {links.map((link, index) => (
                        <SortableLinkCard
                            key={link.id}
                            link={link}
                            siteCardStyle={siteCardStyle}
                            isSortingMode={isSortingMode}
                            isSortingPinned={isSortingPinned}
                            isFirst={index === 0}
                            isLast={index === links.length - 1}
                            onMoveToEdge={onMoveToEdge}
                        />
                    ))}
                </div>
            </SortableContext>
            <DragOverlay dropAnimation={null}>
                {activeLink ? (
                    <div
                        className={`rounded-2xl bg-white dark:bg-slate-900 border-2 border-accent shadow-2xl ring-2 ring-accent/20 cursor-grabbing pointer-events-none opacity-95
                            ${isDetailedView ? 'flex flex-col p-5 min-h-[120px]' : isCompactView ? 'flex flex-col items-center p-2.5 sm:p-3' : 'flex items-center p-3.5'}
                        `}
                    >
                        <SortableCardContent link={activeLink} siteCardStyle={siteCardStyle} isOverlay />
                    </div>
                ) : null}
            </DragOverlay>
        </DndContext>
    );
};

export default SortableLinkGrid;
