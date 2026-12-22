import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import {
  X,
  Sparkles,
  Loader2,
  Pin,
  Wand2,
  Trash2,
  Upload,
  EyeOff,
  Globe,
  Scissors,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Info,
  FileText,
  Network,
  Plus,
  Shapes,
  Star,
  Tags,
  ListPlus
} from 'lucide-react';
import { LinkItem, LinkRoute, Category, AIConfig, CustomIconItem, CustomIconLibrarySource } from '../../types';
import { generateLinkDescription, suggestCategory, isAIConfigReady } from '../../services/geminiService';
import { canAddCustomIcon, resolveCustomIconInputUrl } from '../../services/iconLibraryService';
import { fetchSiteMetadata, SiteIconCandidate } from '../../services/siteMetaService';

const IconLibraryBrowser = lazy(() => import('../ui/IconLibraryBrowser'));
import { useDialog } from '../ui/DialogProvider';
import { generateId } from '../../utils/id';
import { getIconToneStyle, normalizeHexColor } from '../../utils/iconTone';
import { flattenCategoryTree } from '../../utils/categoryTree';
import { buildFaviconProxyUrl, isCorsSafeIconUrl, isFaviconServiceUrl, resolveIconUrl } from '../../utils/iconUrl';
import {
  DEFAULT_ROUTE_PRESETS,
  MAX_LINK_ROUTES,
  sanitizeLinkRoutes
} from '../../utils/linkRoutes';
import { normalizeSafeHttpUrl } from '../../utils/urlSafety';
import {
  extractRootOriginUrl,
  findDuplicateLinks,
  MAX_LINK_NOTE_LENGTH,
  normalizeLinkNote
} from '../../utils/linkHelpers';
import { DarkIconTreatment, detectImageDarkTreatment } from '../../utils/darkIconDetect';
import { FAVICON_CACHE_KEY } from '../../utils/constants';
import { compressIconFile, formatByteSize } from '../../utils/imageCompress';
import { safeGetJsonStorage, safeSetJsonStorage } from '../../utils/storage';
import { normalizeTags } from '../../utils/tags';
import { extractUrlsFromText } from '../../utils/batchUrls';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';
import BatchPastePanel from './link/BatchPastePanel';

interface LinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (link: Omit<LinkItem, 'id' | 'createdAt'>) => void;
  onBatchAdd?: (links: Array<Omit<LinkItem, 'id' | 'createdAt'>>) => void;
  onDelete?: (id: string) => void;
  categories: Category[];
  existingLinks?: LinkItem[];
  initialData?: LinkItem;
  aiConfig: AIConfig;
  defaultCategoryId?: string;
  closeOnBackdrop?: boolean;
  showTags?: boolean;
  customIcons?: CustomIconItem[];
  customIconLibraries?: CustomIconLibrarySource[];
  disabledBuiltinIconLibraries?: string[];
  onUpdateCustomIcons?: (next: CustomIconItem[]) => void;
  onUpdateCustomIconLibraries?: (next: CustomIconLibrarySource[]) => void;
  readOnly?: boolean;
}

const EMPTY_CUSTOM_ICONS: CustomIconItem[] = [];
const EMPTY_CUSTOM_LIBRARIES: CustomIconLibrarySource[] = [];
const EMPTY_DISABLED_LIBRARIES: string[] = [];

