import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import NumberFlow, { NumberFlowGroup } from '@number-flow/react';
import { X, Upload, FileText, Check, AlertCircle, FolderInput, ListTree, Database } from 'lucide-react';
import { Category, LinkItem, SearchConfig, AIConfig } from '../../types';
import { parseBookmarks } from '../../services/bookmarkParser';
import { useDialog } from '../ui/DialogProvider';
import { normalizeSafeHttpUrl } from '../../utils/urlSafety';
import { planCategoryImport } from '../../utils/exportData';
import { sanitizeLinkRoutes } from '../../utils/linkRoutes';
import { bookmarkUrlKey } from '../../utils/linkMerge';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

interface ImportModalProps {
    isOpen: boolean;
    onClose: () => void;
    existingLinks: LinkItem[];
    categories: Category[];
    onImport: (newLinks: LinkItem[], newCategories: Category[]) => void;
    onImportSearchConfig?: (searchConfig: SearchConfig) => void;
    onImportAIConfig?: (aiConfig: AIConfig) => void;
    closeOnBackdrop?: boolean;
    initialFile?: File | null;
    onFileConsumed?: () => void;
}

interface ParsedImportLink extends LinkItem {
    folderPath?: string[];
}

interface FolderOption {
    key: string;
    label: string;
    path: string[];
    count: number;
}

const getFolderKey = (path?: string[]) => JSON.stringify(path || []);
const getFolderLabel = (path: string[] | undefined, rootLabel: string) => {
    if (!path || path.length === 0) return rootLabel;
    return path.join(' / ');
};

const resolveDroppedType = (droppedFile: File): 'html' | 'json' | null => {
    const name = droppedFile.name.toLowerCase();
    if (name.endsWith('.html') || name.endsWith('.htm')) return 'html';
    if (name.endsWith('.json')) return 'json';
    return null;
};

