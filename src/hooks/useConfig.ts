import { useState, useEffect, useCallback } from 'react';
import { AIConfig, CardStyle, NavigationLayout, SiteSettings } from '../types';
import {
    sanitizeCustomIconLibraries,
    sanitizeCustomIcons,
    sanitizeDisabledBuiltinIconLibraries
} from '../services/iconLibraryService';
import { AI_CONFIG_KEY, DEFAULT_NAV_TITLE, DEFAULT_SITE_TITLE, SITE_SETTINGS_KEY } from '../utils/constants';
import { sanitizeNetworkRouteRules } from '../utils/linkRoutes';
import { CONTENT_WIDTH_DEFAULT, normalizeContentMaxWidth } from '../utils/pageWidth';
import { safeGetJsonStorage, safeSetJsonStorage } from '../utils/storage';

export const DEFAULT_AI_CONFIG: AIConfig = {
    provider: 'gemini',
    apiKey: '',
    baseUrl: '',
    model: 'gemini-2.5-flash'
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
    title: DEFAULT_SITE_TITLE,
    navTitle: DEFAULT_NAV_TITLE,
    favicon: '',
    cardStyle: 'detailed',
    navigationLayout: 'stream',
    contentMaxWidth: CONTENT_WIDTH_DEFAULT,
    siteMode: 'personal',
    accentColor: '99 102 241',
    grayScale: 'slate',
    closeOnBackdrop: false,
    backgroundImage: '',
    backgroundImageEnabled: false,
    backgroundMotion: false,
    backgroundBlur: 0,
    backgroundMaskLight: 15,
    backgroundMaskDark: 55,
    showGreeting: true,
    showClock: true,
    showHitokoto: true,
    routeRules: [],
    customIcons: [],
    customIconLibraries: [],
    disabledBuiltinIconLibraries: []
};

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
};

export const normalizeAIConfig = (raw?: Partial<AIConfig> | null): AIConfig => {
    const provider = raw?.provider === 'openai' ? 'openai' : 'gemini';
    const rawModel = typeof raw?.model === 'string' ? raw.model.trim() : '';
    return {
        ...DEFAULT_AI_CONFIG,
        ...(raw && typeof raw === 'object' ? raw : {}),
        provider,
        apiKey: typeof raw?.apiKey === 'string' ? raw.apiKey : DEFAULT_AI_CONFIG.apiKey,
        baseUrl: typeof raw?.baseUrl === 'string' ? raw.baseUrl : DEFAULT_AI_CONFIG.baseUrl,
        model: rawModel || (provider === 'gemini' ? DEFAULT_AI_CONFIG.model : '')
    };
};

export const normalizeSiteSettings = (raw?: Partial<SiteSettings> | null): SiteSettings => {
    const incoming = raw && typeof raw === 'object' ? raw : {};
    const cardStyle: CardStyle = incoming.cardStyle === 'simple'
        ? 'simple'
        : incoming.cardStyle === 'compact'
            ? 'compact'
            : 'detailed';
    const navigationLayout: NavigationLayout = incoming.navigationLayout === 'single'
        ? 'single'
        : 'stream';

    return {
        ...DEFAULT_SITE_SETTINGS,
        ...incoming,
        title: typeof incoming.title === 'string' && incoming.title.trim() ? incoming.title : DEFAULT_SITE_SETTINGS.title,
        navTitle: typeof incoming.navTitle === 'string' && incoming.navTitle.trim() ? incoming.navTitle : DEFAULT_SITE_SETTINGS.navTitle,
        favicon: typeof incoming.favicon === 'string' ? incoming.favicon : DEFAULT_SITE_SETTINGS.favicon,
        cardStyle,
        navigationLayout,
        contentMaxWidth: normalizeContentMaxWidth(incoming.contentMaxWidth),
        siteMode: incoming.siteMode === 'webmaster' ? 'webmaster' : 'personal',
        accentColor: typeof incoming.accentColor === 'string' && incoming.accentColor.trim() ? incoming.accentColor : DEFAULT_SITE_SETTINGS.accentColor,
        grayScale: incoming.grayScale === 'zinc' || incoming.grayScale === 'neutral' ? incoming.grayScale : 'slate',
        closeOnBackdrop: incoming.closeOnBackdrop ?? DEFAULT_SITE_SETTINGS.closeOnBackdrop,
        backgroundImage: typeof incoming.backgroundImage === 'string' ? incoming.backgroundImage : DEFAULT_SITE_SETTINGS.backgroundImage,
        backgroundImageEnabled: incoming.backgroundImageEnabled ?? DEFAULT_SITE_SETTINGS.backgroundImageEnabled,
        backgroundMotion: incoming.backgroundMotion ?? DEFAULT_SITE_SETTINGS.backgroundMotion,
        backgroundBlur: clampNumber(incoming.backgroundBlur, 0, 32, DEFAULT_SITE_SETTINGS.backgroundBlur ?? 0),
        backgroundMaskLight: clampNumber(incoming.backgroundMaskLight, 0, 90, DEFAULT_SITE_SETTINGS.backgroundMaskLight ?? 15),
        backgroundMaskDark: clampNumber(incoming.backgroundMaskDark, 0, 90, DEFAULT_SITE_SETTINGS.backgroundMaskDark ?? 55),
        showGreeting: incoming.showGreeting ?? DEFAULT_SITE_SETTINGS.showGreeting,
        showClock: incoming.showClock ?? DEFAULT_SITE_SETTINGS.showClock,
        showHitokoto: incoming.showHitokoto ?? DEFAULT_SITE_SETTINGS.showHitokoto,
        routeRules: sanitizeNetworkRouteRules(incoming.routeRules),
        customIcons: sanitizeCustomIcons(incoming.customIcons),
        customIconLibraries: sanitizeCustomIconLibraries(incoming.customIconLibraries),
        disabledBuiltinIconLibraries: sanitizeDisabledBuiltinIconLibraries(incoming.disabledBuiltinIconLibraries)
    };
};

