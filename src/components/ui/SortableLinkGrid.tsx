import React from 'react';
import {
    DndContext,
    DragEndEvent,
    closestCorners,
    PointerSensor,
    KeyboardSensor,
    useSensor,
    useSensors
} from '@dnd-kit/core';
import {
    SortableContext,
    rectSortingStrategy,
    sortableKeyboardCoordinates
} from '@dnd-kit/sortable';
import { CardStyle, LinkItem } from '../../types';
import SortableLinkCard from './SortableLinkCard';

interface SortableLinkGridProps {
    links: LinkItem[];
    gridClassName: string;
    gridStyle?: React.CSSProperties;
    gridGapClassName?: string;
    siteCardStyle: CardStyle;
    isSortingMode: boolean;
    isSortingPinned: boolean;
    onReorder: (activeId: string, overId: string) => void;
}

const SortableLinkGrid: React.FC<SortableLinkGridProps> = ({
    links,
    gridClassName,
    gridStyle,
    gridGapClassName = 'gap-4',
    siteCardStyle,
    isSortingMode,
    isSortingPinned,
    onReorder
}) => {
    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: {
                distance: 8,
            },
        }),
        useSensor(KeyboardSensor, {
            coordinateGetter: sortableKeyboardCoordinates,
        })
    );

    const handleDragEnd = (event: DragEndEvent) => {
        const { active, over } = event;
        if (over && active.id !== over.id) {
            onReorder(String(active.id), String(over.id));
        }
    };

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={closestCorners}
            onDragEnd={handleDragEnd}
        >
            <SortableContext
                items={links.map((link) => link.id)}
                strategy={rectSortingStrategy}
            >
                <div className={`grid ${gridGapClassName} ${gridClassName}`} style={gridStyle}>
                    {links.map((link) => (
                        <SortableLinkCard
                            key={link.id}
                            link={link}
                            siteCardStyle={siteCardStyle}
                            isSortingMode={isSortingMode}
                            isSortingPinned={isSortingPinned}
                        />
                    ))}
                </div>
            </SortableContext>
        </DndContext>
    );
};

export default SortableLinkGrid;
