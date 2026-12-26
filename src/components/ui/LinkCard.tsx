import React from 'react';
import { CardStyle, LinkItem } from '../../types';
import { EyeOff, Settings, StickyNote } from 'lucide-react';
import { getIconToneClass, getIconToneStyle } from '../../utils/iconTone';
import { resolveLinkActiveUrl } from '../../utils/linkRoutes';
import { getSafeHref } from '../../utils/urlSafety';
import LazyIcon from './LazyIcon';
import { HEALTH_STATE_META, HealthResult, getHealthStateLabel, isProblemHealthState } from '../../utils/healthCheck';
import { normalizeTags } from '../../utils/tags';
import { getSearchHighlightRanges, splitSearchText } from '../../utils/search';
import { PRIVATE_CATEGORY_ID } from '../../utils/constants';
import { translate, useI18n, type Language } from '../../i18n';

interface LinkCardProps {
    link: LinkItem;
    siteCardStyle: CardStyle;
    activeRouteName?: string | null;
    searchTerms?: string[];
    searchPinyin?: boolean;
    searchLanguage?: Language;
    isBatchEditMode: boolean;
    isSelected: boolean;
    showTags?: boolean;
    readOnly?: boolean;
    health?: HealthResult | null;
    onSelect: (id: string, event?: React.MouseEvent) => void;
    onContextMenu: (e: React.MouseEvent, link: LinkItem) => void;
    onEdit: (link: LinkItem) => void;
}