export function useConfig() {
    // AI Config
    const [aiConfig, setAiConfig] = useState<AIConfig>(() => (
        normalizeAIConfig(safeGetJsonStorage<Partial<AIConfig> | null>(AI_CONFIG_KEY, null))
    ));

    // Site Settings
    const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => (
        normalizeSiteSettings(safeGetJsonStorage<Partial<SiteSettings> | null>(SITE_SETTINGS_KEY, null))
    ));

    // Save AI config
    const saveAIConfig = useCallback((config: AIConfig, newSiteSettings?: SiteSettings) => {
        const normalizedAI = normalizeAIConfig(config);
        setAiConfig(normalizedAI);
        safeSetJsonStorage(AI_CONFIG_KEY, normalizedAI);

        if (newSiteSettings) {
            const normalizedSite = normalizeSiteSettings(newSiteSettings);
            setSiteSettings(normalizedSite);
            safeSetJsonStorage(SITE_SETTINGS_KEY, normalizedSite);
        }
    }, []);

    // Restore AI config (from backup)
    const restoreAIConfig = useCallback((config: AIConfig) => {
        const normalizedAI = normalizeAIConfig(config);
        setAiConfig(normalizedAI);
        safeSetJsonStorage(AI_CONFIG_KEY, normalizedAI);
    }, []);

    // Restore site settings (from sync)
    const restoreSiteSettings = useCallback((settings: SiteSettings) => {
        const normalizedSite = normalizeSiteSettings(settings);
        setSiteSettings(normalizedSite);
        safeSetJsonStorage(SITE_SETTINGS_KEY, normalizedSite);
    }, []);

    // Update site settings (e.g., card style)
    const updateSiteSettings = useCallback((updates: Partial<SiteSettings>) => {
        setSiteSettings(prev => {
            const newSettings = normalizeSiteSettings({ ...prev, ...updates });
            safeSetJsonStorage(SITE_SETTINGS_KEY, newSettings);
            return newSettings;
        });
    }, []);

    // Handle view mode change
    const handleViewModeChange = useCallback((cardStyle: CardStyle) => {
        updateSiteSettings({ cardStyle });
    }, [updateSiteSettings]);

    // Update page title and favicon when site settings change
    useEffect(() => {
        if (siteSettings.title) {
            document.title = siteSettings.title;
        }

        if (siteSettings.favicon) {
            const existingFavicons = document.querySelectorAll('link[rel="icon"]');
            existingFavicons.forEach(favicon => favicon.remove());

            const favicon = document.createElement('link');
            favicon.rel = 'icon';
            favicon.href = siteSettings.favicon;
            document.head.appendChild(favicon);
        }
    }, [siteSettings.title, siteSettings.favicon]);

    // Derived values
    const navTitleText = siteSettings.navTitle?.trim() || DEFAULT_NAV_TITLE;
    const navTitleShort = Array.from<string>(navTitleText)[0]?.toUpperCase() || '大';

    return {
        // AI Config
        aiConfig,
        saveAIConfig,
        restoreAIConfig,

        // Site Settings
        siteSettings,
        updateSiteSettings,
        restoreSiteSettings,
        handleViewModeChange,

        // Derived
        navTitleText,
        navTitleShort
    };
}
