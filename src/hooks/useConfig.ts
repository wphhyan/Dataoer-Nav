import { mobileColumns } from '../utils/mobile';
import { useState, useEffect, useCallback } from 'react';
import { AIConfig, CardStyle, NavigationLayout, SiteSettings, SiteWidgets, Workspace } from '../types';
import {
    sanitizeCustomIconLibraries,
    sanitizeCustomIcons,
    sanitizeDisabledBuiltinIconLibraries
} from '../services/iconLibraryService';
import { AI_CONFIG_KEY, DEFAULT_NAV_TITLE, DEFAULT_SITE_TITLE, SITE_SETTINGS_KEY } from '../utils/constants';
import { sanitizeNetworkRouteRules } from '../utils/linkRoutes';
import { CONTENT_WIDTH_DEFAULT, normalizeContentMaxWidth } from '../utils/pageWidth';
import { safeGetJsonStorage, safeSetJsonStorage } from '../utils/storage';
import { setLanguage } from '../i18n';

export const DEFAULT_AI_CONFIG: AIConfig = {
    provider: 'openai',
    apiKey: '',
    baseUrl: '',
    model: ''
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
    title: DEFAULT_SITE_TITLE,
    navTitle: DEFAULT_NAV_TITLE,
    favicon: '',
    cardStyle: 'detailed',
    language: 'zh',
    workspaces: [],
    widgets: {
        note: { enabled: false, text: '' },
        countdown: { enabled: false, title: '', targetDate: '' },
        weather: { enabled: false }
    },
    navigationLayout: 'stream',
    contentMaxWidth: CONTENT_WIDTH_DEFAULT,
    siteMode: 'personal',
    accentColor: '99 102 241',
    grayScale: 'slate',
    closeOnBackdrop: false,
    backgroundImage: '',
    backgroundImageEnabled: false,
    backgroundBlur: 0,
    backgroundMaskLight: 15,
    backgroundMaskDark: 55,
    showGreeting: true,
    showClock: true,
    showClockSeconds: true,
    showHitokoto: true,
    showTags: false,
    routeRules: [],
    customIcons: [],
    customIconLibraries: [],
    disabledBuiltinIconLibraries: []
};

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.round(value)));
};

const GEMINI_KEY_PATTERN = /^AIza[0-9A-Za-z_-]{8,}$/;
const GEMINI_MODEL_PATTERN = /^(?:models\/)?gemini(?:$|[._-])/i;

const isGeminiLikeKey = (value: string): boolean => GEMINI_KEY_PATTERN.test(value.trim());

const isGeminiLikeModel = (value: string): boolean => GEMINI_MODEL_PATTERN.test(value.trim());

const isGeminiEndpoint = (value: string): boolean => {
    const trimmed = value.trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
        return parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com'
            || /\/v1beta(?:\/|$)/i.test(parsed.pathname);
    } catch {
        return /generativelanguage\.googleapis\.com|\/v1beta(?:\/|$)/i.test(trimmed);
    }
};

const isDefaultOpenAIEndpoint = (value: string): boolean => {
    const trimmed = value.trim();
    if (!trimmed) return true;
    try {
        const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
        return parsed.hostname.toLowerCase() === 'api.openai.com';
    } catch {
        return /api\.openai\.com/i.test(trimmed);
    }
};

/**
 * 仅保留通用第三方（OpenAI 兼容）接口。
 * 旧版 Gemini 配置不再回迁：清除旧 Gemini 密钥、地址与 Gemini 模型名，
 * 避免把 Gemini Key 当作 Bearer Token 发往第三方或 OpenAI 默认接口。
 */
export const normalizeAIConfig = (raw?: Partial<AIConfig> | null): AIConfig => {
    const source = raw && typeof raw === 'object' ? raw : {};
    const rawKey = typeof source.apiKey === 'string' ? source.apiKey : '';
    const rawBaseUrl = typeof source.baseUrl === 'string' ? source.baseUrl : '';
    const rawModel = typeof source.model === 'string' ? source.model.trim() : '';

    const legacyProvider = source.provider === 'gemini';
    const missingProviderWithKey = source.provider === undefined && rawKey.trim() !== '';
    const geminiKey = isGeminiLikeKey(rawKey);
    const geminiModel = isGeminiLikeModel(rawModel);
    const geminiEndpoint = isGeminiEndpoint(rawBaseUrl);
    const defaultOpenAIEndpoint = isDefaultOpenAIEndpoint(rawBaseUrl);

    const clearKey = legacyProvider
        || missingProviderWithKey
        || geminiKey
        || (geminiModel && defaultOpenAIEndpoint && rawKey.trim() !== '');
    const clearBaseUrl = legacyProvider || geminiEndpoint;
    const clearModel = geminiModel && (legacyProvider || geminiEndpoint || defaultOpenAIEndpoint || clearKey);

    const apiKey = clearKey ? DEFAULT_AI_CONFIG.apiKey : rawKey;
    const baseUrl = clearBaseUrl ? DEFAULT_AI_CONFIG.baseUrl : rawBaseUrl;
    const model = clearModel ? DEFAULT_AI_CONFIG.model : rawModel;

    const normalized: AIConfig = {
        ...DEFAULT_AI_CONFIG,
        ...source,
        provider: 'openai',
        apiKey,
        baseUrl,
        model
    };
    if (source.keepApiKeyLocal === true) {
        normalized.keepApiKeyLocal = true;
    } else {
        delete normalized.keepApiKeyLocal;
    }

    const hasConfiguredEndpoint = Boolean(apiKey.trim()) || Boolean(baseUrl.trim() && model.trim());
    if (clearKey || clearBaseUrl || clearModel || (source.migrationNotice === 'legacy-gemini-cleared' && !hasConfiguredEndpoint)) {
        normalized.migrationNotice = 'legacy-gemini-cleared';
    } else {
        delete normalized.migrationNotice;
    }
    return normalized;
};