const isLocalOrPrivateHostForAutoMeta = (safeUrl: string): boolean => {
  try {
    const host = new URL(safeUrl).hostname.toLowerCase();
    if (!host || !host.includes('.')) return true;
    if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0') return true;
    if (host.endsWith('.local') || host.endsWith('.lan') || host.endsWith('.internal')) return true;
    if (/^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
    return false;
  } catch {
    return true;
  }
};

const LinkModal: React.FC<LinkModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onBatchAdd,
  onDelete,
  categories,
  existingLinks,
  initialData,
  aiConfig,
  defaultCategoryId,
  closeOnBackdrop = true,
  showTags = true,
  customIcons = EMPTY_CUSTOM_ICONS,
  customIconLibraries = EMPTY_CUSTOM_LIBRARIES,
  disabledBuiltinIconLibraries = EMPTY_DISABLED_LIBRARIES,
  onUpdateCustomIcons,
  onUpdateCustomIconLibraries,
  readOnly = false
}) => {
  const { t } = useI18n();
  const isEditRecord = Boolean(initialData?.id);
  const existingLinkList: LinkItem[] = existingLinks ?? [];

  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [routes, setRoutes] = useState<LinkRoute[]>([]);
  const [showRoutesEditor, setShowRoutesEditor] = useState(false);
  const [description, setDescription] = useState('');
  const [note, setNote] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || 'common');
  const [pinned, setPinned] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [icon, setIcon] = useState('');
  const [iconTone, setIconTone] = useState('');
  const [iconToneInput, setIconToneInput] = useState('');
  const [previewTreatment, setPreviewTreatment] = useState<DarkIconTreatment>('normal');

  const [isGenerating, setIsGenerating] = useState(false);
  const [isFetchingIcon, setIsFetchingIcon] = useState(false);
  const [isFetchingMeta, setIsFetchingMeta] = useState(false);
  const [autoFetchIcon, setAutoFetchIcon] = useState(true);
  const [batchMode, setBatchMode] = useState(false);
  const [showSuccessMessage, setShowSuccessMessage] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);

  const [showIconLibraryPanel, setShowIconLibraryPanel] = useState(false);
  const [showBatchPanel, setShowBatchPanel] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [batchFetched, setBatchFetched] = useState<Record<string, { title: string; icon: string; status: 'idle' | 'fetching' | 'done' | 'error' }>>({});
  const [batchTitles, setBatchTitles] = useState<Record<string, string>>({});
  const [isBatchFetching, setIsBatchFetching] = useState(false);

  const [iconCandidates, setIconCandidates] = useState<SiteIconCandidate[]>([]);
  const [failedCandidateUrls, setFailedCandidateUrls] = useState<Set<string>>(() => new Set());
  const [fetchedMeta, setFetchedMeta] = useState<{ title: string; description: string } | null>(null);
  const [suggestedTitle, setSuggestedTitle] = useState('');
  const [metaNotice, setMetaNotice] = useState<{ text: string; tone: 'info' | 'warning' } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef(title);
  const iconRef = useRef(icon);
  const metaRequestIdRef = useRef(0);
  const lastAutoFetchedUrlRef = useRef('');
  titleRef.current = title;
  iconRef.current = icon;

  const { notify } = useDialog();

  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, onClose);

  const batchUrls = useMemo(() => (
    showBatchPanel && !isEditRecord
      ? extractUrlsFromText(batchText, existingLinkList.map(link => link.url))
      : []
  ), [showBatchPanel, isEditRecord, batchText, existingLinkList]);

  const resolvedPreviewIcon = useMemo(() => resolveIconUrl(icon), [icon]);
  const enablePreviewCors = resolvedPreviewIcon.startsWith('https://') && isCorsSafeIconUrl(resolvedPreviewIcon);
  const rootOriginUrl = useMemo(() => extractRootOriginUrl(url), [url]);
  const duplicateInfo = useMemo(
    () => findDuplicateLinks(url, existingLinkList, initialData?.id),
    [url, existingLinkList, initialData?.id]
  );

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((cat) => map.set(cat.id, cat.name));
    return map;
  }, [categories]);

  const visibleCandidates = useMemo(
    () => iconCandidates.filter((item) => !failedCandidateUrls.has(item.url)),
    [iconCandidates, failedCandidateUrls]
  );

  useEffect(() => {
    setPreviewTreatment('normal');
  }, [resolvedPreviewIcon]);

  // 当模态框关闭时，重置批量模式与临时状态
  useEffect(() => {
    if (!isOpen) {
      metaRequestIdRef.current += 1;
      lastAutoFetchedUrlRef.current = '';
      setBatchMode(false);
      setShowSuccessMessage(false);
      setIsFetchingMeta(false);
      setIconCandidates([]);
      setFailedCandidateUrls(new Set());
      setFetchedMeta(null);
      setSuggestedTitle('');
      setMetaNotice(null);
      setShowIconLibraryPanel(false);
      setShowBatchPanel(false);
      setBatchText('');
      setBatchFetched({});
      setBatchTitles({});
      setIsBatchFetching(false);
    }
  }, [isOpen]);

  // 成功提示1秒后自动消失
  useEffect(() => {
    if (showSuccessMessage) {
      const timer = setTimeout(() => {
        setShowSuccessMessage(false);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [showSuccessMessage]);

  useEffect(() => {
    if (isOpen) {
      metaRequestIdRef.current += 1;
      lastAutoFetchedUrlRef.current = '';
      setIconCandidates([]);
      setFailedCandidateUrls(new Set());
      setFetchedMeta(null);
      setSuggestedTitle('');
      setMetaNotice(null);

      if (initialData) {
        setTitle(initialData.title || '');
        setUrl(initialData.url || '');
        const initialRoutes = initialData.routes ? initialData.routes.map((r) => ({ ...r })) : [];
        setRoutes(initialRoutes);
        setShowRoutesEditor(initialRoutes.length > 0);
        setDescription(initialData.description || '');
        setNote(initialData.note || '');
        setTagsText(Array.isArray(initialData.tags) ? initialData.tags.join(', ') : '');
        const fallbackCategory = defaultCategoryId && categories.find(cat => cat.id === defaultCategoryId)
          ? defaultCategoryId
          : (categories[0]?.id || 'common');
        setCategoryId(initialData.categoryId || fallbackCategory);
        setPinned(initialData.pinned || false);
        setHidden(initialData.hidden || false);
        setIcon(initialData.icon || '');
        setIconTone(initialData.iconTone || '');
        setIconToneInput(initialData.iconTone || '');
        setShowMoreOptions(Boolean(initialData.note || initialData.iconTone));
      } else {
        setTitle('');
        setUrl('');
        setRoutes([]);
        setShowRoutesEditor(false);
        setDescription('');
        setNote('');
        setTagsText('');
        const defaultCategory = defaultCategoryId && categories.find(cat => cat.id === defaultCategoryId);
        setCategoryId(defaultCategory ? defaultCategoryId : (categories[0]?.id || 'common'));
        setPinned(false);
        setHidden(false);
        setIcon('');
        setIconTone('');
        setIconToneInput('');
        setShowMoreOptions(false);
      }
    }
  }, [isOpen, initialData, categories, defaultCategoryId]);

  const runSiteMetaFetch = async (targetRawUrl: string, isManual: boolean) => {
    const safeUrl = normalizeSafeHttpUrl(targetRawUrl);
    if (!safeUrl) {
      if (isManual) {
        notify(t('siteMeta.invalidUrl'), 'warning');
      }
      return;
    }

    const requestId = ++metaRequestIdRef.current;
    if (!isManual) {
      lastAutoFetchedUrlRef.current = safeUrl;
    } else {
      setMetaNotice(null);
    }
    setIsFetchingMeta(true);

    try {
      const result = await fetchSiteMetadata(safeUrl);
      if (requestId !== metaRequestIdRef.current) return;

      if (result.icons.length > 0) {
        setIconCandidates(result.icons);
        setFailedCandidateUrls(new Set());
        if (!iconRef.current.trim()) {
          setIcon(result.icons[0].url);
        }
      }

      if (result.ok) {
        setFetchedMeta({ title: result.title, description: result.description });

        if (result.title) {
          const currentTitle = titleRef.current.trim();
          if (!currentTitle) {
            setTitle(result.title);
            setSuggestedTitle('');
          } else if (isManual && result.title !== currentTitle) {
            setSuggestedTitle(result.title);
          }
        }

        if (isManual && !result.title && !result.description) {
          setMetaNotice({
            text: t('linkModal.metaNoTitleDesc'),
            tone: 'info'
          });
        }
      } else if (isManual) {
        setMetaNotice({
          text: result.error || t('siteMeta.fetchFailed'),
          tone: 'warning'
        });
      }
    } finally {
      if (requestId === metaRequestIdRef.current) {
        setIsFetchingMeta(false);
      }
    }
  };

  // 当URL变化且启用自动获取图标时，自动获取默认图标；新增模式下若标题为空则静默抓取网页元数据
  useEffect(() => {
    if (!isOpen || !url || isEditRecord) return;

    const iconTimer = autoFetchIcon
      ? setTimeout(() => {
          handleFetchIcon();
        }, 500)
      : null;

    const safeUrl = normalizeSafeHttpUrl(url);
    const shouldAutoMeta = Boolean(
      safeUrl
      && !isLocalOrPrivateHostForAutoMeta(safeUrl)
      && !titleRef.current.trim()
      && lastAutoFetchedUrlRef.current !== safeUrl
    );

    const metaTimer = shouldAutoMeta
      ? setTimeout(() => {
          void runSiteMetaFetch(safeUrl!, false);
        }, 650)
      : null;

    return () => {
      if (iconTimer) clearTimeout(iconTimer);
      if (metaTimer) clearTimeout(metaTimer);
    };
  }, [url, autoFetchIcon, isEditRecord, isOpen]);

  const handleDelete = () => {
    if (!initialData?.id || !onDelete) return;
    onDelete(initialData.id);
    onClose();
  };

  const cacheCustomIcon = (targetUrl: string, iconUrl: string) => {
    const safeUrl = normalizeSafeHttpUrl(targetUrl);
    if (!safeUrl) return;
    try {
      const domain = new URL(safeUrl).hostname;
      const cache = safeGetJsonStorage<Record<string, string>>(FAVICON_CACHE_KEY, {});
      cache[domain] = iconUrl;
      safeSetJsonStorage(FAVICON_CACHE_KEY, cache);
    } catch {
      // Failed to cache custom icon - silently ignore
    }
  };

  const suggestedIconQuery = useMemo(() => {
    const titleWord = title.trim().split(/[\s\-_|/:]+/)[0] || '';
    if (titleWord) return titleWord;
    const safe = normalizeSafeHttpUrl(url);
    if (!safe) return '';
    try {
      const parts = new URL(safe).hostname.split('.').filter(Boolean);
      const hostWord = parts.length >= 2 && parts[0] === 'www' ? parts[1] : (parts[0] || '');
      return hostWord && !/^\d+$/.test(hostWord) ? hostWord : '';
    } catch {
      return '';
    }
  }, [title, url]);

  const favoriteCandidateUrl = useMemo(
    () => resolveCustomIconInputUrl(icon) || resolveCustomIconInputUrl(resolvedPreviewIcon),
    [icon, resolvedPreviewIcon]
  );

  const isCurrentIconFavorited = useMemo(
    () => Boolean(favoriteCandidateUrl && customIcons.some((item) => item.url === favoriteCandidateUrl)),
    [favoriteCandidateUrl, customIcons]
  );

  const handleToggleFavoriteCurrentIcon = () => {
    if (readOnly || !onUpdateCustomIcons || !favoriteCandidateUrl) return;
    if (isCurrentIconFavorited) {
      onUpdateCustomIcons(customIcons.filter((item) => item.url !== favoriteCandidateUrl));
      notify(t('linkModal.removedFromMyIcons'), 'info');
      return;
    }
    const check = canAddCustomIcon(customIcons, favoriteCandidateUrl);
    if (!check.ok) {
      notify(check.error || t('linkModal.cannotFavoriteIcon'), 'warning');
      return;
    }
    const itemName = (title.trim() || t('linkModal.defaultIconName')).slice(0, 48);
    onUpdateCustomIcons([
      {
        id: generateId(),
        name: itemName,
        url: favoriteCandidateUrl,
        createdAt: Date.now()
      },
      ...customIcons
    ]);
    notify(t('linkModal.favoritedIcon', { name: itemName }), 'success');
  };

  const handleAddRouteRow = (presetName = '') => {
    if (routes.length >= MAX_LINK_ROUTES) {
      notify(t('linkModal.maxRoutes', { max: MAX_LINK_ROUTES }), 'warning');
      return;
    }
    setShowRoutesEditor(true);
    setRoutes((prev) => [
      ...prev,
      { id: generateId(), name: presetName, url: '' }
    ]);
  };

  const handleUpdateRouteRow = (routeId: string, field: 'name' | 'url', value: string) => {
    setRoutes((prev) => prev.map((r) => (r.id === routeId ? { ...r, [field]: value } : r)));
  };

  const handleRemoveRouteRow = (routeId: string) => {
    setRoutes((prev) => prev.filter((r) => r.id !== routeId));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    if (!title.trim() || !url.trim()) return;

    const finalUrl = normalizeSafeHttpUrl(url);
    if (!finalUrl) {
      notify(t('siteMeta.invalidUrl'), 'warning');
      return;
    }

    for (const r of routes) {
      const hasName = Boolean(r.name.trim());
      const hasUrl = Boolean(r.url.trim());
      if (hasName !== hasUrl) {
        notify(t('linkModal.routePairRequired'), 'warning');
        return;
      }
      if (hasUrl && !normalizeSafeHttpUrl(r.url)) {
        notify(t('linkModal.routeInvalidUrl', { name: r.name }), 'warning');
        return;
      }
    }
    const cleanedRoutes = sanitizeLinkRoutes(routes);
    const resolvedSavedIcon = resolveCustomIconInputUrl(icon) || icon;

    onSave({
      id: initialData?.id || '',
      title: title.trim(),
      url: finalUrl,
      routes: cleanedRoutes,
      icon: resolvedSavedIcon,
      iconTone: iconTone || undefined,
      description,
      note: normalizeLinkNote(note),
      tags: normalizeTags(tagsText).length > 0 ? normalizeTags(tagsText) : undefined,
      categoryId,
      pinned,
      hidden
    } as Omit<LinkItem, 'id' | 'createdAt'>);

    if (resolvedSavedIcon && !isFaviconServiceUrl(resolvedSavedIcon)) {
      cacheCustomIcon(finalUrl, resolvedSavedIcon);
    }

    if (batchMode && !isEditRecord) {
      metaRequestIdRef.current += 1;
      lastAutoFetchedUrlRef.current = '';
      setShowSuccessMessage(true);
      setTitle('');
      setUrl('');
      setRoutes([]);
      setShowRoutesEditor(false);
      setIcon('');
      setDescription('');
      setNote('');
      setTagsText('');
      setPinned(false);
      setHidden(false);
      setIconTone('');
      setIconToneInput('');
      setIconCandidates([]);
      setFailedCandidateUrls(new Set());
      setFetchedMeta(null);
      setSuggestedTitle('');
      setMetaNotice(null);
      setShowMoreOptions(false);
      setShowIconLibraryPanel(false);
    } else {
      onClose();
    }
  };

  const handleSimplifyUrl = () => {
    if (!rootOriginUrl) return;
    setUrl(rootOriginUrl);
  };

  const handleSelectCandidateIcon = (candidateUrl: string) => {
    setIcon(candidateUrl);
    if (url && !isFaviconServiceUrl(candidateUrl)) {
      cacheCustomIcon(url, candidateUrl);
    }
  };

  const handleAIAssist = async () => {
    if (!url || !title) return;
    if (!isAIConfigReady(aiConfig)) {
      notify(t('linkModal.aiConfigRequired'), 'warning');
      return;
    }
    if (aiConfig.provider === 'openai' && !aiConfig.model.trim()) {
      notify(t('linkModal.aiModelRequired'), 'warning');
      return;
    }

    setIsGenerating(true);

    try {
      const pageContext = fetchedMeta
        ? { pageTitle: fetchedMeta.title, pageDescription: fetchedMeta.description }
        : undefined;

      const [desc, cat] = await Promise.all([
        generateLinkDescription(title, url, aiConfig, pageContext),
        suggestCategory(title, url, categories, aiConfig, pageContext)
      ]);

      if (desc) setDescription(desc);
      if (cat) setCategoryId(cat);
      if (!desc && !cat) {
        notify(t('linkModal.aiFailed'), 'warning');
      }
    } catch (e) {
      console.error('AI Assist failed', e);
      notify(t('linkModal.aiFailed'), 'warning');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleFetchIcon = async () => {
    if (!url) return;

    const safeUrl = normalizeSafeHttpUrl(url);
    if (!safeUrl) {
      notify(t('siteMeta.invalidUrl'), 'warning');
      return;
    }

    setIsFetchingIcon(true);
    try {
      const domain = new URL(safeUrl).hostname;
      const cache = safeGetJsonStorage<Record<string, string>>(FAVICON_CACHE_KEY, {});
      if (cache[domain]) {
        setIcon(cache[domain]);
        setIsFetchingIcon(false);
        return;
      }

      const iconUrl = buildFaviconProxyUrl(domain);
      if (!iconUrl) {
        notify(t('linkModal.invalidHost'), 'error');
        return;
      }
      setIcon(iconUrl);
      cache[domain] = iconUrl;
      safeSetJsonStorage(FAVICON_CACHE_KEY, cache);
    } catch (e) {
      console.error('Failed to fetch icon', e);
      notify(t('linkModal.fetchIconFailed'), 'error');
    } finally {
      setIsFetchingIcon(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsFetchingIcon(true);
    try {
      const result = await compressIconFile(file, { maxDimension: 128 });
      setIcon(result.dataUrl);

      if (url) {
        cacheCustomIcon(url, result.dataUrl);
      }

      if (result.compressed && result.outputBytes < result.originalBytes) {
        notify(
          t('linkModal.iconCompressed', {
            before: formatByteSize(result.originalBytes),
            after: formatByteSize(result.outputBytes)
          }),
          'info'
        );
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : t('linkModal.iconProcessFailed'), 'warning');
    } finally {
      e.target.value = '';
      setIsFetchingIcon(false);
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleToneInputChange = (value: string) => {
    setIconToneInput(value);
    const normalized = normalizeHexColor(value);
    if (normalized) {
      setIconTone(normalized);
    } else if (!value.trim()) {
      setIconTone('');
    }
  };

  const handleTonePickerChange = (value: string) => {
    const normalized = normalizeHexColor(value);
    const finalValue = normalized || value;
    setIconTone(finalValue);
    setIconToneInput(finalValue);
  };

  const handleToneAuto = () => {
    setIconTone('');
    setIconToneInput('');
  };

  const fetchBatchMetadata = async () => {
    if (batchUrls.length === 0 || isBatchFetching) return;
    setIsBatchFetching(true);
    const queue = batchUrls.filter(url => batchFetched[url]?.status !== 'done');
    setBatchFetched(prev => {
      const next = { ...prev };
      queue.forEach(url => {
        next[url] = {
          title: prev[url]?.title || '',
          icon: prev[url]?.icon || '',
          status: 'fetching'
        };
      });
      return next;
    });

    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        const targetUrl = queue[cursor];
        cursor += 1;
        try {
          const result = await fetchSiteMetadata(targetUrl);
          setBatchFetched(prev => ({
            ...prev,
            [targetUrl]: {
              title: result.title || '',
              icon: result.icons[0]?.url || '',
              status: result.ok ? 'done' : 'error'
            }
          }));
          if (result.title) {
            setBatchTitles(prev => (prev[targetUrl] === undefined ? { ...prev, [targetUrl]: result.title } : prev));
          }
        } catch {
          setBatchFetched(prev => ({
            ...prev,
            [targetUrl]: { title: '', icon: '', status: 'error' }
          }));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, () => worker()));
    setIsBatchFetching(false);
  };

  const handleBatchAdd = () => {
    if (!onBatchAdd || batchUrls.length === 0) return;
    const fallbackCategory = categoryId || categories[0]?.id || 'common';
    const items = batchUrls.map((targetUrl) => {
      let hostTitle = targetUrl;
      try {
        hostTitle = new URL(targetUrl).hostname.replace(/^www\./, '');
      } catch {
        // keep raw URL as title fallback
      }
      const title = (batchTitles[targetUrl] || batchFetched[targetUrl]?.title || hostTitle).trim().slice(0, 120) || hostTitle;
      const tags = normalizeTags(tagsText);
      return {
        title,
        url: targetUrl,
        categoryId: fallbackCategory,
        description: '',
        icon: batchFetched[targetUrl]?.icon || '',
        tags: tags.length > 0 ? tags : undefined,
        pinned: false,
        hidden: false
      };
    });
    onBatchAdd(items);
    notify(t('linkModal.batchAdded', { count: items.length }), 'success');
    onClose();
  };

  if (!isOpen) return null;

  const extraTags: string[] = [];
  if (note.trim()) extraTags.push(t('linkModal.extraHasNote'));
  if (iconTone) extraTags.push(t('linkModal.extraHasTone'));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm transition-opacity duration-300"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={isEditRecord ? t('linkModal.editTitle') : t('linkModal.addTitle')}
        tabIndex={-1}
        className="nav-link-editor bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-100 dark:border-slate-800 transition-transform duration-300 flex flex-col max-h-[90vh] outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-heading flex justify-between items-center px-6 py-5 border-b border-slate-100 dark:border-slate-800/50 shrink-0">
          <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 tracking-tight">
            {isEditRecord ? t('linkModal.editTitle') : t('linkModal.addTitle')}
          </h3>
          <div className="flex items-center gap-2">
            {!isEditRecord && (
              <button
                type="button"
                aria-pressed={batchMode}
                onClick={() => setBatchMode(!batchMode)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                <div className={`w-2 h-2 rounded-full ${batchMode ? 'bg-green-500' : 'bg-slate-300 dark:bg-slate-600'}`} />
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400 select-none">
                  {batchMode ? t('linkModal.batchModeOn') : t('linkModal.batchMode')}
                </span>
              </button>
            )}

            {!isEditRecord && onBatchAdd && (
              <button
                type="button"
                onClick={() => setShowBatchPanel(prev => !prev)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors ${
                  showBatchPanel
                    ? 'bg-accent/10 border-accent/40 text-accent'
                    : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
                title={t('linkModal.batchPasteTitle')}
              >
                <ListPlus size={14} />
                <span className="hidden sm:inline">{t('linkModal.batchPaste')}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
            >
              <X size={20} strokeWidth={2} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
          {showBatchPanel && !isEditRecord ? (
            <BatchPastePanel
              batchText={batchText}
              onBatchTextChange={setBatchText}
              batchUrls={batchUrls}
              batchFetched={batchFetched}
              batchTitles={batchTitles}
              onBatchTitleChange={(url, title) => setBatchTitles(prev => ({ ...prev, [url]: title }))}
              isBatchFetching={isBatchFetching}
              onFetchMetadata={fetchBatchMetadata}
              onBatchAdd={handleBatchAdd}
              categoryId={categoryId}
              onCategoryChange={setCategoryId}
              categories={categories}
              tagsText={tagsText}
              onTagsTextChange={setTagsText}
              showTags={showTags}
            />
          ) : (
          <>
          <div className="editor-content flex-1 overflow-y-auto scrollbar-stable p-6 space-y-5">
            {/* Top Actions Row: Pin, Hidden, Delete, Category */}
            <div className="editor-options flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  aria-pressed={pinned}
                  onClick={() => setPinned(!pinned)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border ${pinned
                    ? 'bg-slate-100 border-slate-300 text-slate-900 dark:bg-slate-700 dark:border-slate-600 dark:text-slate-100'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-750'
                    }`}
                >
                  <Pin size={13} className={pinned ? 'fill-current' : ''} />
                  {pinned ? t('linkModal.pinned') : t('linkModal.pin')}
                </button>

                <button
                  type="button"
                  aria-pressed={hidden}
                  onClick={() => setHidden(!hidden)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border ${hidden
                    ? 'bg-slate-900/5 border-slate-300 text-slate-700 dark:bg-slate-900/40 dark:border-slate-600 dark:text-slate-200'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-750'
                    }`}
                  title={t('linkModal.hideHint')}
                >
                  <EyeOff size={13} />
                  {hidden ? t('linkModal.hidden') : t('linkModal.hide')}
                </button>

                {isEditRecord && onDelete && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border bg-slate-50 border-slate-200 text-slate-500 hover:bg-red-50 hover:border-red-200 hover:text-red-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-red-900/20 dark:hover:border-red-800/30 dark:hover:text-red-400"
                  >
                    <Trash2 size={13} />
                    {t('common.delete')}
                  </button>
                )}
              </div>

              {/* Category Select */}
              <div className="relative min-w-[120px]">
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full appearance-none pl-3 pr-8 py-1.5 text-xs font-medium bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-slate-300 dark:focus:ring-slate-600 cursor-pointer"
                >
                  {flattenCategoryTree(categories).map(({ cat, depth }) => (
                    <option key={cat.id} value={cat.id}>
                      {depth > 0 ? `\u00A0\u00A0\u00A0└ ${cat.name}` : cat.name}
                    </option>
                  ))}
                </select>
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                  <svg width="10" height="6" viewBox="0 0 10 6" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
              </div>
            </div>

            {/* 1. URL Input (First) */}
            <div className="space-y-2">
              <label htmlFor="ynav-editor-url" className="editor-label">{t('linkModal.urlLabel')}</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  id="ynav-editor-url"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="flex-1 min-w-0 px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-medium font-mono"
                  placeholder="https://example.com"
                />
                <button
                  type="button"
                  onClick={() => void runSiteMetaFetch(url, true)}
                  disabled={!url.trim() || isFetchingMeta}
                  title={t('linkModal.fetchMetaTitle')}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isFetchingMeta ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
                  <span>{isFetchingMeta ? t('linkModal.fetching') : t('linkModal.fetch')}</span>
                </button>
                {rootOriginUrl && (
                  <button
                    type="button"
                    onClick={handleSimplifyUrl}
                    title={t('linkModal.trimRootTitle', { url: rootOriginUrl })}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                  >
                    <Scissors size={14} />
                    <span>{t('linkModal.trimRoot')}</span>
                  </button>
                )}
              </div>

              {/* Duplicate Detection Notice */}
              {duplicateInfo.exactMatches.length > 0 && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/80 dark:border-amber-700/40 text-amber-700 dark:text-amber-300 text-xs">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span>
                    {t('linkModal.duplicateExact', { title: duplicateInfo.exactMatches[0].title })}
                    {' '}({categoryNameMap.get(duplicateInfo.exactMatches[0].categoryId) || t('linkModal.defaultGroup')})
                    {duplicateInfo.exactMatches.length > 1 ? t('linkModal.duplicateMore', { count: duplicateInfo.exactMatches.length }) : ''}
                  </span>
                </div>
              )}

              {duplicateInfo.exactMatches.length === 0 && duplicateInfo.domainMatches.length > 0 && (
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/50 text-slate-500 dark:text-slate-400 text-[11px]">
                  <Info size={12} className="shrink-0 text-slate-400" />
                  <span className="truncate">
                    {t('linkModal.duplicateDomain', {
                      count: duplicateInfo.domainMatches.length,
                      title: duplicateInfo.domainMatches[0].title
                    })}
                  </span>
                </div>
              )}

              {metaNotice && (
                <div className={`text-[11px] px-1 ${metaNotice.tone === 'warning'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400'
                  }`}>
                  {metaNotice.text}
                </div>
              )}

              {/* Multi-route alternate URLs */}
              {!showRoutesEditor && routes.length === 0 ? (
                <button
                  type="button"
                  onClick={() => handleAddRouteRow('内网')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-accent hover:bg-accent/5 border border-dashed border-slate-200 dark:border-slate-700 transition-colors"
                >
                  <Network size={12} />
                  <span>{t('linkModal.addRouteButton')}</span>
                </button>
              ) : (
                <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <Network size={13} className="text-accent" />
                      <span>{t('linkModal.extraRoutesTitle', { count: routes.length, max: MAX_LINK_ROUTES })}</span>
                    </div>
                    <div className="flex items-center gap-1 flex-wrap justify-end">
                      {DEFAULT_ROUTE_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={routes.length >= MAX_LINK_ROUTES}
                          onClick={() => handleAddRouteRow(preset)}
                          className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-accent/50 hover:text-accent disabled:opacity-40 transition-colors"
                        >
                          +{preset}
                        </button>
                      ))}
                      <button
                        type="button"
                        disabled={routes.length >= MAX_LINK_ROUTES}
                        onClick={() => handleAddRouteRow('')}
                        className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[10px] font-medium bg-accent/10 text-accent hover:bg-accent/20 disabled:opacity-40 transition-colors"
                      >
                        <Plus size={10} />
                        {t('linkModal.customRoute')}
                      </button>
                    </div>
                  </div>

                  {routes.length === 0 ? (
                    <div className="text-[11px] text-slate-400 dark:text-slate-500">
                      {t('linkModal.emptyRoutesHint')}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {routes.map((route) => (
                        <div key={route.id} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={route.name}
                            maxLength={24}
                            onChange={(e) => handleUpdateRouteRow(route.id, 'name', e.target.value)}
                            placeholder={t('linkModal.routeNamePlaceholder')}
                            className="w-24 shrink-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
                          />
                          <input
                            type="text"
                            value={route.url}
                            onChange={(e) => handleUpdateRouteRow(route.id, 'url', e.target.value)}
                            placeholder="http://192.168.1.10:8080"
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs font-mono text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveRouteRow(route.id)}
                            title={t('linkModal.removeRouteTitle')}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors shrink-0"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 2. Title Input */}
            <div className="space-y-1.5">
              <label htmlFor="ynav-editor-title" className="editor-label">{t('linkModal.titleLabel')}</label>
              <input
                type="text"
                required
                id="ynav-editor-title"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (suggestedTitle) setSuggestedTitle('');
                }}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-medium"
                placeholder={t('linkModal.titleLabel')}
              />
              {suggestedTitle && suggestedTitle !== title.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setTitle(suggestedTitle);
                    setSuggestedTitle('');
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-medium transition-colors"
                >
                  {t('linkModal.useFetchedTitle', { title: suggestedTitle })}
                </button>
              )}
            </div>

            {/* 3. Icon Section + Multi-Icon Candidates */}
            <div className="space-y-2.5">
              <label htmlFor="ynav-editor-icon" className="editor-label">{t('linkModal.iconLabel')}</label>
              <div className="flex gap-3 items-start">
                <div
                  className={`w-12 h-12 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center overflow-hidden shrink-0 shadow-sm p-2 ${
                    previewTreatment === 'light-plate' ? 'dark:bg-white/90' : ''
                  }`}
                  style={getIconToneStyle(iconTone)}
                >
                  {resolvedPreviewIcon ? (
                    <img
                      key={resolvedPreviewIcon}
                      src={resolvedPreviewIcon}
                      alt="Icon"
                      crossOrigin={enablePreviewCors ? 'anonymous' : undefined}
                      className={`w-full h-full object-contain ${
                        previewTreatment === 'invert' ? 'dark:invert dark:brightness-110' : ''
                      }`}
                      onLoad={(e) => {
                        setPreviewTreatment(detectImageDarkTreatment(e.currentTarget, resolvedPreviewIcon));
                      }}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ) : (
                    <div className="text-slate-300 dark:text-slate-600">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                    </div>
                  )}
                </div>

                <div className="flex-1 space-y-2 min-w-0">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      id="ynav-editor-icon"
                      value={icon}
                      onChange={(e) => setIcon(e.target.value)}
                      className="flex-1 min-w-0 px-3 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-600 dark:text-slate-300 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
                      placeholder={t('linkModal.iconPlaceholder')}
                    />
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={handleFetchIcon}
                        disabled={!url || isFetchingIcon}
                        className="p-2 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        title={t('linkModal.autoFetchIcon')}
                      >
                        {isFetchingIcon ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
                      </button>
                      <button
                        type="button"
                        onClick={handleUploadClick}
                        className="p-2 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                        title={t('linkModal.uploadIcon')}
                      >
                        <Upload size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowIconLibraryPanel((prev) => !prev)}
                        className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                          showIconLibraryPanel
                            ? 'bg-accent text-white'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                        title={t('linkModal.iconLibraryTitle')}
                      >
                        <Shapes size={14} />
                        <span>{t('linkModal.iconLibrary')}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        id="autoFetchIcon"
                        checked={autoFetchIcon}
                        onChange={(e) => setAutoFetchIcon(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-slate-700 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-700"
                      />
                      <label htmlFor="autoFetchIcon" className="text-[10px] text-slate-500 dark:text-slate-400 select-none cursor-pointer">
                        {t('linkModal.autoFetchOnUrl')}
                      </label>
                    </div>
                    <div className="flex items-center gap-2">
                      {!readOnly && onUpdateCustomIcons && favoriteCandidateUrl && (
                        <button
                          type="button"
                          onClick={handleToggleFavoriteCurrentIcon}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                            isCurrentIconFavorited
                              ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700/60 dark:bg-amber-900/20 dark:text-amber-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-amber-600 hover:border-amber-300'
                          }`}
                        >
                          <Star size={10} className={isCurrentIconFavorited ? 'fill-current' : ''} />
                          <span>{isCurrentIconFavorited ? t('linkModal.inMyIcons') : t('linkModal.saveToMyIcons')}</span>
                        </button>
                      )}
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">{t('linkModal.iconFormatsHint')}</span>
                    </div>
                  </div>
                </div>
              </div>

              {visibleCandidates.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {t('linkModal.iconCandidates')}
                  </div>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {visibleCandidates.map((candidate) => {
                      const isActive = icon === candidate.url;
                      return (
                        <button
                          key={candidate.url}
                          type="button"
                          onClick={() => handleSelectCandidateIcon(candidate.url)}
                          title={candidate.url}
                          className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] transition-all ${isActive
                            ? 'border-accent bg-accent/10 text-accent font-semibold'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                            }`}
                        >
                          <img
                            src={candidate.url}
                            alt={candidate.label}
                            className="w-4 h-4 object-contain shrink-0"
                            onError={() => {
                              setFailedCandidateUrls((prev) => {
                                if (prev.has(candidate.url)) return prev;
                                const next = new Set(prev);
                                next.add(candidate.url);
                                return next;
                              });
                            }}
                          />
                          <span className="whitespace-nowrap">{candidate.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {showIconLibraryPanel && (
                <Suspense
                  fallback={(
                    <div className="flex items-center justify-center py-8 text-slate-400" aria-busy="true">
                      <Loader2 size={18} className="animate-spin" />
                    </div>
                  )}
                >
                  <IconLibraryBrowser
                    selectedIcon={resolvedPreviewIcon || icon}
                    suggestedQuery={suggestedIconQuery}
                    suggestedBadgeText={title.trim()}
                    customIcons={customIcons}
                    customIconLibraries={customIconLibraries}
                    disabledBuiltinIconLibraries={disabledBuiltinIconLibraries}
                    onSelectIcon={(iconUrl) => {
                      setIcon(iconUrl);
                      if (url) {
                        cacheCustomIcon(url, iconUrl);
                      }
                    }}
                    onUpdateCustomIcons={onUpdateCustomIcons}
                    onUpdateCustomIconLibraries={onUpdateCustomIconLibraries}
                    readOnly={readOnly}
                    compact
                  />
                </Suspense>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.svg,.ico,.gif,image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/vnd.microsoft.icon,image/gif"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>

            {/* 4. Description */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {t('linkModal.descriptionLabel')}
                </label>
                <div className="flex items-center gap-1.5">
                  {fetchedMeta?.description && fetchedMeta.description !== description.trim() && (
                    <button
                      type="button"
                      onClick={() => setDescription(fetchedMeta.description)}
                      className="flex items-center gap-1 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:text-accent bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md transition-colors"
                    >
                      <FileText size={10} />
                      {t('linkModal.useFetchedDesc')}
                    </button>
                  )}
                  {(title && url) && (
                    <button
                      type="button"
                      onClick={handleAIAssist}
                      disabled={isGenerating}
                      className="flex items-center gap-1 text-[10px] font-medium text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 transition-colors bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md"
                    >
                      {isGenerating ? <Loader2 size={10} className="animate-spin" /> : <Sparkles size={10} />}
                      {isGenerating ? t('linkModal.aiGenerating') : t('linkModal.aiFill')}
                    </button>
                  )}
                </div>
              </div>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all text-sm min-h-[76px] resize-none"
                placeholder={t('linkModal.descriptionPlaceholder')}
              />
            </div>

            {/* 4.5 Tags */}
            {showTags && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5" htmlFor="ynav-link-tags">
                <Tags size={12} />
                {t('linkModal.tagsLabel')}
              </label>
              <input
                id="ynav-link-tags"
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder={t('linkModal.tagsPlaceholder')}
                className="w-full px-4 py-2.5 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all text-sm"
              />
              {normalizeTags(tagsText).length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {normalizeTags(tagsText).slice(0, 8).map(tag => (
                    <span
                      key={tag}
                      className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-accent/10 text-accent"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
            )}

            {/* 5. Collapsible More Options (Note & Icon Tone) */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/60 dark:bg-slate-800/30 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowMoreOptions((prev) => !prev)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <span>{t('linkModal.moreOptions')}</span>
                  {!showMoreOptions && extraTags.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-accent/10 text-accent">
                      {extraTags.join(' · ')}
                    </span>
                  )}
                </div>
                {showMoreOptions ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>

              {showMoreOptions && (
                <div className="px-4 pb-4 pt-2 space-y-4 border-t border-slate-200/60 dark:border-slate-700/60">
                  {/* Multi-line Note */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {t('linkModal.noteLabel')}
                      </label>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        {t('linkModal.noteSecurityHint')}
                      </span>
                    </div>
                    <textarea
                      value={note}
                      maxLength={MAX_LINK_NOTE_LENGTH}
                      rows={3}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full px-3 py-2.5 bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all text-xs resize-y min-h-[72px]"
                      placeholder={t('linkModal.notePlaceholder')}
                    />
                    <div className="text-right text-[10px] font-mono text-slate-400 dark:text-slate-500">
                      {note.length} / {MAX_LINK_NOTE_LENGTH}
                    </div>
                  </div>

                  {/* Icon Background Tone */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-600 dark:text-slate-300 shrink-0">{t('linkModal.iconToneLabel')}</span>
                    <input
                      type="color"
                      value={normalizeHexColor(iconToneInput) || '#64748b'}
                      onChange={(e) => handleTonePickerChange(e.target.value)}
                      className="h-8 w-8 rounded-md border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer"
                      aria-label={t('linkModal.pickIconToneAria')}
                    />
                    <input
                      type="text"
                      value={iconToneInput}
                      onChange={(e) => handleToneInputChange(e.target.value)}
                      placeholder="#RRGGBB"
                      className="w-24 px-2 py-1.5 bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-md text-[11px] text-slate-600 dark:text-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleToneAuto}
                      className="px-2.5 py-1.5 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    >
                      {t('linkModal.autoTone')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="modal-footer px-6 py-4 shrink-0 relative flex justify-end gap-2">
            {showSuccessMessage && (
              <div className="absolute -top-12 left-0 right-0 mx-auto w-fit z-10 px-4 py-2 bg-emerald-500 text-white text-xs font-bold rounded-full shadow-lg flex items-center gap-1.5 animate-in fade-in slide-in-from-bottom-2">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                {t('linkModal.saved')}
              </div>
            )}

            <button type="button" onClick={onClose} className="modal-secondary">{t('common.cancel')}</button>
            <button
              type="submit"
              className="modal-primary flex items-center justify-center gap-2"
            >
              <span>{t('linkModal.saveLink')}</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"></path><path d="M12 5l7 7-7 7"></path></svg>
            </button>
          </div>
          </>
          )}
        </form>
      </div>
    </div>
  );
};

export default LinkModal;
