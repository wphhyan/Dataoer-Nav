import React from 'react';
import { CardStyle, LinkItem } from '../../types';
import { EyeOff, Settings, StickyNote } from 'lucide-react';
import { getIconToneClass, getIconToneStyle } from '../../utils/iconTone';
import { resolveLinkActiveUrl } from '../../utils/linkRoutes';
import { getSafeHref } from '../../utils/urlSafety';
import LazyIcon from './LazyIcon';

interface LinkCardProps {
    link: LinkItem;
    siteCardStyle: CardStyle;
    activeRouteName?: string | null;
    isBatchEditMode: boolean;
    isSelected: boolean;
    readOnly?: boolean;
    onSelect: (id: string, event?: React.MouseEvent) => void;
    onContextMenu: (e: React.MouseEvent, link: LinkItem) => void;
    onEdit: (link: LinkItem) => void;
}

const LinkCard: React.FC<LinkCardProps> = ({
    link,
    siteCardStyle,
    activeRouteName = null,
    isBatchEditMode,
    isSelected,
    readOnly = false,
    onSelect,
    onContextMenu,
    onEdit
}) => {
    const isDetailedView = siteCardStyle === 'detailed';
    const isCompactView = siteCardStyle === 'compact';
    const activeRoute = resolveLinkActiveUrl(link, activeRouteName);
    const safeHref = getSafeHref(activeRoute.url);
    const showRouteBadge = Boolean(!activeRoute.isFallback && activeRoute.routeName);

    const cardClasses = `
        group relative min-w-0 transition-[box-shadow,border-color] duration-200 rounded-2xl
        border bg-white dark:bg-slate-900/85
        ${isBatchEditMode
            ? 'cursor-pointer select-none border-slate-200 dark:border-white/10'
            : 'hover:shadow-xl hover:shadow-accent/10 shadow-sm shadow-slate-200/50 dark:shadow-none cursor-pointer'
        }
        ${isSelected
            ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50 dark:bg-rose-900/10'
            : 'border-slate-200/60 dark:border-white/5 hover:border-accent/40 dark:hover:border-accent/40'
        }
        ${isDetailedView ? 'p-5' : isCompactView ? 'p-2.5 sm:p-3' : 'p-3.5'}
    `;

    const customToneStyle = getIconToneStyle(link.iconTone);
    const colorClass = customToneStyle ? '' : getIconToneClass(link.icon, link.url, link.title);

    const iconContainerClasses = `
        flex items-center justify-center shrink-0 rounded-xl overflow-hidden shadow-sm
        ${colorClass}
        ${isDetailedView
            ? 'w-12 h-12 border border-black/5 dark:border-white/5'
            : isCompactView
                ? 'w-10 h-10 border border-black/5 dark:border-white/5'
                : 'w-9 h-9 border border-black/5 dark:border-white/5'
        }
    `;

    const titleClasses = `
        font-medium truncate transition-colors
        ${isDetailedView
            ? 'text-base text-slate-800 dark:text-slate-100 group-hover:text-accent'
            : isCompactView
                ? 'text-xs text-slate-700 dark:text-slate-200 group-hover:text-accent w-full text-center mt-2'
                : 'text-sm text-slate-700 dark:text-slate-200 group-hover:text-accent'
        }
    `;

    const descriptionClasses = `
        leading-relaxed line-clamp-2 mt-1.5
        ${isDetailedView
            ? 'text-sm text-slate-500 dark:text-slate-400'
            : 'text-xs text-slate-500 dark:text-slate-400'
        }
    `;

    const renderContent = () => {
        if (isCompactView) {
            return (
                <div className="flex flex-col items-center justify-center w-full min-w-0">
                    <div className={iconContainerClasses} style={customToneStyle}>
                        <LazyIcon
                            src={link.icon}
                            fallback={link.title.charAt(0)}
                            sizeClassName="w-5 h-5"
                        />
                    </div>
                    <h3 className={titleClasses} title={link.title}>
                        {link.title}
                    </h3>
                </div>
            );
        }

        return (
            <>
                {/* Icon + Title Row */}
                <div className="flex items-center gap-3 min-w-0">
                    <div className={iconContainerClasses} style={customToneStyle}>
                        <LazyIcon
                            src={link.icon}
                            fallback={link.title.charAt(0)}
                            sizeClassName={isDetailedView ? 'w-6 h-6' : 'w-5 h-5'}
                        />
                    </div>
                    <h3 className={titleClasses} title={link.title}>
                        {link.title}
                    </h3>
                    {showRouteBadge && (
                        <span
                            title={`当前已切换至「${activeRoute.routeName}」线路`}
                            className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-accent/15 text-accent"
                        >
                            {activeRoute.routeName}
                        </span>
                    )}
                    {link.note && (
                        <span title={link.note} className="shrink-0 text-slate-400/80 dark:text-slate-500">
                            <StickyNote size={13} />
                        </span>
                    )}
                </div>

                {/* Description */}
                {isDetailedView && link.description && (
                    <p className={descriptionClasses}>
                        {link.description}
                    </p>
                )}
            </>
        );
    };

    const tooltipText = isCompactView
        ? [showRouteBadge ? `[${activeRoute.routeName}]` : '', link.description || link.note || ''].filter(Boolean).join(' ')
        : (!isDetailedView && link.description ? link.description : '');

    const anchorTitle = isDetailedView
        ? activeRoute.url
        : (link.description || link.note || activeRoute.url);

    return (
        <div
            className={cardClasses}
            onClick={(e) => {
                if (!isBatchEditMode) return;
                if (e.shiftKey) e.preventDefault();
                onSelect(link.id, e);
            }}
            onContextMenu={(e) => onContextMenu(e, link)}
        >
            {isBatchEditMode ? (
                <div className={`flex ${isDetailedView || isCompactView ? 'flex-col' : 'items-center'} min-w-0`}>
                    {renderContent()}
                </div>
            ) : safeHref ? (
                <a
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex ${isDetailedView || isCompactView ? 'flex-col' : 'items-center'} min-w-0`}
                    title={anchorTitle}
                >
                    {renderContent()}
                </a>
            ) : (
                <div
                    className={`flex ${isDetailedView || isCompactView ? 'flex-col' : 'items-center'} min-w-0 opacity-60 cursor-not-allowed`}
                    title="不支持的链接协议（仅支持 http/https）"
                >
                    {renderContent()}
                </div>
            )}

            {/* Compact / Simple view tooltip */}
            {tooltipText && !isBatchEditMode && (
                <div className="absolute left-1/2 -translate-x-1/2 -top-10 w-max max-w-[220px] truncate bg-slate-900 text-white text-xs px-3 py-1.5 rounded-lg opacity-0 invisible group-hover:visible group-hover:opacity-100 transition-opacity duration-150 z-20 pointer-events-none shadow-lg">
                    {tooltipText}
                    <div className="absolute left-1/2 -translate-x-1/2 top-full w-0 h-0 border-l-4 border-r-4 border-t-4 border-transparent border-t-slate-900"></div>
                </div>
            )}

            {/* Compact top-left alternate route indicator */}
            {isCompactView && showRouteBadge && !isBatchEditMode && (
                <div
                    title={`当前线路：${activeRoute.routeName}`}
                    className="absolute top-1.5 left-1.5 max-w-[60%] truncate px-1.5 py-0.5 rounded-md text-[9px] leading-none font-semibold bg-accent/15 text-accent pointer-events-none"
                >
                    {activeRoute.routeName}
                </div>
            )}

            {/* Compact note corner dot (when no route badge occupies top-left, or bottom-left) */}
            {isCompactView && link.note && !isBatchEditMode && (
                <span
                    title={link.note}
                    className="absolute bottom-2 left-2 w-1.5 h-1.5 rounded-full bg-amber-400/80 dark:bg-amber-300/70 pointer-events-none"
                />
            )}

            {/* Hover Actions */}
            {!isBatchEditMode && !readOnly && (
                <div className={`
                    absolute opacity-0 group-hover:opacity-100 transition-opacity duration-150
                    ${isDetailedView
                        ? 'top-3 right-3'
                        : isCompactView
                            ? 'top-1.5 right-1.5'
                            : 'top-1/2 -translate-y-1/2 right-2'}
                `}>
                    <button
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEdit(link); }}
                        className={`${isCompactView ? 'p-1' : 'p-1.5'} text-slate-400 hover:text-accent bg-white/95 dark:bg-slate-800/95 rounded-lg shadow-sm border border-slate-200/50 dark:border-white/10 transition-colors focus:outline-none focus:ring-2 focus:ring-accent/50`}
                        title="编辑"
                    >
                        <Settings size={isCompactView ? 12 : 14} />
                    </button>
                </div>
            )}

            {/* Hidden marker */}
            {!isBatchEditMode && link.hidden && (
                isCompactView ? (
                    <div
                        title="隐藏链接"
                        className="absolute bottom-1.5 right-1.5 p-1 rounded-md bg-slate-900/5 dark:bg-white/10 text-slate-500 dark:text-slate-300 border border-slate-200/60 dark:border-white/10 pointer-events-none"
                    >
                        <EyeOff size={10} />
                    </div>
                ) : (
                    <div className="absolute bottom-2 right-2 px-2 py-1 rounded-lg text-[10px] font-semibold bg-slate-900/5 dark:bg-white/10 text-slate-600 dark:text-slate-200 border border-slate-200/60 dark:border-white/10 flex items-center gap-1">
                        <EyeOff size={12} />
                        隐藏
                    </div>
                )
            )}

            {/* Selection indicator for batch mode */}
            {isBatchEditMode && (
                <div className={`absolute ${isCompactView ? 'top-1.5 right-1.5 w-4 h-4' : 'top-2 right-2 w-5 h-5'} rounded-md border-2 flex items-center justify-center transition-colors duration-150 ${isSelected
                    ? 'bg-rose-500 border-rose-500 text-white'
                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                    }`}>
                    {isSelected && (
                        <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                    )}
                </div>
            )}
        </div>
    );
};

export default React.memo(LinkCard);
