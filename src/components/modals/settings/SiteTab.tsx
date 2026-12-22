import React, { useRef, useState, useEffect } from 'react';
import { Globe, Upload, RefreshCw, Network, Plus, Trash2 } from 'lucide-react';
import { NetworkRouteRule, SiteSettings } from '../../../types';
import { DEFAULT_NAV_TITLE } from '../../../utils/constants';
import { generateId } from '../../../utils/id';
import { DEFAULT_ROUTE_PRESETS, MAX_ROUTE_RULES } from '../../../utils/linkRoutes';
import { compressIconFile, formatByteSize } from '../../../utils/imageCompress';
import { useDialog } from '../../ui/DialogProvider';
import { useI18n } from '../../../i18n';

interface SiteTabProps {
    settings: SiteSettings;
    onChange: (key: keyof SiteSettings, value: any) => void;
}

const getRandomColor = () => {
    const h = Math.floor(Math.random() * 360);
    const s = 70 + Math.random() * 20;
    const l = 45 + Math.random() * 15;
    return `hsl(${h}, ${s}%, ${l}%)`;
};

const generateSvgIcon = (text: string, color1: string, color2: string) => {
    let char = '';
    // Use first character of title, default to 'D' if empty
    if (text && text.length > 0) {
        char = text.substring(0, 1).toUpperCase();
    } else {
        char = 'D';
    }

    const gradientId = 'g_' + Math.random().toString(36).substr(2, 9);

    const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
        <defs>
            <linearGradient id="${gradientId}" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="${color1}"/>
                <stop offset="100%" stop-color="${color2}"/>
            </linearGradient>
        </defs>
        <rect width="100%" height="100%" fill="url(#${gradientId})" rx="16"/>
        <text x="50%" y="54%" dy=".1em" fill="white" font-family="Arial, sans-serif" font-weight="bold" font-size="36" text-anchor="middle">${char}</text>
    </svg>`.trim();

    try {
        const encoded = window.btoa(unescape(encodeURIComponent(svg)));
        return `data:image/svg+xml;base64,${encoded}`;
    } catch (e) {
        console.error("SVG Icon Generation Failed", e);
        return '';
    }
};

const SiteTab: React.FC<SiteTabProps> = ({ settings, onChange }) => {
    const { t } = useI18n();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [generatedIcons, setGeneratedIcons] = useState<string[]>([]);
    const closeOnBackdrop = !!settings.closeOnBackdrop;
    const routeRules: NetworkRouteRule[] = settings.routeRules || [];
    const currentHostname = typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'localhost';
    const { notify } = useDialog();

    const handleAddRouteRule = (hostPattern = '', routeName = '') => {
        if (routeRules.length >= MAX_ROUTE_RULES) {
            notify(t('settings.site.maxRules', { count: MAX_ROUTE_RULES }), 'warning');
            return;
        }
        onChange('routeRules', [
            ...routeRules,
            { id: generateId(), hostPattern, routeName }
        ]);
    };

    const handleUpdateRouteRule = (ruleId: string, field: 'hostPattern' | 'routeName', value: string) => {
        onChange(
            'routeRules',
            routeRules.map((rule) => (rule.id === ruleId ? { ...rule, [field]: value } : rule))
        );
    };

    const handleRemoveRouteRule = (ruleId: string) => {
        onChange(
            'routeRules',
            routeRules.filter((rule) => rule.id !== ruleId)
        );
    };

    const updateGeneratedIcons = (text: string) => {
        const newIcons: string[] = [];
        for (let i = 0; i < 6; i++) {
            const c1 = getRandomColor();
            const h2 = (parseInt(c1.split(',')[0].split('(')[1]) + 30 + Math.random() * 30) % 360;
            const c2 = `hsl(${h2}, 70%, 50%)`;
            newIcons.push(generateSvgIcon(text, c1, c2));
        }
        setGeneratedIcons(newIcons);
    };

    // Initial generation
    useEffect(() => {
        if (generatedIcons.length === 0) {
            updateGeneratedIcons(settings.title || DEFAULT_NAV_TITLE);
        }
    }, []);

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        try {
            const result = await compressIconFile(file, { maxDimension: 128 });
            onChange('favicon', result.dataUrl);
            if (result.compressed && result.outputBytes < result.originalBytes) {
                notify(
                    t('settings.site.iconCompressed', {
                        from: formatByteSize(result.originalBytes),
                        to: formatByteSize(result.outputBytes)
                    }),
                    'info'
                );
            }
        } catch (error) {
            notify(error instanceof Error ? error.message : t('settings.site.iconProcessFailed'), 'warning');
        } finally {
            e.target.value = '';
        }
    };

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <div className="space-y-4">
                <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-2">{t('settings.site.title')}</label>
                    <input
                        type="text"
                        value={settings.title}
                        onChange={(e) => {
                            onChange('title', e.target.value);
                        }}
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm"
                    />
                </div>

                <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-2">{t('settings.site.navTitle')}</label>
                    <input
                        type="text"
                        value={settings.navTitle}
                        placeholder={t('settings.site.navTitlePlaceholder')}
                        onChange={(e) => {
                            onChange('navTitle', e.target.value);
                        }}
                        className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm"
                    />
                </div>

                <div>
                    <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-2">{t('settings.site.favicon')}</label>
                    <div className="flex gap-3">
                        <div className="w-14 h-14 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 shadow-sm p-2 group relative">
                            {settings.favicon ? (
                                <img key={settings.favicon} src={settings.favicon} className="w-full h-full object-contain" alt="Favicon" />
                            ) : (
                                <Globe size={24} className="text-slate-300" />
                            )}
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                            >
                                <Upload size={16} className="text-white" />
                            </button>
                        </div>
                        <div className="flex-1 min-w-0 space-y-2">
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    value={settings.favicon}
                                    onChange={(e) => onChange('favicon', e.target.value)}
                                    placeholder="https://example.com/favicon.ico"
                                    className="flex-1 min-w-0 px-4 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono"
                                />
                                <button
                                    type="button"
                                    onClick={() => fileInputRef.current?.click()}
                                    className="shrink-0 whitespace-nowrap px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-lg text-slate-600 dark:text-slate-300 text-xs font-medium transition-colors border border-slate-200 dark:border-slate-700"
                                >
                                    {t('settings.site.upload')}
                                </button>
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept=".png,.jpg,.jpeg,.webp,.svg,.ico,.gif,image/*"
                                    onChange={handleFileUpload}
                                    className="hidden"
                                />
                            </div>

                            <div className="bg-slate-50 dark:bg-slate-800/30 rounded-lg p-2 border border-slate-100 dark:border-slate-800">
                                <div className="flex items-center justify-between mb-2 px-1">
                                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">{t('settings.site.randomIcons')}</span>
                                    <button
                                        type="button"
                                        onClick={() => updateGeneratedIcons(settings.title || DEFAULT_NAV_TITLE)}
                                        className="flex items-center gap-1 text-slate-600 hover:text-slate-900 dark:text-slate-300 text-[10px] font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 px-1.5 py-0.5 rounded transition-colors"
                                    >
                                        <RefreshCw size={10} /> {t('settings.site.shuffleIcons')}
                                    </button>
                                </div>
                                <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                                    {generatedIcons.map((icon, idx) => (
                                        <button
                                            key={idx}
                                            type="button"
                                            onClick={() => onChange('favicon', icon)}
                                            className="shrink-0 w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden hover:ring-2 hover:ring-blue-500 hover:scale-105 transition-all bg-white dark:bg-slate-800"
                                        >
                                            <img src={icon} className="w-full h-full object-cover" alt="Generated" />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-2">{t('settings.site.language')}</label>
                <div className="flex p-1 bg-slate-100 dark:bg-slate-800 rounded-xl gap-1">
                    {([
                        { value: 'zh' as const, label: t('settings.site.languageZh') },
                        { value: 'en' as const, label: t('settings.site.languageEn') }
                    ]).map(option => (
                        <button
                            key={option.value}
                            type="button"
                            onClick={() => onChange('language', option.value)}
                            aria-pressed={(settings.language || 'zh') === option.value}
                            className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold transition-all ${
                                (settings.language || 'zh') === option.value
                                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                            }`}
                        >
                            {option.label}
                        </button>
                    ))}
                </div>
                <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1.5">
                    {t('settings.site.languageHint')}
                </p>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            <div>
                <label className="block text-sm font-bold text-slate-700 dark:text-slate-200 mb-2">{t('settings.site.dialog')}</label>
                <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700">
                    <div>
                        <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">{t('settings.site.closeOnBackdrop')}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t('settings.site.closeOnBackdropHint')}</div>
                    </div>
                    <button
                        type="button"
                        onClick={() => onChange('closeOnBackdrop', !closeOnBackdrop)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${closeOnBackdrop
                            ? 'bg-accent'
                            : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                        aria-pressed={closeOnBackdrop}
                        aria-label={t('settings.site.closeOnBackdrop')}
                    >
                        <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${closeOnBackdrop
                                ? 'translate-x-5'
                                : 'translate-x-1'
                                }`}
                        />
                    </button>
                </div>
            </div>

            <div className="h-px bg-slate-100 dark:bg-slate-800" />

            {/* Multi-route auto switch rules */}
            <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <div>
                        <label className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                            <Network size={15} className="text-accent" />
                            {t('settings.site.routes')}
                        </label>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            {t('settings.site.routesHintPrefix')}<code className="font-mono text-slate-600 dark:text-slate-300">{currentHostname}</code>{t('settings.site.routesHintSuffix')}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => handleAddRouteRule('', '内网')}
                        disabled={routeRules.length >= MAX_ROUTE_RULES}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-accent/10 text-accent hover:bg-accent/20 disabled:opacity-40 transition-colors"
                    >
                        <Plus size={13} />
                        {t('settings.site.addRule')}
                    </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">{t('settings.site.templates')}</span>
                    <button
                        type="button"
                        onClick={() => handleAddRouteRule('lan', '内网')}
                        className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-accent transition-colors"
                    >
                        {t('settings.site.templatePrivate')}
                    </button>
                    <button
                        type="button"
                        onClick={() => handleAddRouteRule('*.ts.net', 'Tailscale')}
                        className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-accent transition-colors"
                    >
                        {t('settings.site.templateTailscale')}
                    </button>
                    <button
                        type="button"
                        onClick={() => handleAddRouteRule(currentHostname, '内网')}
                        className="px-2 py-0.5 rounded-md text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-accent transition-colors"
                    >
                        {t('settings.site.templateCurrent')}
                    </button>
                </div>

                {routeRules.length === 0 ? (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                        {t('settings.site.noRules')}
                    </div>
                ) : (
                    <div className="space-y-2">
                        {routeRules.map((rule) => (
                            <div
                                key={rule.id}
                                className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700"
                            >
                                <input
                                    type="text"
                                    value={rule.hostPattern}
                                    maxLength={120}
                                    onChange={(e) => handleUpdateRouteRule(rule.id, 'hostPattern', e.target.value)}
                                    placeholder={t('settings.site.rulePatternPlaceholder')}
                                    className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs font-mono text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
                                />
                                <span className="text-xs text-slate-400 shrink-0">→</span>
                                <input
                                    type="text"
                                    list="ynav-route-presets"
                                    value={rule.routeName}
                                    maxLength={24}
                                    onChange={(e) => handleUpdateRouteRule(rule.id, 'routeName', e.target.value)}
                                    placeholder={t('settings.site.ruleRoutePlaceholder')}
                                    className="w-28 shrink-0 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={() => handleRemoveRouteRule(rule.id)}
                                    title={t('settings.site.removeRule')}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors shrink-0"
                                >
                                    <Trash2 size={14} />
                                </button>
                            </div>
                        ))}
                        <datalist id="ynav-route-presets">
                            {DEFAULT_ROUTE_PRESETS.map((preset) => (
                                <option key={preset} value={preset} />
                            ))}
                            <option value={t('settings.site.defaultRoute')} />
                        </datalist>
                    </div>
                )}
            </div>
        </div>
    );
};

export default SiteTab;
