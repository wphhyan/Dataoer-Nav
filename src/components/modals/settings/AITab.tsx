import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
    Sparkles,
    Loader2,
    CheckCircle,
    AlertCircle,
    Zap,
    Layers,
    Key,
    PauseCircle,
    Eye,
    EyeOff,
    RefreshCw,
    ChevronDown,
    Search,
    Check,
    X
} from 'lucide-react';
import { AIConfig, AIProvider, LinkItem } from '../../../types';
import {
    generateLinkDescription,
    testAIConnectionDetailed,
    fetchAvailableModelsDetailed,
    resolveOpenAIModelsEndpoint,
    isAIConfigReady
} from '../../../services/geminiService';
import { useDialog } from '../../ui/DialogProvider';
import { useI18n } from '../../../i18n';

interface AITabProps {
    config: AIConfig;
    onChange: (key: keyof AIConfig, value: string) => void;
    links: LinkItem[];
    onUpdateLinks: (links: LinkItem[]) => void;
    onOpenBatchOrganize?: () => void;
}

const AITab: React.FC<AITabProps> = ({ config, onChange, links, onUpdateLinks, onOpenBatchOrganize }) => {
    const { t } = useI18n();
    const [testingConnection, setTestingConnection] = useState(false);
    const [connectionStatus, setConnectionStatus] = useState<'idle' | 'success' | 'error'>('idle');
    const [connectionMessage, setConnectionMessage] = useState<string>('');
    const [fetchingModels, setFetchingModels] = useState(false);
    const [availableModels, setAvailableModels] = useState<string[]>([]);
    const [showModelList, setShowModelList] = useState(false);
    const [modelFilter, setModelFilter] = useState('');
    const [fetchError, setFetchError] = useState<string>('');
    const [showApiKey, setShowApiKey] = useState(false);
    const { notify, confirm } = useDialog();

    const [isProcessing, setIsProcessing] = useState(false);
    const [progress, setProgress] = useState({ current: 0, total: 0 });
    const shouldStopRef = useRef(false);
    const modelSectionRef = useRef<HTMLDivElement>(null);

    const modelsEndpointPreview = useMemo(
        () => (config.provider === 'openai' ? resolveOpenAIModelsEndpoint(config.baseUrl) : ''),
        [config.provider, config.baseUrl]
    );

    const filteredModels = useMemo(() => {
        const keyword = modelFilter.trim().toLowerCase();
        if (!keyword) return availableModels;
        return availableModels.filter(model => model.toLowerCase().includes(keyword));
    }, [availableModels, modelFilter]);

    useEffect(() => {
        if (!showModelList) return;

        const handleClickOutside = (event: MouseEvent) => {
            if (modelSectionRef.current && !modelSectionRef.current.contains(event.target as Node)) {
                setShowModelList(false);
            }
        };

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setShowModelList(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [showModelList]);

    const resetTransientStatus = () => {
        setConnectionStatus('idle');
        setConnectionMessage('');
        setFetchError('');
    };

    const handleProviderChange = (nextProvider: AIProvider) => {
        onChange('provider', nextProvider);
        setAvailableModels([]);
        setShowModelList(false);
        setModelFilter('');
        resetTransientStatus();

        if (nextProvider === 'openai' && config.model === 'gemini-2.5-flash') {
            onChange('model', '');
        } else if (nextProvider === 'gemini' && !config.model.trim()) {
            onChange('model', 'gemini-2.5-flash');
        }
    };

    const handleBaseUrlChange = (value: string) => {
        onChange('baseUrl', value);
        setAvailableModels([]);
        setShowModelList(false);
        setModelFilter('');
        resetTransientStatus();
    };

    const handleApiKeyChange = (value: string) => {
        onChange('apiKey', value);
        resetTransientStatus();
    };

    const handleTestConnection = async () => {
        setTestingConnection(true);
        setConnectionStatus('idle');
        setConnectionMessage('');
        try {
            const result = await testAIConnectionDetailed(config);
            setConnectionStatus(result.ok ? 'success' : 'error');
            setConnectionMessage(result.message);
            if (result.ok) {
                setTimeout(() => {
                    setConnectionStatus(prev => (prev === 'success' ? 'idle' : prev));
                    setConnectionMessage('');
                }, 4000);
            }
        } catch {
            setConnectionStatus('error');
            setConnectionMessage(t('settings.ai.connectionFailed'));
        } finally {
            setTestingConnection(false);
        }
    };

    const handleFetchModels = async () => {
        setFetchingModels(true);
        setShowModelList(false);
        setFetchError('');
        setModelFilter('');
        try {
            const result = await fetchAvailableModelsDetailed(config);
            if (result.models.length > 0) {
                setAvailableModels(result.models);
                setShowModelList(true);
            } else {
                setAvailableModels([]);
                const errorMsg = result.error || t('settings.ai.noModels');
                setFetchError(errorMsg);
                notify(errorMsg, 'warning');
            }
        } catch {
            const fallback = t('settings.ai.fetchModelsFailed');
            setFetchError(fallback);
            notify(fallback, 'error');
        } finally {
            setFetchingModels(false);
        }
    };

    const handleBulkGenerate = async () => {
        if (!isAIConfigReady(config)) {
            notify(
                config.provider === 'gemini'
                    ? t('settings.ai.needApiKey')
                    : t('settings.ai.needBaseUrlAndKey'),
                'warning'
            );
            return;
        }
        if (config.provider === 'openai' && !config.model.trim()) {
            notify(t('settings.ai.needModel'), 'warning');
            return;
        }

        const missingLinks = links.filter(l => !l.description);
        if (missingLinks.length === 0) {
            notify(t('settings.ai.allHaveDescriptions'), 'info');
            return;
        }

        const shouldGenerate = await confirm({
            title: t('settings.ai.batchConfirmTitle'),
            message: t('settings.ai.batchConfirmMessage', { count: missingLinks.length }),
            confirmText: t('settings.ai.startGenerate'),
            cancelText: t('common.cancel')
        });

        if (!shouldGenerate) return;

        setIsProcessing(true);
        shouldStopRef.current = false;
        setProgress({ current: 0, total: missingLinks.length });

        let currentLinks = [...links];
        let successCount = 0;
        let failCount = 0;

        for (let i = 0; i < missingLinks.length; i++) {
            if (shouldStopRef.current) break;

            const link = missingLinks[i];
            try {
                const desc = await generateLinkDescription(link.title, link.url, config);
                if (desc && desc.trim()) {
                    const cleanDesc = desc.trim();
                    currentLinks = currentLinks.map(l => l.id === link.id ? { ...l, description: cleanDesc } : l);
                    onUpdateLinks(currentLinks);
                    successCount++;
                } else {
                    failCount++;
                }
            } catch (e) {
                failCount++;
                console.error(`Failed to generate for ${link.title}`, e);
            } finally {
                setProgress({ current: i + 1, total: missingLinks.length });
            }
        }

        const stoppedEarly = shouldStopRef.current;
        setIsProcessing(false);

        if (stoppedEarly) {
            notify(t('settings.ai.stopped', { success: successCount, failed: failCount }), 'info');
        } else if (failCount === 0) {
            notify(t('settings.ai.completed', { count: successCount }), 'success');
        } else if (successCount > 0) {
            notify(t('settings.ai.partial', { success: successCount, failed: failCount }), 'warning');
        } else {
            notify(t('settings.ai.batchFailed'), 'error');
        }
    };

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <div className="bg-blue-50 dark:bg-blue-900/10 p-4 rounded-xl border border-blue-100 dark:border-blue-800/20 flex flex-col gap-3">
                <div className="flex gap-3">
                    <div className="shrink-0 text-blue-600 dark:text-blue-400 mt-0.5">
                        <Sparkles size={18} />
                    </div>
                    <div className="text-sm text-blue-800 dark:text-blue-200 leading-relaxed">
                        <p>{t('settings.ai.intro')}</p>
                    </div>
                </div>
                <div className="flex items-center justify-between gap-3 mt-1">
                    <div className="min-h-[18px] text-xs flex-1">
                        {connectionStatus !== 'idle' && connectionMessage && (
                            <span
                                className={
                                    connectionStatus === 'success'
                                        ? 'text-green-700 dark:text-green-400 font-medium'
                                        : 'text-red-600 dark:text-red-400 font-medium'
                                }
                            >
                                {connectionMessage}
                            </span>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={handleTestConnection}
                        disabled={testingConnection}
                        className={`shrink-0 text-xs flex items-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors disabled:opacity-60 ${connectionStatus === 'success' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                            connectionStatus === 'error' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                                'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                            }`}
                        title={t('settings.ai.testConnection')}
                    >
                        {testingConnection ? <Loader2 size={12} className="animate-spin" /> :
                            connectionStatus === 'success' ? <CheckCircle size={12} /> :
                                connectionStatus === 'error' ? <AlertCircle size={12} /> :
                                    <Zap size={12} />}
                        {testingConnection ? t('settings.ai.testing') :
                            connectionStatus === 'success' ? t('settings.ai.connected') :
                                connectionStatus === 'error' ? t('settings.ai.connectionFailedShort') :
                                    t('settings.ai.testConnection')}
                    </button>
                </div>
            </div>

            <div className="space-y-4">
                <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">{t('settings.ai.providerType')}</label>
                    <div className="relative">
                        <select
                            value={config.provider}
                            onChange={(e) => handleProviderChange(e.target.value as AIProvider)}
                            className="w-full appearance-none px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                        >
                            <option value="openai">{t('settings.ai.providerOpenAI')}</option>
                            <option value="gemini">{t('settings.ai.providerGemini')}</option>
                        </select>
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                            <Layers size={14} />
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">{t('settings.ai.localPresets')}</span>
                        <button
                            type="button"
                            onClick={() => {
                                onChange('provider', 'openai');
                                onChange('baseUrl', 'http://localhost:11434/v1');
                                onChange('model', 'qwen2.5:7b');
                            }}
                            className="px-2 py-1 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-accent hover:bg-accent/10 transition-colors"
                            title={t('settings.ai.ollamaTitle')}
                        >
                            Ollama
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                onChange('provider', 'openai');
                                onChange('baseUrl', 'http://localhost:1234/v1');
                                onChange('model', 'local-model');
                            }}
                            className="px-2 py-1 rounded-md text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-accent hover:bg-accent/10 transition-colors"
                            title={t('settings.ai.lmStudioTitle')}
                        >
                            LM Studio
                        </button>
                    </div>
                </div>

                <div className="animate-in fade-in slide-in-from-top-1 duration-200">
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                        {config.provider === 'openai' ? t('settings.ai.baseUrlRequired') : t('settings.ai.baseUrlOptional')}
                    </label>
                    <input
                        type="text"
                        value={config.baseUrl}
                        onChange={(e) => handleBaseUrlChange(e.target.value)}
                        placeholder={
                            config.provider === 'gemini'
                                ? 'https://generativelanguage.googleapis.com'
                                : t('settings.ai.baseUrlOpenAIHint')
                        }
                        className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                    {config.provider === 'openai' && modelsEndpointPreview && (
                        <p className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500 font-mono truncate" title={modelsEndpointPreview}>
                            {t('settings.ai.modelsEndpoint', { endpoint: modelsEndpointPreview })}
                        </p>
                    )}
                </div>

                <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">API Key</label>
                    <div className="relative">
                        <Key size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                            type={showApiKey ? 'text' : 'password'}
                            value={config.apiKey}
                            onChange={(e) => handleApiKeyChange(e.target.value)}
                            placeholder={config.provider === 'openai' ? t('settings.ai.apiKeyPlaceholderOpenAI') : 'AIza...'}
                            className="w-full pl-9 pr-10 py-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-mono text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                        />
                        <button
                            type="button"
                            onClick={() => setShowApiKey(prev => !prev)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md transition-colors"
                            title={showApiKey ? t('settings.ai.hideApiKey') : t('settings.ai.showApiKey')}
                            aria-label={showApiKey ? t('settings.ai.hideApiKey') : t('settings.ai.showApiKey')}
                        >
                            {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                    </div>
                </div>

                <div ref={modelSectionRef}>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">{t('settings.ai.modelName')}</label>
                    <div className="flex gap-2">
                        <div className="relative flex-1 min-w-0">
                            <input
                                type="text"
                                value={config.model}
                                onChange={(e) => {
                                    onChange('model', e.target.value);
                                    setFetchError('');
                                }}
                                placeholder={config.provider === 'gemini' ? 'gemini-2.5-flash' : t('settings.ai.modelPlaceholder')}
                                className={`w-full pl-4 ${availableModels.length > 0 ? 'pr-9' : 'pr-4'} py-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-medium text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none`}
                            />
                            {availableModels.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setShowModelList(prev => !prev)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-md transition-colors"
                                    title={showModelList ? t('settings.ai.collapseModels') : t('settings.ai.expandModels')}
                                    aria-label={showModelList ? t('settings.ai.collapseModels') : t('settings.ai.expandModels')}
                                >
                                    <ChevronDown size={14} className={`transition-transform duration-150 ${showModelList ? 'rotate-180' : ''}`} />
                                </button>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={handleFetchModels}
                            disabled={fetchingModels}
                            className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-600 dark:hover:bg-blue-900/20 dark:hover:border-blue-700 dark:hover:text-blue-400 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors disabled:opacity-60"
                            title={t('settings.ai.fetchModelsTitle')}
                        >
                            {fetchingModels ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                            <span>{fetchingModels ? t('settings.ai.fetching') : availableModels.length > 0 ? t('settings.ai.refreshModels') : t('settings.ai.fetchModels')}</span>
                        </button>
                    </div>

                    {fetchError && (
                        <p className="mt-1.5 text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
                            <AlertCircle size={13} className="shrink-0" />
                            <span>{fetchError}</span>
                        </p>
                    )}

                    {showModelList && availableModels.length > 0 && (
                        <div className="mt-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg overflow-hidden">
                            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/80">
                                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                                    {t('settings.ai.modelsFetched', { count: availableModels.length })}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setShowModelList(false)}
                                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded transition-colors"
                                    title={t('settings.ai.closeList')}
                                    aria-label={t('settings.ai.closeModelList')}
                                >
                                    <X size={13} />
                                </button>
                            </div>

                            {availableModels.length > 8 && (
                                <div className="p-2 border-b border-slate-100 dark:border-slate-700/70">
                                    <div className="relative">
                                        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                        <input
                                            type="text"
                                            value={modelFilter}
                                            onChange={(e) => setModelFilter(e.target.value)}
                                            placeholder={t('settings.ai.filterPlaceholder')}
                                            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100/70 dark:divide-slate-700/40">
                                {filteredModels.length > 0 ? (
                                    filteredModels.map(model => {
                                        const isSelected = config.model === model;
                                        return (
                                            <button
                                                type="button"
                                                key={model}
                                                onClick={() => {
                                                    onChange('model', model);
                                                    setShowModelList(false);
                                                    setFetchError('');
                                                }}
                                                className={`w-full flex items-center justify-between gap-2 text-left px-3.5 py-2 text-xs font-mono transition-colors ${
                                                    isSelected
                                                        ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 font-semibold'
                                                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70'
                                                }`}
                                            >
                                                <span className="truncate">{model}</span>
                                                {isSelected && <Check size={14} className="shrink-0 text-blue-600 dark:text-blue-400" />}
                                            </button>
                                        );
                                    })
                                ) : (
                                    <div className="px-3.5 py-4 text-center text-xs text-slate-400 dark:text-slate-500">
                                        {t('settings.ai.noMatchingModels', { query: modelFilter })}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            <div className="pt-6 border-t border-slate-100 dark:border-slate-700/50">
                <h4 className="text-sm font-bold text-slate-800 dark:text-white mb-3">{t('settings.ai.batchSection')}</h4>
                {onOpenBatchOrganize && (
                    <button
                        type="button"
                        onClick={onOpenBatchOrganize}
                        className="w-full mb-2 flex items-center justify-center gap-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 hover:border-accent/50 hover:text-accent transition-all text-slate-700 dark:text-slate-200"
                    >
                        <Sparkles size={16} />
                        <span className="text-sm font-medium">{t('settings.ai.batchOrganize')}</span>
                    </button>
                )}
                {isProcessing ? (
                    <div className="bg-slate-50 dark:bg-slate-800/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
                        <div className="flex justify-between items-center mb-2">
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{t('settings.ai.generatingDescriptions', { current: progress.current, total: progress.total })}</span>
                            <button
                                type="button"
                                onClick={() => {
                                    shouldStopRef.current = true;
                                    setIsProcessing(false);
                                }}
                                className="text-red-500 hover:text-red-600 flex items-center gap-1 text-xs font-medium px-2 py-1 hover:bg-red-50 rounded transition-colors"
                            >
                                <PauseCircle size={12} /> {t('common.stop')}
                            </button>
                        </div>
                        <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-blue-500 transition-all duration-300 ease-out"
                                style={{ width: `${(progress.current / progress.total) * 100}%` }}
                            />
                        </div>
                    </div>
                ) : (
                    <button
                        type="button"
                        onClick={handleBulkGenerate}
                        className="w-full group flex items-center justify-center gap-2 p-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 hover:border-purple-400 dark:hover:border-purple-500 hover:bg-purple-50 dark:hover:bg-purple-900/10 transition-all text-slate-600 dark:text-slate-400 hover:text-purple-600 dark:hover:text-purple-400"
                    >
                        <Sparkles size={16} className="group-hover:scale-110 transition-transform" />
                        <span className="text-sm font-medium">{t('settings.ai.autoFillDescriptions')}</span>
                    </button>
                )}
            </div>
        </div>
    );
};

export default AITab;