/**
 * 构建同步到云端 / 备份的 AI 配置：启用 keepApiKeyLocal 时剥离明文 API Key，
 * 仅同步 Base URL、模型名与该选项本身。
 */
export const prepareAIConfigForCloudSync = (config: AIConfig): AIConfig => {
    const normalized = normalizeAIConfig(config);
    if (!normalized.keepApiKeyLocal) return normalized;
    return {
        ...normalized,
        apiKey: ''
    };
};

export const normalizeWorkspaces = (raw: unknown): Workspace[] => {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const result: Workspace[] = [];
    raw.forEach((item) => {
        if (!item || typeof item !== 'object') return;
        const candidate = item as Partial<Workspace>;
        const id = typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id.trim().slice(0, 64) : '';
        const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, 40) : '';
        if (!id || !name || seen.has(id) || result.length >= 12) return;
        seen.add(id);
        const categoryIds = Array.isArray(candidate.categoryIds)
            ? Array.from(new Set(candidate.categoryIds.filter((value): value is string => typeof value === 'string' && value.length > 0))).slice(0, 100)
            : [];
        result.push({ id, name, categoryIds });
    });
    return result;
};

export const normalizeWidgets = (raw: unknown): SiteWidgets => {
    const incoming = raw && typeof raw === 'object' ? (raw as Partial<SiteWidgets>) : {};
    const note = incoming.note && typeof incoming.note === 'object' ? incoming.note : null;
    const countdown = incoming.countdown && typeof incoming.countdown === 'object' ? incoming.countdown : null;
    const weather = incoming.weather && typeof incoming.weather === 'object' ? incoming.weather : null;
    const latitude = typeof weather?.latitude === 'number' && Number.isFinite(weather.latitude)
        ? Math.min(90, Math.max(-90, weather.latitude))
        : undefined;
    const longitude = typeof weather?.longitude === 'number' && Number.isFinite(weather.longitude)
        ? Math.min(180, Math.max(-180, weather.longitude))
        : undefined;
    return {
        note: {
            enabled: Boolean(note?.enabled),
            text: typeof note?.text === 'string' ? note.text.slice(0, 2000) : ''
        },
        countdown: {
            enabled: Boolean(countdown?.enabled),
            title: typeof countdown?.title === 'string' ? countdown.title.slice(0, 80) : '',
            targetDate: typeof countdown?.targetDate === 'string' ? countdown.targetDate.slice(0, 32) : ''
        },
        weather: {
            enabled: Boolean(weather?.enabled),
            ...(latitude !== undefined ? { latitude } : {}),
            ...(longitude !== undefined ? { longitude } : {}),
            locationName: typeof weather?.locationName === 'string' ? weather.locationName.slice(0, 60) : undefined
        }
    };
};

