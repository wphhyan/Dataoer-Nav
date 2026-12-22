import React from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDownToLine, ArrowUpToLine, GripVertical } from 'lucide-react';
import { CardStyle, LinkItem } from '../../types';
import { getIconToneClass, getIconToneStyle } from '../../utils/iconTone';
import { useI18n } from '../../i18n';
import LazyIcon from './LazyIcon';

interface SortableCardContentProps {
    link: LinkItem;
    siteCardStyle: CardStyle;
    isOverlay?: boolean;
}

export const SortableCardContent: React.FC<SortableCardContentProps> = ({
    link,
    siteCardStyle,
    isOverlay = false
}) => {
    const isDetailedView = siteCardStyle === 'detailed';
    const isCompactView = siteCardStyle === 'compact';
    const customToneStyle = getIconToneStyle(link.iconTone);
    const iconToneClass = customToneStyle ? '' : getIconToneClass(link.icon, link.url, link.title);

    if (isCompactView) {
        return (
            <div className="flex flex-col items-center justify-center w-full min-w-0">
                <div
                    className={`flex items-center justify-center shrink-0 border border-black/5 dark:border-white/5 w-10 h-10 rounded-xl ${iconToneClass}`}
                    style={customToneStyle}
                >
                    <LazyIcon src={link.icon} fallback={link.title.charAt(0)} sizeClassName="w-5 h-5" />
                </div>
                <h3 className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate w-full text-center mt-2" title={link.title}>
                    {link.title}
                </h3>
            </div>
        );
    }

    return (
        <div className={`flex flex-1 min-w-0 overflow-hidden ${isDetailedView ? 'flex-col' : 'items-center gap-3'}`}>
            <div className={`flex items-center gap-3 ${isDetailedView ? 'mb-2' : 'w-full'} ${isOverlay ? '' : 'pr-12'}`}>
                <div
                    className={`flex items-center justify-center text-sm font-bold uppercase shrink-0 border border-black/5 dark:border-white/5 w-8 h-8 ${isDetailedView ? 'rounded-xl' : 'rounded-lg'} ${iconToneClass}`}
                    style={customToneStyle}
                >
                    <LazyIcon src={link.icon} fallback={link.title.charAt(0)} sizeClassName="w-5 h-5" />
                </div>
                <h3 className={`text-slate-900 dark:text-slate-100 truncate overflow-hidden text-ellipsis ${isDetailedView ? 'text-base font-medium' : 'text-sm font-medium text-slate-800 dark:text-slate-200'}`} title={link.title}>
                    {link.title}
                </h3>
            </div>
            {isDetailedView && link.description && (
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2">
                    {link.description}
                </p>
            )}
        </div>
    );
};

interface SortableLinkCardProps {
    link: LinkItem;
    siteCardStyle: CardStyle;
    isSortingMode: boolean;
    isSortingPinned: boolean;
    isFirst?: boolean;
    isLast?: boolean;
    onMoveToEdge?: (linkId: string, edge: 'top' | 'bottom') => void;
}

const SortableLinkCard: React.FC<SortableLinkCardProps> = ({
    link,
    siteCardStyle,
    isSortingMode,
    isSortingPinned,
    isFirst = false,
    isLast = false,
    onMoveToEdge
}) => {
    const { t } = useI18n();
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: link.id });

    const isDetailedView = siteCardStyle === 'detailed';
    const isCompactView = siteCardStyle === 'compact';

    const style: React.CSSProperties = {
        transform: CSS.Transform.toString(transform),
        transition: isDragging ? 'none' : transition,
        zIndex: isDragging ? 50 : 'auto',
    };

    const stopDragEvent = (event: React.PointerEvent | React.MouseEvent | React.TouchEvent) => {
        event.stopPropagation();
    };

    return (
        <div
            ref={setNodeRef}
            style={style}
            className={`group relative touch-none select-none cursor-grab active:cursor-grabbing min-w-0 max-w-full overflow-hidden rounded-2xl
                ${isDragging
                    ? 'opacity-35 border-2 border-dashed border-accent/60 bg-accent/5'
                    : isSortingMode || isSortingPinned
                        ? 'bg-emerald-500/8 dark:bg-emerald-500/10 border border-emerald-400/50 ring-1 ring-emerald-500/20 hover:border-accent/60 hover:shadow-md'
                        : 'bg-white/90 dark:bg-slate-900/85 border border-slate-200/60 dark:border-white/5'
                }
                ${isDetailedView ? 'flex flex-col p-5 min-h-[120px]' : isCompactView ? 'flex flex-col items-center p-2.5 sm:p-3' : 'flex items-center p-3.5'}
            `}
            {...attributes}
            {...listeners}
        >
            {/* 排序模式右上角：快捷置顶/置底按钮 + 拖拽提示手柄 */}
            {onMoveToEdge && !isDragging && (
                <div
                    className={`absolute flex items-center gap-0.5 z-10 ${isCompactView ? 'top-1 right-1' : 'top-2 right-2'}`}
                    onPointerDown={stopDragEvent}
                    onTouchStart={stopDragEvent}
                    onClick={stopDragEvent}
                >
                    <button
                        type="button"
                        disabled={isFirst}
                        aria-label={`${t('dashboard.moveToTop')} ${link.title}`}
                        title={t('dashboard.moveToTop')}
                        onClick={() => onMoveToEdge(link.id, 'top')}
                        className="p-1 rounded-md text-slate-400 hover:text-accent hover:bg-white/90 dark:hover:bg-slate-800/90 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                    >
                        <ArrowUpToLine size={12} />
                    </button>
                    <button
                        type="button"
                        disabled={isLast}
                        aria-label={`${t('dashboard.moveToBottom')} ${link.title}`}
                        title={t('dashboard.moveToBottom')}
                        onClick={() => onMoveToEdge(link.id, 'bottom')}
                        className="p-1 rounded-md text-slate-400 hover:text-accent hover:bg-white/90 dark:hover:bg-slate-800/90 disabled:opacity-25 disabled:pointer-events-none transition-colors"
                    >
                        <ArrowDownToLine size={12} />
                    </button>
                </div>
            )}

            {!isCompactView && !onMoveToEdge && (
                <span className="shrink-0 mr-2 text-slate-400/80" aria-hidden="true">
                    <GripVertical size={14} />
                </span>
            )}

            <SortableCardContent link={link} siteCardStyle={siteCardStyle} />
        </div>
    );
};

export default React.memo(SortableLinkCard);