const LinkCard: React.FC<LinkCardProps> = ({
    link,
    siteCardStyle,
    activeRouteName = null,
    searchTerms = [],
    searchPinyin = false,
    searchLanguage,
    isBatchEditMode,
    isSelected,
    showTags = true,
    readOnly = false,
    health,
    onSelect,
    onContextMenu,
    onEdit
}) => {
    const { language, t } = useI18n();
    const isDetailedView = siteCardStyle === 'detailed';
    const isCompactView = siteCardStyle === 'compact';
    const activeRoute = resolveLinkActiveUrl(link, activeRouteName);
    const safeHref = getSafeHref(activeRoute.url);
    const showRouteBadge = Boolean(!activeRoute.isFallback && activeRoute.routeName);
    const healthInfo: HealthResult | null = health ?? null;
    const tags = showTags && Array.isArray(link.tags) ? normalizeTags(link.tags) : [];
    const healthMeta = healthInfo ? HEALTH_STATE_META[healthInfo.state] : null;
    const healthLabel = healthInfo ? getHealthStateLabel(healthInfo.state, language) : '';
    const showHealthBadge = Boolean(healthInfo && healthMeta && isProblemHealthState(healthInfo.state));
    const healthToneClass = healthInfo?.state === 'dead'
        ? 'bg-rose-500'
        : healthInfo?.state === 'timeout' || healthInfo?.state === 'redirected'
            ? 'bg-amber-500'
            : 'bg-slate-400';
    const healthTitle = healthMeta
        ? `${healthLabel}${healthInfo?.httpStatus ? ` · HTTP ${healthInfo.httpStatus}` : ''}${healthInfo?.checkedAt ? ` · ${t('health.checkedAtSuffix', { time: new Date(healthInfo.checkedAt).toLocaleString(language === 'en' ? 'en-US' : 'zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}` : ''}`
        : '';

    const cardClasses = `
        nav-card group relative min-w-0 transition-[box-shadow,border-color] duration-200 rounded-2xl
        border bg-white dark:bg-slate-900/85
        ${isBatchEditMode
            ? 'cursor-pointer select-none border-slate-200 dark:border-white/10'
            : 'hover:shadow-xl hover:shadow-accent/10 shadow-sm shadow-slate-200/50 dark:shadow-none cursor-pointer'
        }
        ${isSelected
            ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50 dark:bg-rose-900/10'
            : 'border-slate-200/60 dark:border-white/5 hover:border-accent/40 dark:hover:border-accent/40'
        }
        ${isDetailedView ? 'p-3.5 min-h-[86px] flex flex-col justify-center' : isCompactView ? 'p-2.5 sm:p-3' : 'p-3.5'}
    `;

    const customToneStyle = getIconToneStyle(link.iconTone);
    const colorClass = customToneStyle ? '' : getIconToneClass(link.icon, link.url, link.title);

    const iconContainerClasses = `
        relative flex items-center justify-center shrink-0 rounded-xl shadow-sm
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
        leading-normal line-clamp-2 mt-0.5
        ${isDetailedView
            ? 'text-sm text-slate-500 dark:text-slate-400'
            : 'text-xs text-slate-500 dark:text-slate-400'
        }
    `;

    const highlight = (value: string, terms = searchTerms, limit?: number) => {
        if (!terms.length) return value;
        return splitSearchText(value, terms, searchPinyin, limit).map((part, index) => part.matched
            ? <mark key={index} className="rounded-sm bg-amber-200/80 text-inherit dark:bg-amber-400/30">{part.text}</mark>
            : part.text);
    };

    const matchingDetails = React.useMemo(() => {
        if (!searchTerms.length) return [];
        const visible = [link.title, ...(isDetailedView && link.description ? [link.description] : []),
            ...(!isCompactView ? tags.slice(0, 3) : []), ...(showRouteBadge && activeRoute.routeName ? [activeRoute.routeName] : [])];
        const remaining = new Set(searchTerms.filter(term => !visible.some(value => getSearchHighlightRanges(value, [term], searchPinyin).length)));
        const candidates: Array<{ field: 'description' | 'tag' | 'note' | 'url' | 'route'; text: string }> = [];
        if (!isDetailedView && link.description) candidates.push({ field: 'description', text: link.description });
        tags.slice(isCompactView ? 0 : 3).forEach(tag => candidates.push({ field: 'tag', text: tag }));
        if (link.note) candidates.push({ field: 'note', text: link.note });
        candidates.push({ field: 'url', text: link.url });
        if (Array.isArray(link.routes)) link.routes.forEach(route => {
            candidates.push({ field: 'route', text: route.name });
            candidates.push({ field: 'route', text: route.url });
        });
        const details: Array<{ field: typeof candidates[number]['field']; text: string; terms: string[] }> = [];
        for (const candidate of candidates) {
            if (!remaining.size) break;
            const matched = [...remaining].filter(term => getSearchHighlightRanges(candidate.text, [term], searchPinyin).length);
            if (matched.length) {
                details.push({ ...candidate, terms: matched });
                matched.forEach(term => remaining.delete(term));
            }
        }
        return details;
    }, [link, isDetailedView, isCompactView, showTags, showRouteBadge, activeRoute.routeName, searchTerms, searchPinyin]);

    const contentLayout = isDetailedView || isCompactView || matchingDetails.length > 0 ? 'flex-col' : 'items-center';

    const renderMatchingDetails = () => matchingDetails.length > 0 && (
        <div className="mt-2 w-full min-w-0 space-y-0.5 text-left text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            {matchingDetails.map((detail, index) => (
                <div key={index} className="truncate" title={detail.text}>
                    <span className="font-medium">{translate(`search.field.${detail.field}`, searchLanguage)} · </span>
                    {highlight(detail.text, detail.terms, isCompactView ? 28 : 96)}
                </div>
            ))}
        </div>
    );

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
                        {showHealthBadge && (
                            <span
                                title={healthTitle}
                                aria-label={healthTitle}
                                className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 ${healthToneClass}`}
                            />
                        )}
                    </div>
                    <h3 className={titleClasses} title={link.title}>
                        {highlight(link.title, searchTerms, 42)}
                    </h3>
                    {renderMatchingDetails()}
                </div>
            );
        }

        return (
            <>
                {/* Icon + Title Row */}
                <div className={`flex items-center gap-3 min-w-0 ${!readOnly && !isBatchEditMode ? 'pointer-coarse:pr-11' : ''}`}>
                    <div className={`${iconContainerClasses} ${!isCompactView && link.icon && !link.iconTone ? "nav-icon" : ""}`} style={customToneStyle}>
                        <LazyIcon
                            src={link.icon}
                            fallback={link.title.charAt(0)}
                            sizeClassName="w-6 h-6"
                        />
                        {showHealthBadge && (
                            <span
                                title={healthTitle}
                                aria-label={healthTitle}
                                className={`absolute -top-1 -right-1 w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 ${healthToneClass}`}
                            />
                        )}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <h3 className={titleClasses} title={link.title}>
                                {highlight(link.title, searchTerms, 72)}
                            </h3>
                            {showRouteBadge && (
                                <span
                                    title={t('linkCard.activeRouteTooltip', { name: activeRoute.routeName || '' })}
                                    className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-accent/15 text-accent"
                                >
                                    {highlight(activeRoute.routeName || '')}
                                </span>
                            )}
                            {link.note && (
                                <span title={link.note} className="shrink-0 text-slate-400/80 dark:text-slate-500">
                                    <StickyNote size={13} />
                                </span>
                            )}
                        </div>
                        {isDetailedView && link.description && (
                            <p className={descriptionClasses}>
                                {highlight(link.description, searchTerms, 140)}
                            </p>
                        )}
                    </div>
                </div>

                {(showHealthBadge || tags.length > 0) && (
                    <div className="mt-2 flex flex-wrap items-center gap-1 min-w-0">
                        {showHealthBadge && healthMeta && (
                            <span
                                title={healthTitle}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                                    healthInfo?.state === 'dead'
                                        ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'
                                        : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                                }`}
                            >
                                <span className={`w-1.5 h-1.5 rounded-full ${healthToneClass}`} />
                                {healthLabel}
                            </span>
                        )}
                        {tags.slice(0, 3).map(tag => (
                            <span
                                key={tag}
                                className="inline-flex items-center max-w-[96px] truncate px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400"
                            >
                                #{highlight(tag)}
                            </span>
                        ))}
                        {tags.length > 3 && (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500">+{tags.length - 3}</span>
                        )}
                    </div>
                )}
                {renderMatchingDetails()}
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
            data-card-style={siteCardStyle}
            className={cardClasses}
            onClick={(e) => {
                if (!isBatchEditMode) return;
                if (e.shiftKey) e.preventDefault();
                onSelect(link.id, e);
            }}
            onContextMenu={(e) => onContextMenu(e, link)}
        >
            {isBatchEditMode ? (
                <div className={`flex ${contentLayout} min-w-0`}>
                    {renderContent()}
                </div>
            ) : safeHref ? (
                <a
                    href={safeHref}
                    data-visit-id={!link.hidden && link.categoryId !== PRIVATE_CATEGORY_ID ? link.id : undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex ${contentLayout} min-w-0 before:absolute before:inset-0 before:rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900`}
                    title={anchorTitle}
                >
                    {renderContent()}
                </a>
            ) : (
                <div
                    className={`flex ${contentLayout} min-w-0 opacity-60 cursor-not-allowed`}
                    title={t('linkCard.unsupportedProtocol')}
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
                    title={t('linkCard.activeRouteShort', { name: activeRoute.routeName || '' })}
                    className="absolute top-1.5 left-1.5 max-w-[60%] truncate px-1.5 py-0.5 rounded-md text-[9px] leading-none font-semibold bg-accent/15 text-accent pointer-events-none"
                >
                    {highlight(activeRoute.routeName || '')}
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
                    absolute z-10 touch-visible opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150
                    ${isDetailedView
                        ? 'top-3 right-3'
                        : isCompactView
                            ? 'top-1.5 right-1.5'
                            : 'top-1/2 -translate-y-1/2 right-2'}
                `}>
                    <button
                        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onEdit(link); }}
                        className={`touch-target ${isCompactView ? 'p-1' : 'p-1.5'} flex items-center justify-center text-slate-400 hover:text-accent bg-white/95 dark:bg-slate-800/95 rounded-lg shadow-sm border border-slate-200/50 dark:border-white/10 transition-colors focus:outline-none focus-visible:ring-2 focus:ring-accent/60`}
                        title={t('common.edit')}
                        aria-label={t('linkCard.editAria', { title: link.title })}
                    >
                        <Settings size={isCompactView ? 12 : 14} />
                    </button>
                </div>
            )}

            {/* Hidden marker */}
            {!isBatchEditMode && link.hidden && (
                isCompactView ? (
                    <div
                        title={t('linkCard.hiddenTitle')}
                        className="absolute bottom-1.5 right-1.5 p-1 rounded-md bg-slate-900/5 dark:bg-white/10 text-slate-500 dark:text-slate-300 border border-slate-200/60 dark:border-white/10 pointer-events-none"
                    >
                        <EyeOff size={10} />
                    </div>
                ) : (
                    <div className="absolute bottom-2 right-2 px-2 py-1 rounded-lg text-[10px] font-semibold bg-slate-900/5 dark:bg-white/10 text-slate-600 dark:text-slate-200 border border-slate-200/60 dark:border-white/10 flex items-center gap-1">
                        <EyeOff size={12} />
                        {t('linkCard.hiddenShort')}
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