const ImportModal: React.FC<ImportModalProps> = ({
    isOpen,
    onClose,
    existingLinks,
    categories,
    onImport,
    onImportSearchConfig,
    onImportAIConfig,
    closeOnBackdrop = true,
    initialFile = null,
    onFileConsumed
}) => {
    const { notify } = useDialog();
    const { t } = useI18n();
    const [step, setStep] = useState<'upload' | 'preview'>('upload');
    const [analyzing, setAnalyzing] = useState(false);
    const lastProcessedFileRef = useRef<File | null>(null);

    // Staging Data
    const [parsedLinks, setParsedLinks] = useState<ParsedImportLink[]>([]);
    const [parsedCategories, setParsedCategories] = useState<Category[]>([]);
    const [includeSearch, setIncludeSearch] = useState(false);
    const [includeAI, setIncludeAI] = useState(false);
    const [parsedSearchConfig, setParsedSearchConfig] = useState<SearchConfig | null>(null);
    const [parsedAIConfig, setParsedAIConfig] = useState<AIConfig | null>(null);

    // Options
    const [importMode, setImportMode] = useState<'original' | 'merge'>('original');
    const [targetCategoryId, setTargetCategoryId] = useState<string>(categories[0]?.id || 'common');
    const [importType, setImportType] = useState<'html' | 'json'>('html');
    const [selectedFolderKeys, setSelectedFolderKeys] = useState<Set<string>>(new Set());

    const handleCloseRef = useRef<() => void>(() => {});
    const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, () => {
        handleCloseRef.current();
    });

    const folderOptions = useMemo<FolderOption[]>(() => {
        if (importType !== 'html') return [];
        const folderMap = new Map<string, { path: string[]; count: number }>();
        parsedLinks.forEach(link => {
            const path = link.folderPath || [];
            const key = getFolderKey(path);
            const existing = folderMap.get(key);
            if (existing) {
                existing.count += 1;
            } else {
                folderMap.set(key, { path, count: 1 });
            }
        });
        return Array.from(folderMap.entries())
            .map(([key, value]) => ({
                key,
                label: getFolderLabel(value.path, t('importModal.rootFolder')),
                path: value.path,
                count: value.count
            }))
            .sort((a, b) => a.label.localeCompare(b.label));
    }, [importType, parsedLinks, t]);

    useEffect(() => {
        if (importType !== 'html' || step !== 'preview') return;
        if (folderOptions.length === 0) return;
        setSelectedFolderKeys(prev => {
            if (prev.size > 0) return prev;
            return new Set(folderOptions.map(option => option.key));
        });
    }, [folderOptions, importType, step]);

    const selectedLinks = useMemo(() => {
        if (importType !== 'html') return parsedLinks;
        if (folderOptions.length === 0) return parsedLinks;
        if (selectedFolderKeys.size === 0) return [];
        return parsedLinks.filter(link => selectedFolderKeys.has(getFolderKey(link.folderPath)));
    }, [folderOptions.length, importType, parsedLinks, selectedFolderKeys]);

    const uniqueNewLinks = useMemo(() => {
        const seen = new Set(existingLinks.map(link => bookmarkUrlKey(link.url)));
        return selectedLinks.filter(link => {
            const key = bookmarkUrlKey(link.url);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }, [existingLinks, selectedLinks]);

    const duplicateCount = selectedLinks.length - uniqueNewLinks.length;

    const selectedCategoryIds = useMemo(() => {
        return new Set(uniqueNewLinks.map(link => link.categoryId));
    }, [uniqueNewLinks]);

    const filteredCategories = useMemo(() => {
        if (importType !== 'html') return parsedCategories;
        return parsedCategories.filter(category => selectedCategoryIds.has(category.id));
    }, [importType, parsedCategories, selectedCategoryIds]);

    const newLinksCount = uniqueNewLinks.length;
    const existingCategoryNames = useMemo(
        () => new Set(categories.map(category => category.name)),
        [categories]
    );
    const newCategoriesCount = useMemo(() => {
        return filteredCategories.filter(category => !existingCategoryNames.has(category.name)).length;
    }, [existingCategoryNames, filteredCategories]);

    const allFoldersSelected = folderOptions.length > 0 && selectedFolderKeys.size === folderOptions.length;
    const isFolderSelectionEmpty = importType === 'html'
        && folderOptions.length > 0
        && selectedFolderKeys.size === 0;

    const toggleFolderSelection = (key: string) => {
        setSelectedFolderKeys(prev => {
            const next = new Set(prev);
            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }
            return next;
        });
    };

    const toggleAllFolders = () => {
        setSelectedFolderKeys(prev => {
            if (folderOptions.length === 0) return prev;
            if (prev.size === folderOptions.length) {
                return new Set();
            }
            return new Set(folderOptions.map(option => option.key));
        });
    };

    // Parse JSON backup file
    const parseJsonBackup = async (file: File): Promise<{ links: ParsedImportLink[]; categories: Category[]; searchConfig?: SearchConfig; aiConfig?: AIConfig }> => {
        const text = await file.text();
        const data = JSON.parse(text);

        // Validate the structure
        if (!data.links || !Array.isArray(data.links) || !data.categories || !Array.isArray(data.categories)) {
            throw new Error('Invalid backup file format');
        }

        const ids = new Set<string>();
        for (const category of data.categories) {
            if (typeof category?.id !== 'string' || !category.id.trim() || ids.has(category.id)
                || typeof category.name !== 'string' || !category.name.trim()) {
                throw new Error('Invalid or duplicate category');
            }
            ids.add(category.id);
        }
        const sanitizedLinks = (data.links as ParsedImportLink[]).reduce<ParsedImportLink[]>((acc, item) => {
            const safeUrl = normalizeSafeHttpUrl(item?.url);
            if (!safeUrl) return acc;
            const routes = sanitizeLinkRoutes(item?.routes);
            acc.push({
                ...item,
                url: safeUrl,
                ...(routes ? { routes } : { routes: undefined })
            });
            return acc;
        }, []);

        return {
            links: sanitizedLinks,
            categories: data.categories,
            searchConfig: data.searchConfig,
            aiConfig: data.aiConfig
        };
    };

    const resetState = () => {
        setStep('upload');
        setParsedLinks([]);
        setParsedCategories([]);
        setParsedSearchConfig(null);
        setParsedAIConfig(null);
        setImportType('html');
        setSelectedFolderKeys(new Set());
        lastProcessedFileRef.current = null;
    };

    const handleClose = () => {
        resetState();
        onClose();
    };
    handleCloseRef.current = handleClose;

    const processFile = useCallback(async (selectedFile: File, type: 'html' | 'json') => {
        lastProcessedFileRef.current = selectedFile;
        setAnalyzing(true);
        setImportType(type);

        try {
            let result: { links: ParsedImportLink[]; categories: Category[]; searchConfig?: SearchConfig; aiConfig?: AIConfig };

            if (type === 'html') {
                result = await parseBookmarks(selectedFile);
            } else {
                result = await parseJsonBackup(selectedFile);
            }

            setIncludeSearch(false);
            setIncludeAI(false);
            setParsedLinks(result.links);
            setParsedCategories(result.categories);
            setParsedSearchConfig(result.searchConfig || null);
            setParsedAIConfig(result.aiConfig || null);
            setSelectedFolderKeys(new Set());

            setStep('preview');
        } catch (error) {
            const errorMessage = type === 'html'
                ? t('importModal.parseHtmlFailed')
                : t('importModal.parseJsonFailed');
            notify(errorMessage, 'error');
            console.error(error);
        } finally {
            setAnalyzing(false);
        }
    }, [notify, t]);

    const handleDroppedFile = useCallback((droppedFile: File | undefined | null) => {
        if (!droppedFile) return;
        const type = resolveDroppedType(droppedFile);
        if (!type) {
            notify(t('importModal.unsupportedDropped'), 'warning');
            return;
        }
        void processFile(droppedFile, type);
    }, [notify, processFile, t]);

    // Modal-wide dropzone (accepts both HTML bookmarks and JSON backups)
    const modalDropzone = useDropzone({
        noClick: true,
        noKeyboard: true,
        multiple: false,
        disabled: analyzing,
        onDragEnter: undefined,
        onDragOver: undefined,
        onDragLeave: undefined,
        onDrop: (acceptedFiles) => {
            handleDroppedFile(acceptedFiles[0]);
        }
    });

    // Dedicated HTML dropzone card
    const htmlDropzone = useDropzone({
        accept: {
            'text/html': ['.html', '.htm']
        },
        multiple: false,
        noDragEventsBubbling: true,
        disabled: analyzing,
        onDragEnter: undefined,
        onDragOver: undefined,
        onDragLeave: undefined,
        onDropAccepted: (files) => {
            if (files[0]) void processFile(files[0], 'html');
        },
        onDropRejected: () => {
            notify(t('importModal.unsupportedDropped'), 'warning');
        }
    });

    // Dedicated JSON dropzone card
    const jsonDropzone = useDropzone({
        accept: {
            'application/json': ['.json']
        },
        multiple: false,
        noDragEventsBubbling: true,
        disabled: analyzing,
        onDragEnter: undefined,
        onDragOver: undefined,
        onDragLeave: undefined,
        onDropAccepted: (files) => {
            if (files[0]) void processFile(files[0], 'json');
        },
        onDropRejected: () => {
            notify(t('importModal.unsupportedDropped'), 'warning');
        }
    });

    useEffect(() => {
        if (!isOpen || !initialFile) return;
        if (lastProcessedFileRef.current === initialFile) return;
        const type = resolveDroppedType(initialFile);
        if (!type) {
            notify(t('importModal.unsupportedImport'), 'warning');
        } else {
            void processFile(initialFile, type);
        }
        onFileConsumed?.();
    }, [isOpen, initialFile, notify, onFileConsumed, processFile, t]);

    if (!isOpen) return null;

    const executeImport = () => {
        const linksToImport = uniqueNewLinks.map(({ folderPath, ...link }) => link);
        let finalLinks = [...linksToImport];
        let finalCategories: Category[] = [];

        if (importMode === 'merge') {
            // Flatten all new links to the target category
            finalLinks = finalLinks.map(link => ({
                ...link,
                categoryId: targetCategoryId
            }));
            // In merge mode, we do NOT add new categories from the file
            finalCategories = [];
        } else {
            // 保持原目录结构：支持保留二级父子分类并在同名同父级下智能合并去重
            const { categoriesToAdd, remappedLinks } = planCategoryImport(categories, filteredCategories, finalLinks);
            finalLinks = remappedLinks;
            finalCategories = categoriesToAdd;
        }

        onImport(finalLinks, finalCategories);

        // Import search config if available
        if (includeSearch && parsedSearchConfig && onImportSearchConfig) {
            onImportSearchConfig(parsedSearchConfig);
        }

        // Import AI config if available
        if (includeAI && parsedAIConfig && onImportAIConfig) {
            onImportAIConfig({
                provider: 'openai', baseUrl: parsedAIConfig.baseUrl, model: parsedAIConfig.model,
                apiKey: '', keepApiKeyLocal: true
            });
        }

        handleClose();
    };

    const modalDropProps = modalDropzone.getRootProps();
    const isAnyDragActive = modalDropzone.isDragActive || htmlDropzone.isDragActive || jsonDropzone.isDragActive;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={closeOnBackdrop ? handleClose : undefined}
        >
            <div
                ref={dialogRef}
                role="dialog"
                aria-modal="true"
                aria-label={t('importModal.dialogLabel')}
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                className={`relative bg-white dark:bg-slate-800 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden border transition-colors outline-none ${
                    isAnyDragActive ? 'border-accent ring-2 ring-accent/30' : 'border-slate-200 dark:border-slate-700'
                }`}
            >
                <div {...modalDropProps}>
                <input {...modalDropzone.getInputProps()} />

                {modalDropzone.isDragActive && !htmlDropzone.isDragActive && !jsonDropzone.isDragActive && (
                    <div className="absolute inset-0 z-20 bg-white/85 dark:bg-slate-800/85 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-accent pointer-events-none">
                        <Upload size={28} />
                        <span className="text-sm font-semibold">{t('importModal.dropOverlay')}</span>
                    </div>
                )}

                {/* Header */}
                <div className="modal-heading flex justify-between items-center p-4 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
                    <h3 className="text-lg font-semibold dark:text-white flex items-center gap-2">
                        <Upload size={20} className="text-accent" /> {t('importModal.title')}
                    </h3>
                    <button onClick={handleClose} aria-label={t('importModal.close')} className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full transition-colors">
                        <X className="w-5 h-5 dark:text-slate-400" />
                    </button>
                </div>

                {/* Content */}
                <div className="p-6">

                    {step === 'upload' && (
                        <div className="space-y-4">
                            {/* HTML Import Dropzone */}
                            <div
                                {...htmlDropzone.getRootProps()}
                                className={`flex flex-col items-center justify-center space-y-4 py-8 border-2 border-dashed rounded-xl transition-colors cursor-pointer ${
                                    htmlDropzone.isDragReject
                                        ? 'border-red-400 bg-red-50/70 dark:bg-red-900/20'
                                        : htmlDropzone.isDragAccept
                                            ? 'border-accent bg-accent/10 dark:bg-accent/20'
                                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                            >
                                <input {...htmlDropzone.getInputProps()} />

                                {analyzing && importType === 'html' ? (
                                    <div className="flex flex-col items-center">
                                        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-accent mb-2"></div>
                                        <span className="text-slate-500">{t('importModal.analyzingBookmarks')}</span>
                                    </div>
                                ) : (
                                    <>
                                        <div className="p-4 bg-accent/10 dark:bg-accent/20 rounded-full text-accent dark:text-accent">
                                            <FileText size={32} />
                                        </div>
                                        <div className="text-center">
                                            <p className="text-sm font-medium dark:text-white">{t('importModal.chooseHtml')}</p>
                                            <p className="text-xs text-slate-500 mt-1">{t('importModal.chooseHtmlHint')}</p>
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* JSON Import Dropzone */}
                            <div
                                {...jsonDropzone.getRootProps()}
                                className={`flex flex-col items-center justify-center space-y-4 py-8 border-2 border-dashed rounded-xl transition-colors cursor-pointer ${
                                    jsonDropzone.isDragReject
                                        ? 'border-red-400 bg-red-50/70 dark:bg-red-900/20'
                                        : jsonDropzone.isDragAccept
                                            ? 'border-green-500 bg-green-50/70 dark:bg-green-900/20'
                                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100 dark:hover:bg-slate-700'
                                }`}
                            >
                                <input {...jsonDropzone.getInputProps()} />

                                {analyzing && importType === 'json' ? (
                                    <div className="flex flex-col items-center">
                                        <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-green-500 mb-2"></div>
                                        <span className="text-slate-500">{t('importModal.analyzingBackup')}</span>
                                    </div>
                                ) : (
                                    <>
                                        <div className="p-4 bg-green-100 dark:bg-green-900/30 rounded-full text-green-600 dark:text-green-400">
                                            <Database size={32} />
                                        </div>
                                        <div className="text-center">
                                            <p className="text-sm font-medium dark:text-white">{t('importModal.chooseJson')}</p>
                                            <p className="text-xs text-slate-500 mt-1">{t('importModal.chooseJsonHint')}</p>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    )}

                    {step === 'preview' && (
                        <div className="space-y-6">
                            {/* Stats */}
                            <NumberFlowGroup>
                                <div className="grid grid-cols-3 gap-2">
                                    <div className="p-3 bg-green-50 dark:bg-green-900/20 rounded-lg text-center border border-green-100 dark:border-green-900/30">
                                        <NumberFlow value={newLinksCount} className="text-xl font-bold text-green-600 dark:text-green-400" />
                                        <div className="text-xs text-green-700 dark:text-green-500">{t('importModal.statNewLinks')}</div>
                                    </div>
                                    <div className="p-3 bg-slate-50 dark:bg-slate-700/50 rounded-lg text-center border border-slate-200 dark:border-slate-600">
                                        <NumberFlow value={duplicateCount} className="text-xl font-bold text-slate-600 dark:text-slate-400" />
                                        <div className="text-xs text-slate-500">{t('importModal.statDuplicates')}</div>
                                    </div>
                                    <div className="p-3 bg-purple-50 dark:bg-purple-900/20 rounded-lg text-center border border-purple-100 dark:border-purple-900/30">
                                        <NumberFlow value={importMode === 'original' ? newCategoriesCount : 0} className="text-xl font-bold text-purple-600 dark:text-purple-400" />
                                        <div className="text-xs text-purple-700 dark:text-purple-500">{t('importModal.statNewCategories')}</div>
                                    </div>
                                </div>
                            </NumberFlowGroup>

                            {newLinksCount > 0 && (parsedAIConfig || parsedSearchConfig) && (
                                <fieldset className="space-y-2 text-sm dark:text-slate-200">
                                    {parsedSearchConfig && <label className="flex items-center gap-2">
                                        <input type="checkbox" checked={includeSearch} onChange={e => setIncludeSearch(e.target.checked)} />
                                        {t('importModal.includeSearch')}
                                    </label>}
                                    {parsedAIConfig && <label className="flex items-center gap-2 break-all">
                                        <input type="checkbox" checked={includeAI} onChange={e => setIncludeAI(e.target.checked)} />
                                        {t('importModal.includeAI')} {String(parsedAIConfig.baseUrl || '')}
                                    </label>}
                                </fieldset>
                            )}
                            {newLinksCount === 0 && (
                                <div className="flex items-center gap-2 p-3 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 rounded-lg text-sm">
                                    <AlertCircle size={16} />
                                    <span>
                                        {isFolderSelectionEmpty
                                            ? t('importModal.noFolderSelected')
                                            : (selectedLinks.length === 0
                                                ? t('importModal.noImportableLinks')
                                                : t('importModal.allLinksExist'))}
                                    </span>
                                </div>
                            )}

                            {newLinksCount === 0 && duplicateCount > 0 && (
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                    {t('importModal.duplicateHint')}
                                </div>
                            )}

                            {newLinksCount > 0 && (
                                <div className="space-y-3">
                                    <label className="text-sm font-medium dark:text-slate-300">{t('importModal.importMode')}</label>

                                    <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${importMode === 'original' ? 'border-accent bg-accent/10 dark:bg-accent/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                        <input type="radio" name="mode" className="mt-1" checked={importMode === 'original'} onChange={() => setImportMode('original')} />
                                        <div>
                                            <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                                <ListTree size={16} /> {t('importModal.modeOriginal')}
                                            </div>
                                            <p className="text-xs text-slate-500 mt-1">{t('importModal.modeOriginalHint')}</p>
                                        </div>
                                    </label>

                                    <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${importMode === 'merge' ? 'border-accent bg-accent/10 dark:bg-accent/20' : 'border-slate-200 dark:border-slate-700'}`}>
                                        <input type="radio" name="mode" className="mt-1" checked={importMode === 'merge'} onChange={() => setImportMode('merge')} />
                                        <div className="w-full">
                                            <div className="flex items-center gap-2 font-medium text-sm dark:text-white">
                                                <FolderInput size={16} /> {t('importModal.modeMerge')}
                                            </div>
                                            <div className="mt-2">
                                                <select
                                                    value={targetCategoryId}
                                                    onChange={(e) => setTargetCategoryId(e.target.value)}
                                                    disabled={importMode !== 'merge'}
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="w-full text-sm p-2 rounded border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white outline-none"
                                                >
                                                    {categories.map(c => (
                                                        <option key={c.id} value={c.id}>{c.name}</option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                    </label>
                                </div>
                            )}

                            {importType === 'html' && folderOptions.length > 0 && (
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between">
                                        <label className="text-sm font-medium dark:text-slate-300">{t('importModal.selectFolders')}</label>
                                        <button
                                            type="button"
                                            onClick={toggleAllFolders}
                                            className="text-xs text-slate-500 hover:text-accent transition-colors"
                                        >
                                            {allFoldersSelected ? t('importModal.deselectAll') : t('importModal.selectAll')}
                                        </button>
                                    </div>
                                    <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-700/50">
                                        {folderOptions.map(option => (
                                            <label
                                                key={option.key}
                                                className="flex items-center justify-between px-3 py-2 text-sm cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60"
                                            >
                                                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                                                    <input
                                                        type="checkbox"
                                                        checked={selectedFolderKeys.has(option.key)}
                                                        onChange={() => toggleFolderSelection(option.key)}
                                                        className="rounded border-slate-300 text-accent focus:ring-accent/40"
                                                    />
                                                    <span className="truncate">{option.label}</span>
                                                </span>
                                                <span className="text-xs text-slate-400">{option.count}</span>
                                            </label>
                                        ))}
                                    </div>
                                    {selectedFolderKeys.size === 0 && (
                                        <div className="text-xs text-amber-600 dark:text-amber-400">
                                            {t('importModal.chooseAtLeastOneFolder')}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div className="p-4 border-t border-slate-200 dark:border-slate-700 flex justify-end gap-3 bg-slate-50 dark:bg-slate-800/50">
                    {step === 'upload' ? (
                        <button onClick={handleClose} className="px-4 py-2 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors">{t('common.cancel')}</button>
                    ) : (
                        <>
                            <button onClick={resetState} className="px-4 py-2 text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors">{t('importModal.reselect')}</button>
                            <button
                                onClick={executeImport}
                                disabled={newLinksCount === 0}
                                className="px-4 py-2 text-sm bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors flex items-center gap-2 font-medium"
                            >
                                <Check size={16} /> {t('importModal.confirmImport', { count: newLinksCount })}
                            </button>
                        </>
                    )}
                </div>
                </div>

            </div>
        </div>
    );
};

export default ImportModal;
