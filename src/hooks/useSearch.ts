import { useState, useEffect, useCallback } from 'react';
import { SearchMode, ExternalSearchSource, SearchConfig } from '../types';
import { SEARCH_CONFIG_KEY } from '../utils/constants';
import { isSafeHttpUrl } from '../utils/urlSafety';
import { safeGetJsonStorage, safeSetJsonStorage } from '../utils/storage';

// Default search sources
const buildDefaultSearchSources = (): ExternalSearchSource[] => {
    const now = Date.now();
    return [
        { id: 'bing', name: '必应', url: 'https://www.bing.com/search?q={query}', icon: 'Search', enabled: true, createdAt: now },
        { id: 'google', name: 'Google', url: 'https://www.google.com/search?q={query}', icon: 'Search', enabled: true, createdAt: now },
        { id: 'baidu', name: '百度', url: 'https://www.baidu.com/s?wd={query}', icon: 'Globe', enabled: true, createdAt: now },
        { id: 'sogou', name: '搜狗', url: 'https://www.sogou.com/web?query={query}', icon: 'Globe', enabled: true, createdAt: now },
        { id: 'yandex', name: 'Yandex', url: 'https://yandex.com/search/?text={query}', icon: 'Globe', enabled: true, createdAt: now },
        { id: 'github', name: 'GitHub', url: 'https://github.com/search?q={query}', icon: 'Github', enabled: true, createdAt: now },
        { id: 'linuxdo', name: 'Linux.do', url: 'https://linux.do/search?q={query}', icon: 'Terminal', enabled: true, createdAt: now },
        { id: 'bilibili', name: 'B站', url: 'https://search.bilibili.com/all?keyword={query}', icon: 'Play', enabled: true, createdAt: now },
        { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/results?search_query={query}', icon: 'Video', enabled: true, createdAt: now },
        { id: 'wikipedia', name: '维基', url: 'https://zh.wikipedia.org/wiki/Special:Search?search={query}', icon: 'BookOpen', enabled: true, createdAt: now }
    ];
};

const resolveSelectedSource = (
    sources: ExternalSearchSource[],
    selectedId?: string | null,
    selectedSource?: ExternalSearchSource | null
): ExternalSearchSource | null => {
    if (sources.length === 0) {
        return selectedSource ?? null;
    }
    if (selectedId) {
        const matched = sources.find(source => source.id === selectedId);
        if (matched) return matched;
    }
    if (selectedSource) {
        const matched = sources.find(source => source.id === selectedSource.id);
        return matched ?? selectedSource;
    }
    return sources.find(source => source.enabled) || sources[0] || null;
};

export function useSearch() {
    const [searchQuery, setSearchQuery] = useState('');
    const [searchMode, setSearchMode] = useState<SearchMode>('external');
    const [externalSearchSources, setExternalSearchSources] = useState<ExternalSearchSource[]>([]);
    const [selectedSearchSource, setSelectedSearchSource] = useState<ExternalSearchSource | null>(null);
    const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);

    // Save search config to localStorage
    const saveSearchConfig = useCallback((sources: ExternalSearchSource[], mode: SearchMode, selected?: ExternalSearchSource | null) => {
        const candidate = selected !== undefined ? selected : selectedSearchSource;
        const resolvedSelected = resolveSelectedSource(sources, candidate?.id, candidate);
        const searchConfig: SearchConfig = {
            mode,
            externalSources: sources,
            selectedSource: resolvedSelected,
            selectedSourceId: resolvedSelected?.id
        };
        setExternalSearchSources(sources);
        setSearchMode(mode);
        setSelectedSearchSource(resolvedSelected);
        safeSetJsonStorage(SEARCH_CONFIG_KEY, searchConfig);
    }, [selectedSearchSource]);

    // Handle search mode change
    const handleSearchModeChange = useCallback((mode: SearchMode) => {
        setSearchMode(mode);
        if (mode === 'external' && externalSearchSources.length === 0) {
            const defaultSources = buildDefaultSearchSources();
            saveSearchConfig(defaultSources, mode, defaultSources[0]);
        } else {
            saveSearchConfig(externalSearchSources, mode);
        }
    }, [externalSearchSources, saveSearchConfig]);

    // Handle search source selection
    const handleSearchSourceSelect = useCallback((source: ExternalSearchSource) => {
        setSelectedSearchSource(source);
        saveSearchConfig(externalSearchSources, searchMode, source);
        if (searchQuery.trim()) {
            const searchUrl = source.url.replace('{query}', encodeURIComponent(searchQuery));
            if (isSafeHttpUrl(searchUrl)) {
                window.open(searchUrl, '_blank', 'noopener,noreferrer');
            }
        }
    }, [externalSearchSources, searchMode, searchQuery, saveSearchConfig]);

    // Handle external search
    const handleExternalSearch = useCallback((queryOverride?: string) => {
        const query = (queryOverride ?? searchQuery).trim();
        const isExplicitSearch = queryOverride !== undefined;
        if (query && (isExplicitSearch || searchMode === 'external')) {
            if (externalSearchSources.length === 0) {
                const defaultSources = buildDefaultSearchSources();
                saveSearchConfig(defaultSources, 'external', defaultSources[0]);
                const searchUrl = defaultSources[0].url.replace('{query}', encodeURIComponent(query));
                if (isSafeHttpUrl(searchUrl)) {
                    window.open(searchUrl, '_blank', 'noopener,noreferrer');
                }
                return;
            }

            let source = selectedSearchSource;
            if (!source) {
                const enabledSources = externalSearchSources.filter(s => s.enabled);
                if (enabledSources.length > 0) {
                    source = enabledSources[0];
                }
            }

            if (source) {
                const searchUrl = source.url.replace('{query}', encodeURIComponent(query));
                if (isSafeHttpUrl(searchUrl)) {
                    window.open(searchUrl, '_blank', 'noopener,noreferrer');
                }
            }
        }
    }, [searchQuery, searchMode, externalSearchSources, selectedSearchSource, saveSearchConfig]);

    // Restore search config
    const restoreSearchConfig = useCallback((config: SearchConfig) => {
        const sources = config.externalSources || [];
        const resolvedSelected = resolveSelectedSource(sources, config.selectedSourceId, config.selectedSource ?? null);
        saveSearchConfig(sources, config.mode, resolvedSelected);
    }, [saveSearchConfig]);

    // Toggle mobile search
    const toggleMobileSearch = useCallback(() => {
        setIsMobileSearchOpen(prev => !prev);
        if (searchMode !== 'external') {
            handleSearchModeChange('external');
        }
    }, [searchMode, handleSearchModeChange]);

    // Initialize from localStorage
    useEffect(() => {
        const parsed = safeGetJsonStorage<SearchConfig | null>(SEARCH_CONFIG_KEY, null);
        if (parsed?.mode) {
            const sources = parsed.externalSources || [];
            const resolvedSelected = resolveSelectedSource(
                sources,
                parsed.selectedSourceId,
                parsed.selectedSource ?? null
            );
            setSearchMode(parsed.mode);
            setExternalSearchSources(sources);
            setSelectedSearchSource(resolvedSelected);
        } else {
            const defaultSources = buildDefaultSearchSources();
            setSearchMode('external');
            setExternalSearchSources(defaultSources);
            setSelectedSearchSource(defaultSources[0] || null);
        }
    }, []);

    return {
        searchQuery,
        setSearchQuery,
        searchMode,
        externalSearchSources,
        selectedSearchSource,
        isMobileSearchOpen,
        setIsMobileSearchOpen,
        handleSearchModeChange,
        handleSearchSourceSelect,
        handleExternalSearch,
        saveSearchConfig,
        restoreSearchConfig,
        toggleMobileSearch
    };
}
