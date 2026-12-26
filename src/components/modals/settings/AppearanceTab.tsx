import React from 'react';
import { RotateCcw, LayoutGrid, List, Grid3X3, Layers, FolderOpen, Eye } from 'lucide-react';
import { CardStyle, NavigationLayout, SiteSettings } from '../../../types';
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
} from '../../../utils/pageWidth';
import { isSafeBookmarkIconUrl } from '../../../utils/urlSafety';
import { useI18n } from '../../../i18n';

import AppearancePresets from './AppearancePresets';

interface AppearanceTabProps {
    original: SiteSettings;
    apply: (patch: Partial<SiteSettings>) => void;
    settings: SiteSettings;
    onChange: (key: keyof SiteSettings, value: any) => void;
    onLivePeekChange?: (peeking: boolean) => void;
}

const DEFAULT_ACCENT_COLOR = '99 102 241';

const parseRgbString = (value: string) => {
    const parts = value.trim().split(/\s+/).map(part => Number(part));
    if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) {
        return null;
    }
    return parts.slice(0, 3).map((part) => Math.min(255, Math.max(0, Math.round(part))));
};

const rgbStringToHex = (value: string) => {
    const parts = parseRgbString(value) || parseRgbString(DEFAULT_ACCENT_COLOR) || [99, 102, 241];
    return `#${parts.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
};

const hexToRgbString = (hex: string) => {
    const normalized = hex.replace('#', '').trim();
    const full = normalized.length === 3
        ? normalized.split('').map((ch) => `${ch}${ch}`).join('')
        : normalized;
    if (full.length !== 6) return null;
    const r = Number.parseInt(full.slice(0, 2), 16);
    const g = Number.parseInt(full.slice(2, 4), 16);
    const b = Number.parseInt(full.slice(4, 6), 16);
    if ([r, g, b].some((part) => Number.isNaN(part))) return null;
    return `${r} ${g} ${b}`;
};

const AppearanceTab: React.FC<AppearanceTabProps> = ({ settings, original, apply, onChange, onLivePeekChange }) => {
    const { t, language } = useI18n();
    const isBackgroundEnabled = !!settings.backgroundImageEnabled;
    const accentHex = rgbStringToHex(settings.accentColor || DEFAULT_ACCENT_COLOR);
    const backgroundBlur = settings.backgroundBlur ?? 0;
    const backgroundMaskLight = settings.backgroundMaskLight ?? 15;
    const backgroundMaskDark = settings.backgroundMaskDark ?? 55;
    const showGreeting = settings.showGreeting ?? true;
    const showClock = settings.showClock ?? true;
    const showClockSeconds = settings.showClockSeconds ?? true;
    const showHitokoto = settings.showHitokoto ?? true;
    const showTags = settings.showTags === true;
    const navigationLayout = settings.navigationLayout ?? 'stream';
    const savedWidth = normalizeContentMaxWidth(settings.contentMaxWidth);
    const [contentMaxWidth, setContentMaxWidth] = React.useState(savedWidth);
    React.useEffect(() => setContentMaxWidth(savedWidth), [savedWidth]);
    const commitContentWidth = (next: number) => {
        setContentMaxWidth(next);
        if (next !== savedWidth) {
            applyContentMaxWidthCssVar(next);
            onChange('contentMaxWidth', next);
        }
    };
    const [availableWidth, setAvailableWidth] = React.useState<number | null>(() => measureAvailableContentWidth());

    React.useEffect(() => {
        const syncAvailable = () => setAvailableWidth(measureAvailableContentWidth());
        syncAvailable();
        window.addEventListener('resize', syncAvailable);
        return () => window.removeEventListener('resize', syncAvailable);
    }, []);

    const effectiveWidth = getEffectiveRenderedWidth(contentMaxWidth, availableWidth);
    const estimatedCols = settings.mobileColumns && typeof window !== 'undefined' && window.innerWidth < 768
        ? settings.mobileColumns : effectiveWidth !== null ? estimateGridColumns(effectiveWidth, settings.cardStyle, contentMaxWidth) : null;
    const rawBg = settings.backgroundImage?.trim() || '';
    const safePreviewBg = rawBg && isSafeBookmarkIconUrl(rawBg) ? rawBg.replace(/["\\\r\n]/g, '') : '';

    const handleResetBackgroundTuning = () => {
        onChange('backgroundBlur', 0);
        onChange('backgroundMaskLight', 15);
        onChange('backgroundMaskDark', 55);
    };

    const layoutModeOptions: Array<{
        value: NavigationLayout;
        title: string;
        desc: string;
        icon: React.ComponentType<{ size?: number; className?: string }>;
    }> = [
        { value: 'stream', title: t('settings.appearance.layoutStreamTitle'), desc: t('settings.appearance.layoutStreamDesc'), icon: Layers },
        { value: 'single', title: t('settings.appearance.layoutSingleTitle'), desc: t('settings.appearance.layoutSingleDesc'), icon: FolderOpen }
    ];

    const cardViewOptions: Array<{
        value: CardStyle;
        title: string;
        desc: string;
        icon: React.ComponentType<{ size?: number; className?: string }>;
    }> = [
        { value: 'detailed', title: t('settings.appearance.cardDetailedTitle'), desc: t('settings.appearance.cardDetailedDesc'), icon: LayoutGrid },
        { value: 'simple', title: t('settings.appearance.cardSimpleTitle'), desc: t('settings.appearance.cardSimpleDesc'), icon: List },
        { value: 'compact', title: t('settings.appearance.cardCompactTitle'), desc: t('settings.appearance.cardCompactDesc'), icon: Grid3X3 }
    ];

    const widgetToggles: Array<{
        key: 'showGreeting' | 'showClock' | 'showClockSeconds' | 'showHitokoto';
        title: string;
        desc: string;
        checked: boolean;
        disabled?: boolean;
    }> = [
        { key: 'showGreeting', title: t('settings.appearance.widgetGreeting'), desc: t('settings.appearance.widgetGreetingDesc'), checked: showGreeting },
        { key: 'showClock', title: t('settings.appearance.widgetClock'), desc: t('settings.appearance.widgetClockDesc'), checked: showClock },
        { key: 'showClockSeconds', title: t('settings.appearance.widgetClockSeconds'), desc: t('settings.appearance.widgetClockSecondsDesc'), checked: showClockSeconds, disabled: !showClock },
        { key: 'showHitokoto', title: t('settings.appearance.widgetHitokoto'), desc: t('settings.appearance.widgetHitokotoDesc'), checked: showHitokoto }
    ];

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <AppearancePresets settings={settings} original={original} apply={apply} peek={onLivePeekChange} />
            <div className="h-px bg-slate-100 dark:bg-slate-800" />
            {/* Navigation Layout Mode Option */}
            <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">{t('settings.appearance.layoutMode')}</label>
                <div className="grid grid-cols-2 gap-3">
                    {layoutModeOptions.map((option) => {
                        const isActive = navigationLayout === option.value;
                        const IconComp = option.icon;
                        return (
                            <button
                                key={option.value}
                                aria-pressed={isActive}
                                type="button"
                                onClick={() => onChange('navigationLayout', option.value)}
                                className={`p-3 rounded-xl border text-left transition-all ${
                                    isActive
                                        ? 'bg-accent/10 border-accent ring-2 ring-accent/20 text-accent'
                                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                            >
                                <div className="flex items-center gap-2 mb-1.5">
                                    <IconComp size={16} className={isActive ? 'text-accent' : 'text-slate-500 dark:text-slate-400'} />
                                    <span className="text-xs font-bold">{option.title}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                    {option.desc}
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            {/* Card View Style Option */}
            <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">{t('settings.appearance.cardView')}</label>
                <div className="grid grid-cols-3 gap-3">
                    {cardViewOptions.map((option) => {
                        const isActive = settings.cardStyle === option.value;
                        const IconComp = option.icon;
                        return (
                            <button
                                key={option.value}
                                aria-pressed={isActive}
                                type="button"
                                onClick={() => onChange('cardStyle', option.value)}
                                className={`p-3 rounded-xl border text-left transition-all ${
                                    isActive
                                        ? 'bg-accent/10 border-accent ring-2 ring-accent/20 text-accent'
                                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                            >
                                <div className="flex items-center gap-2 mb-1.5">
                                    <IconComp size={16} className={isActive ? 'text-accent' : 'text-slate-500 dark:text-slate-400'} />
                                    <span className="text-xs font-bold">{option.title}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                    {option.desc}
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            <label className="flex items-center justify-between gap-3 text-sm">
                {t('mobile.columns')}
                <select value={settings.mobileColumns ?? 0} onChange={event => onChange('mobileColumns', Number(event.target.value))}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2">
                    <option value="0">{t('mobile.auto')}</option>
                    {[1, 2, 3].map(count => <option key={count} value={count}>{t('mobile.count', { count })}</option>)}
                </select>
            </label>
            {/* Link Tags Visibility */}
            <div>
                <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <div>
                        <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">{t('settings.appearance.showTags')}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('settings.appearance.showTagsDesc')}</div>
                    </div>
                    <button
                        type="button"
                        onClick={() => onChange('showTags', !showTags)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${showTags
                            ? 'bg-accent'
                            : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                        aria-pressed={showTags}
                        aria-label={t('settings.appearance.showTags')}
                    >
                        <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${showTags
                                ? 'translate-x-5'
                                : 'translate-x-1'
                                }`}
                        />
                    </button>
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            {/* Page Width Live Tuning */}
            <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-200">{t('settings.width.label')}</label>
                    <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-accent/10 text-accent font-mono text-xs font-semibold">
                            {formatContentWidthLabel(contentMaxWidth, language)}
                        </span>
                        {onLivePeekChange && (
                            <button
                                type="button"
                                onPointerDown={() => onLivePeekChange(true)}
                                onTouchStart={() => onLivePeekChange(true)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-accent hover:border-accent/50 transition-colors"
                                title={t('settings.width.peekTitle')}
                            >
                                <Eye size={12} />
                                <span>{t('settings.width.peek')}</span>
                            </button>
                        )}
                        {contentMaxWidth !== CONTENT_WIDTH_DEFAULT && (
                            <button
                                type="button"
                                onClick={() => {
                                    commitContentWidth(CONTENT_WIDTH_DEFAULT);
                                }}
                                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-accent transition-colors"
                            >
                                <RotateCcw size={12} />
                                <span>{t('common.resetDefault')}</span>
                            </button>
                        )}
                    </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3">
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                        {estimatedCols !== null && availableWidth !== null ? (
                            contentMaxWidth !== 0 && contentMaxWidth > availableWidth
                                ? t('settings.width.capped', { available: availableWidth, cols: estimatedCols })
                                : t('settings.width.live', { cols: estimatedCols, available: availableWidth })
                        ) : estimatedCols !== null ? (
                            t('settings.width.liveNoWidth', { cols: estimatedCols })
                        ) : (
                            t('settings.width.auto')
                        )}
                    </div>

                    <div>
                        <input
                            type="range"
                            min={CONTENT_WIDTH_MIN}
                            max={CONTENT_WIDTH_SLIDER_MAX}
                            step={CONTENT_WIDTH_STEP}
                            value={contentWidthToSliderValue(contentMaxWidth)}
                            onPointerDown={(event) => {
                                event.currentTarget.setPointerCapture(event.pointerId);
                                onLivePeekChange?.(true);
                            }}
                            onChange={(event) => setContentMaxWidth(sliderValueToContentWidth(Number(event.target.value)))}
                            onPointerUp={(event) => commitContentWidth(sliderValueToContentWidth(Number(event.currentTarget.value)))}
                            onPointerCancel={(event) => commitContentWidth(sliderValueToContentWidth(Number(event.currentTarget.value)))}
                            onKeyUp={(event) => commitContentWidth(sliderValueToContentWidth(Number(event.currentTarget.value)))}
                            onBlur={(event) => commitContentWidth(sliderValueToContentWidth(Number(event.currentTarget.value)))}
                            className="w-full accent-accent cursor-pointer"
                            aria-label={t('settings.width.ariaSlider')}
                        />
                        <div className="flex justify-between text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                            <span>960px</span>
                            <span>1600px</span>
                            <span>{t('settings.width.full')}</span>
                        </div>
                    </div>

                    <div className="grid grid-cols-5 gap-2">
                        {CONTENT_WIDTH_PRESETS.map((preset) => {
                            const isActive = contentMaxWidth === preset.value;
                            return (
                                <button
                                    key={preset.value}
                                    type="button"
                                    onClick={() => {
                                        commitContentWidth(preset.value);
                                    }}
                                    className={`py-1.5 px-2 rounded-lg text-xs font-medium border transition-colors ${
                                        isActive
                                            ? 'bg-accent text-white border-accent'
                                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/50 hover:text-accent'
                                    }`}
                                >
                                    {formatContentWidthPresetLabel(preset.value, language)} · {formatContentWidthPresetShortLabel(preset.value, language)}
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            {/* Homepage Widgets Toggle */}
            <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">{t('settings.appearance.homeWidgets')}</label>
                <div className="space-y-2.5">
                    {widgetToggles.map((item) => (
                        <div
                            key={item.key}
                            className={`flex items-center justify-between gap-4 px-4 py-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 transition-opacity ${item.disabled ? 'opacity-50' : ''}`}
                        >
                            <div>
                                <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">{item.title}</div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</div>
                            </div>
                            <button
                                type="button"
                                disabled={item.disabled}
                                onClick={() => onChange(item.key, !item.checked)}
                                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed ${
                                    item.checked ? 'bg-accent' : 'bg-slate-300 dark:bg-slate-600'
                                }`}
                                aria-pressed={item.checked}
                                aria-label={item.title}
                            >
                                <span
                                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                                        item.checked ? 'translate-x-5' : 'translate-x-1'
                                    }`}
                                />
                            </button>
                        </div>
                    ))}
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />
            {/* Theme Color */}
            <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">{t('settings.appearance.themeColor')}</label>
                <div className="grid grid-cols-7 gap-2">
                    {[
                        { name: 'Indigo', value: '99 102 241', class: 'bg-indigo-500' },
                        { name: 'Blue', value: '59 130 246', class: 'bg-blue-500' },
                        { name: 'Purple', value: '168 85 247', class: 'bg-purple-500' },
                        { name: 'Rose', value: '244 63 94', class: 'bg-rose-500' },
                        { name: 'Orange', value: '249 115 22', class: 'bg-orange-500' },
                        { name: 'Emerald', value: '16 185 129', class: 'bg-emerald-500' },
                        { name: 'Gray', value: '100 116 139', class: 'bg-slate-500' },
                    ].map((color) => (
                        <button
                            key={color.value}
                            type="button" aria-pressed={settings.accentColor === color.value}
                            onClick={() => onChange('accentColor', color.value)}
                            className={`h-10 rounded-full ${color.class} transition-all duration-300 relative group border border-slate-100 dark:border-slate-700`}
                            title={color.name}
                        >
                            {settings.accentColor === color.value && (
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="w-2.5 h-2.5 rounded-full shadow-sm bg-white" />
                                </div>
                            )}
                        </button>
                    ))}
                </div>
                <div className="mt-4 flex items-center gap-3">
                    <input
                        type="color"
                        value={accentHex}
                        onChange={(e) => {
                            const rgb = hexToRgbString(e.target.value);
                            if (rgb) {
                                onChange('accentColor', rgb);
                            }
                        }}
                        className="h-9 w-12 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-800 cursor-pointer"
                        title={t('settings.appearance.customColor')}
                        aria-label={t('settings.appearance.customColor')}
                    />
                    <span className="text-xs text-slate-500 dark:text-slate-400">{t('settings.appearance.customColor')}</span>
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            {/* Background Tone */}
            <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-3">{t('settings.appearance.backgroundStyle')}</label>
                <div className="grid grid-cols-3 gap-3">
                    <button
                        onClick={() => onChange('grayScale', 'zinc')}
                        className={`p-3 rounded-xl border transition-all ${settings.grayScale === 'zinc'
                            ? 'bg-zinc-100 dark:bg-zinc-800 border-zinc-400 dark:border-zinc-500 ring-2 ring-zinc-500/20'
                            : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800'}`}
                    >
                        <div className="w-full h-12 rounded-lg bg-zinc-500 mb-2 shadow-sm"></div>
                        <div className="text-xs font-bold text-zinc-700 dark:text-zinc-300">{t('settings.appearance.bgZinc')}</div>
                        <div className="text-[10px] text-zinc-500 dark:text-zinc-500 mt-0.5">{t('settings.appearance.bgZincDesc')}</div>
                    </button>

                    <button
                        onClick={() => onChange('grayScale', 'slate')}
                        className={`p-3 rounded-xl border transition-all ${settings.grayScale === 'slate'
                            ? 'bg-slate-100 dark:bg-slate-800 border-slate-400 dark:border-slate-500 ring-2 ring-slate-500/20'
                            : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                    >
                        <div className="w-full h-12 rounded-lg bg-slate-500 mb-2 shadow-sm"></div>
                        <div className="text-xs font-bold text-slate-700 dark:text-slate-300">{t('settings.appearance.bgSlate')}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-500 mt-0.5">{t('settings.appearance.bgSlateDesc')}</div>
                    </button>

                    <button
                        onClick={() => onChange('grayScale', 'neutral')}
                        className={`p-3 rounded-xl border transition-all ${settings.grayScale === 'neutral'
                            ? 'bg-neutral-100 dark:bg-neutral-800 border-neutral-400 dark:border-neutral-500 ring-2 ring-neutral-500/20'
                            : 'bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800'}`}
                    >
                        <div className="w-full h-12 rounded-lg bg-neutral-500 mb-2 shadow-sm"></div>
                        <div className="text-xs font-bold text-neutral-700 dark:text-neutral-300">{t('settings.appearance.bgNeutral')}</div>
                        <div className="text-[10px] text-neutral-500 dark:text-neutral-500 mt-0.5">{t('settings.appearance.bgNeutralDesc')}</div>
                    </button>
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            {/* Custom Background */}
            <div className="space-y-3">
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-200">{t('settings.appearance.customBackground')}</label>
                <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <div>
                        <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">{t('settings.appearance.enableBackground')}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('settings.appearance.enableBackgroundHint')}</div>
                    </div>
                    <button
                        type="button"
                        onClick={() => onChange('backgroundImageEnabled', !isBackgroundEnabled)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${isBackgroundEnabled
                            ? 'bg-accent'
                            : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                        aria-pressed={isBackgroundEnabled}
                        aria-label={t('settings.appearance.enableBackground')}
                    >
                        <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${isBackgroundEnabled
                                ? 'translate-x-5'
                                : 'translate-x-1'
                                }`}
                        />
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    <input
                        type="text"
                        value={settings.backgroundImage || ''}
                        onChange={(e) => onChange('backgroundImage', e.target.value)}
                        placeholder="https://example.com/background.jpg"
                        disabled={!isBackgroundEnabled}
                        className={`flex-1 px-4 py-2.5 rounded-xl text-sm border transition-all ${isBackgroundEnabled
                            ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-accent/20 focus:border-accent outline-none'
                            : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-400 cursor-not-allowed'
                            }`}
                    />
                    <button
                        type="button"
                        onClick={() => onChange('backgroundImage', '')}
                        disabled={!isBackgroundEnabled || !settings.backgroundImage}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors border ${!isBackgroundEnabled || !settings.backgroundImage
                            ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700 cursor-not-allowed'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                    >
                        {t('common.clear')}
                    </button>
                </div>

                {/* Background Blur & Light/Dark Mask Sliders */}
                <div className={`p-4 rounded-xl border space-y-3 transition-opacity ${isBackgroundEnabled
                    ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                    : 'bg-slate-50/50 dark:bg-slate-800/20 border-slate-200/60 dark:border-slate-800 opacity-60'
                    }`}>
                    <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{t('settings.appearance.wallpaperTuning')}</span>
                        <button
                            type="button"
                            onClick={handleResetBackgroundTuning}
                            disabled={!isBackgroundEnabled}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-accent disabled:cursor-not-allowed transition-colors"
                        >
                            <RotateCcw size={11} />
                            {t('common.resetDefault')}
                        </button>
                    </div>

                    <div className="space-y-2.5">
                        <div className="flex items-center gap-3">
                            <span className="w-24 shrink-0 text-xs text-slate-600 dark:text-slate-300">{t('settings.appearance.blur')}</span>
                            <input
                                type="range"
                                min={0}
                                max={32}
                                step={1}
                                value={backgroundBlur}
                                disabled={!isBackgroundEnabled}
                                onChange={(e) => onChange('backgroundBlur', Number(e.target.value))}
                                className="flex-1 accent-accent cursor-pointer disabled:cursor-not-allowed"
                                aria-label={t('settings.appearance.blurAria')}
                            />
                            <span className="w-11 text-right font-mono text-xs text-slate-600 dark:text-slate-300">{backgroundBlur}px</span>
                        </div>

                        <div className="flex items-center gap-3">
                            <span className="w-24 shrink-0 text-xs text-slate-600 dark:text-slate-300">{t('settings.appearance.maskLight')}</span>
                            <input
                                type="range"
                                min={0}
                                max={90}
                                step={1}
                                value={backgroundMaskLight}
                                disabled={!isBackgroundEnabled}
                                onChange={(e) => onChange('backgroundMaskLight', Number(e.target.value))}
                                className="flex-1 accent-accent cursor-pointer disabled:cursor-not-allowed"
                                aria-label={t('settings.appearance.maskLightAria')}
                            />
                            <span className="w-11 text-right font-mono text-xs text-slate-600 dark:text-slate-300">{backgroundMaskLight}%</span>
                        </div>

                        <div className="flex items-center gap-3">
                            <span className="w-24 shrink-0 text-xs text-slate-600 dark:text-slate-300">{t('settings.appearance.maskDark')}</span>
                            <input
                                type="range"
                                min={0}
                                max={90}
                                step={1}
                                value={backgroundMaskDark}
                                disabled={!isBackgroundEnabled}
                                onChange={(e) => onChange('backgroundMaskDark', Number(e.target.value))}
                                className="flex-1 accent-accent cursor-pointer disabled:cursor-not-allowed"
                                aria-label={t('settings.appearance.maskDarkAria')}
                            />
                            <span className="w-11 text-right font-mono text-xs text-slate-600 dark:text-slate-300">{backgroundMaskDark}%</span>
                        </div>
                    </div>

                    {isBackgroundEnabled && safePreviewBg && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                            <div className="relative h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                                <div
                                    className="absolute inset-0 bg-center bg-cover"
                                    style={{
                                        backgroundImage: `url("${safePreviewBg}")`,
                                        filter: backgroundBlur > 0 ? `blur(${Math.min(12, backgroundBlur)}px)` : undefined
                                    }}
                                />
                                <div
                                    className="absolute inset-0 flex items-center justify-center"
                                    style={{ backgroundColor: `rgba(248, 250, 252, ${backgroundMaskLight / 100})` }}
                                >
                                    <span className="text-[11px] font-semibold text-slate-800 px-2 py-0.5 rounded bg-white/70">{t('settings.appearance.lightPreview')}</span>
                                </div>
                            </div>
                            <div className="relative h-14 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
                                <div
                                    className="absolute inset-0 bg-center bg-cover"
                                    style={{
                                        backgroundImage: `url("${safePreviewBg}")`,
                                        filter: backgroundBlur > 0 ? `blur(${Math.min(12, backgroundBlur)}px)` : undefined
                                    }}
                                />
                                <div
                                    className="absolute inset-0 flex items-center justify-center"
                                    style={{ backgroundColor: `rgba(5, 7, 15, ${backgroundMaskDark / 100})` }}
                                >
                                    <span className="text-[11px] font-semibold text-slate-100 px-2 py-0.5 rounded bg-slate-900/70">{t('settings.appearance.darkPreview')}</span>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>

        </div>
    );
};

export default AppearanceTab;