export const normalizeSiteSettings = (raw?: Partial<SiteSettings> | null): SiteSettings => {
    const incoming = raw && typeof raw === 'object' ? raw : {};
    const cleanedIncoming: Partial<SiteSettings> & Record<string, unknown> = { ...incoming };
    // 旧版“高光动态”已移除，读取旧配置时顺手清理，等待下次保存/同步写回。
    delete cleanedIncoming.backgroundMotion;
    const cardStyle: CardStyle = incoming.cardStyle === 'simple'
        ? 'simple'
        : incoming.cardStyle === 'compact'
            ? 'compact'
            : 'detailed';
    const navigationLayout: NavigationLayout = incoming.navigationLayout === 'single'
        ? 'single'
        : 'stream';

    const restoreDashboardHeader = incoming.dashboardHeaderVersion !== 1 && incoming.showGreeting === false && incoming.showClock === false;

    return {
        ...DEFAULT_SITE_SETTINGS,
        ...cleanedIncoming,
        title: typeof incoming.title === 'string' && incoming.title.trim() ? incoming.title : DEFAULT_SITE_SETTINGS.title,
        navTitle: typeof incoming.navTitle === 'string' && incoming.navTitle.trim() ? incoming.navTitle : DEFAULT_SITE_SETTINGS.navTitle,
        favicon: typeof incoming.favicon === 'string' ? incoming.favicon : DEFAULT_SITE_SETTINGS.favicon,
        cardStyle,
        mobileColumns: mobileColumns(incoming.mobileColumns),
        language: incoming.language === 'en' ? 'en' : 'zh',
        workspaces: normalizeWorkspaces(incoming.workspaces),
        widgets: normalizeWidgets(incoming.widgets),
        navigationLayout,
        contentMaxWidth: normalizeContentMaxWidth(incoming.contentMaxWidth),
        siteMode: incoming.siteMode === 'webmaster' ? 'webmaster' : 'personal',
        accentColor: typeof incoming.accentColor === 'string' && incoming.accentColor.trim() ? incoming.accentColor : DEFAULT_SITE_SETTINGS.accentColor,
        grayScale: incoming.grayScale === 'zinc' || incoming.grayScale === 'neutral' ? incoming.grayScale : 'slate',
        closeOnBackdrop: incoming.closeOnBackdrop === true,
        backgroundImage: typeof incoming.backgroundImage === 'string' ? incoming.backgroundImage : DEFAULT_SITE_SETTINGS.backgroundImage,
        backgroundImageEnabled: incoming.backgroundImageEnabled ?? DEFAULT_SITE_SETTINGS.backgroundImageEnabled,
        backgroundBlur: clampNumber(incoming.backgroundBlur, 0, 32, DEFAULT_SITE_SETTINGS.backgroundBlur ?? 0),
        backgroundMaskLight: clampNumber(incoming.backgroundMaskLight, 0, 90, DEFAULT_SITE_SETTINGS.backgroundMaskLight ?? 15),
        backgroundMaskDark: clampNumber(incoming.backgroundMaskDark, 0, 90, DEFAULT_SITE_SETTINGS.backgroundMaskDark ?? 55),
        dashboardHeaderVersion: 1,
        showGreeting: restoreDashboardHeader ? true : incoming.showGreeting ?? DEFAULT_SITE_SETTINGS.showGreeting,
        showClock: restoreDashboardHeader ? true : incoming.showClock ?? DEFAULT_SITE_SETTINGS.showClock,
        showClockSeconds: incoming.showClockSeconds ?? DEFAULT_SITE_SETTINGS.showClockSeconds,
        showHitokoto: incoming.showHitokoto ?? DEFAULT_SITE_SETTINGS.showHitokoto,
        showTags: incoming.showTags === true,
        routeRules: sanitizeNetworkRouteRules(incoming.routeRules),
        customIcons: sanitizeCustomIcons(incoming.customIcons),
        customIconLibraries: sanitizeCustomIconLibraries(incoming.customIconLibraries),
        disabledBuiltinIconLibraries: sanitizeDisabledBuiltinIconLibraries(incoming.disabledBuiltinIconLibraries)
    };
};

export function useConfig() {
    // AI Config
    const [aiConfig, setAiConfig] = useState<AIConfig>(() => (
        normalizeAIConfig(safeGetJsonStorage<Partial<AIConfig> | null>(AI_CONFIG_KEY, null) ?? { keepApiKeyLocal: true })
    ));

    // 旧版 Gemini 配置一经识别就立刻把清理后的结果写回本地，避免旧密钥继续留在 localStorage。
    useEffect(() => {
        if (aiConfig.migrationNotice === 'legacy-gemini-cleared') {
            safeSetJsonStorage(AI_CONFIG_KEY, aiConfig);
        }
    }, [aiConfig]);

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

    // Restore AI config (from sync / backup)
    const restoreAIConfig = useCallback((config: AIConfig) => {
        setAiConfig(prev => {
            const normalizedIncoming = normalizeAIConfig(config);
            const sameEndpoint = prev.baseUrl.trim() === normalizedIncoming.baseUrl.trim();
            // A remote configuration must never opt this device into sharing its local key.
            if (prev.keepApiKeyLocal && prev.apiKey && !sameEndpoint) return prev;
            const next: AIConfig = prev.keepApiKeyLocal || normalizedIncoming.keepApiKeyLocal
                ? {
                    ...normalizedIncoming,
                    apiKey: sameEndpoint ? prev.apiKey : '',
                    keepApiKeyLocal: true
                }
                : normalizedIncoming;
            safeSetJsonStorage(AI_CONFIG_KEY, next);
            return next;
        });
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
        const language = siteSettings.language === 'en' ? 'en' : 'zh';
        document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN';
        setLanguage(language);
    }, [siteSettings.title, siteSettings.favicon, siteSettings.language]);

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
