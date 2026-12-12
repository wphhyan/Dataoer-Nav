import React, { useState, useEffect, useRef, useMemo } from 'react';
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
  Search,
  Shapes
} from 'lucide-react';
import { LinkItem, LinkRoute, Category, AIConfig } from '../../types';
import { generateLinkDescription, suggestCategory, isAIConfigReady } from '../../services/geminiService';
import {
  buildIconifySvgUrl,
  ICONIFY_QUICK_TAGS,
  IconifySearchItem,
  searchIconifyIcons
} from '../../services/iconifyService';
import { fetchSiteMetadata, SiteIconCandidate } from '../../services/siteMetaService';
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

interface LinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (link: Omit<LinkItem, 'id' | 'createdAt'>) => void;
  onDelete?: (id: string) => void;
  categories: Category[];
  existingLinks?: LinkItem[];
  initialData?: LinkItem;
  aiConfig: AIConfig;
  defaultCategoryId?: string;
  closeOnBackdrop?: boolean;
}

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
  onDelete,
  categories,
  existingLinks = [],
  initialData,
  aiConfig,
  defaultCategoryId,
  closeOnBackdrop = true
}) => {
  const isEditRecord = Boolean(initialData?.id);

  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [routes, setRoutes] = useState<LinkRoute[]>([]);
  const [showRoutesEditor, setShowRoutesEditor] = useState(false);
  const [description, setDescription] = useState('');
  const [note, setNote] = useState('');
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

  const [showIconifyPanel, setShowIconifyPanel] = useState(false);
  const [iconifyQuery, setIconifyQuery] = useState('');
  const [iconifyFilter, setIconifyFilter] = useState<'all' | 'selfhst' | 'color'>('all');
  const [iconifyColor, setIconifyColor] = useState('');
  const [iconifyItems, setIconifyItems] = useState<IconifySearchItem[]>([]);
  const [iconifyLoading, setIconifyLoading] = useState(false);
  const [iconifyError, setIconifyError] = useState<string | null>(null);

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

  const resolvedPreviewIcon = useMemo(() => resolveIconUrl(icon), [icon]);
  const enablePreviewCors = resolvedPreviewIcon.startsWith('https://') && isCorsSafeIconUrl(resolvedPreviewIcon);
  const rootOriginUrl = useMemo(() => extractRootOriginUrl(url), [url]);
  const duplicateInfo = useMemo(
    () => findDuplicateLinks(url, existingLinks, initialData?.id),
    [url, existingLinks, initialData?.id]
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
      setShowIconifyPanel(false);
      setIconifyQuery('');
      setIconifyItems([]);
      setIconifyError(null);
      setIconifyLoading(false);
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
        notify('请输入有效的 http:// 或 https:// 网址', 'warning');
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
            text: '网页未返回可读标题与简介，已保留可用图标候选',
            tone: 'info'
          });
        }
      } else if (isManual) {
        setMetaNotice({
          text: result.error || '未能抓取网页信息，请手动填写',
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

  // Iconify 搜索（面板打开时防抖拉取）
  useEffect(() => {
    if (!isOpen || !showIconifyPanel) return;
    const q = iconifyQuery.trim();
    if (!q) {
      setIconifyItems([]);
      setIconifyError(null);
      setIconifyLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIconifyLoading(true);
      setIconifyError(null);
      const res = await searchIconifyIcons(q, {
        prefix: iconifyFilter === 'selfhst' ? 'selfhst' : undefined,
        limit: 48,
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      setIconifyLoading(false);
      if (res.ok) {
        setIconifyItems(res.items);
      } else {
        setIconifyItems([]);
        setIconifyError(res.error || '搜索失败');
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, showIconifyPanel, iconifyQuery, iconifyFilter]);

  const filteredIconifyItems = useMemo(() => {
    if (iconifyFilter === 'color') {
      return iconifyItems.filter((item) => item.isMulticolor);
    }
    return iconifyItems;
  }, [iconifyItems, iconifyFilter]);

  const handleToggleIconifyPanel = () => {
    setShowIconifyPanel((prev) => {
      const next = !prev;
      if (next && !iconifyQuery.trim()) {
        const titleWord = title.trim().split(/[\s\-_|/:]+/)[0] || '';
        let hostWord = '';
        const safe = normalizeSafeHttpUrl(url);
        if (safe) {
          try {
            const parts = new URL(safe).hostname.split('.').filter(Boolean);
            hostWord = parts.length >= 2 && parts[0] === 'www' ? parts[1] : (parts[0] || '');
          } catch {
            hostWord = '';
          }
        }
        const seed = /^[a-z0-9-]+$/i.test(titleWord) ? titleWord : (/^[a-z0-9-]+$/i.test(hostWord) && !/^\d+$/.test(hostWord) ? hostWord : '');
        if (seed) {
          setIconifyQuery(seed.toLowerCase());
        }
      }
      return next;
    });
  };

  const handleSelectIconifyIcon = (item: IconifySearchItem) => {
    const svgUrl = buildIconifySvgUrl(item.id, item.isMulticolor ? undefined : iconifyColor);
    if (!svgUrl) return;
    setIcon(svgUrl);
    if (url) {
      cacheCustomIcon(url, svgUrl);
    }
  };

  const handleAddRouteRow = (presetName = '') => {
    if (routes.length >= MAX_LINK_ROUTES) {
      notify(`每张卡片最多添加 ${MAX_LINK_ROUTES} 条备用线路`, 'warning');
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
      notify('请输入有效的 http:// 或 https:// 网址', 'warning');
      return;
    }

    for (const r of routes) {
      const hasName = Boolean(r.name.trim());
      const hasUrl = Boolean(r.url.trim());
      if (hasName !== hasUrl) {
        notify('备用线路的名称和网址需成对填写（或删除空行）', 'warning');
        return;
      }
      if (hasUrl && !normalizeSafeHttpUrl(r.url)) {
        notify(`线路「${r.name}」的网址仅支持 http:// 或 https://`, 'warning');
        return;
      }
    }
    const cleanedRoutes = sanitizeLinkRoutes(routes);

    onSave({
      id: initialData?.id || '',
      title: title.trim(),
      url: finalUrl,
      routes: cleanedRoutes,
      icon,
      iconTone: iconTone || undefined,
      description,
      note: normalizeLinkNote(note),
      categoryId,
      pinned,
      hidden
    } as Omit<LinkItem, 'id' | 'createdAt'>);

    if (icon && !isFaviconServiceUrl(icon)) {
      cacheCustomIcon(finalUrl, icon);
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
      setShowIconifyPanel(false);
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
      notify('请先点击侧边栏左下角设置图标配置 AI 接口与 API Key', 'warning');
      return;
    }
    if (aiConfig.provider === 'openai' && !aiConfig.model.trim()) {
      notify('请先在设置 → AI 助手中选择或填写模型名称', 'warning');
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
        notify('AI 生成失败，请检查 AI 配置或网络连接', 'warning');
      }
    } catch (e) {
      console.error('AI Assist failed', e);
      notify('AI 生成失败，请检查 AI 配置或网络连接', 'warning');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleFetchIcon = async () => {
    if (!url) return;

    const safeUrl = normalizeSafeHttpUrl(url);
    if (!safeUrl) {
      notify('请输入有效的 http:// 或 https:// 网址', 'warning');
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
        notify('无法识别该网址的域名，请检查URL是否正确', 'error');
        return;
      }
      setIcon(iconUrl);
      cache[domain] = iconUrl;
      safeSetJsonStorage(FAVICON_CACHE_KEY, cache);
    } catch (e) {
      console.error('Failed to fetch icon', e);
      notify('无法获取图标，请检查URL是否正确', 'error');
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
          `图标已自动压缩（${formatByteSize(result.originalBytes)} → ${formatByteSize(result.outputBytes)}）`,
          'info'
        );
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : '图标处理失败', 'warning');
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

  if (!isOpen) return null;

  const extraTags: string[] = [];
  if (note.trim()) extraTags.push('已填备注');
  if (iconTone) extraTags.push('已设色调');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm transition-opacity duration-300"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-slate-100 dark:border-slate-800 transition-transform duration-300 flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex justify-between items-center px-6 py-5 border-b border-slate-100 dark:border-slate-800/50 shrink-0">
          <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 tracking-tight">
            {isEditRecord ? '编辑链接' : '添加新链接'}
          </h3>
          <div className="flex items-center gap-2">
            {!isEditRecord && (
              <div
                className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                onClick={() => setBatchMode(!batchMode)}
              >
                <div className={`w-2 h-2 rounded-full ${batchMode ? 'bg-green-500' : 'bg-slate-300 dark:bg-slate-600'}`} />
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400 select-none">
                  {batchMode ? '批量模式已开' : '批量模式'}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
            >
              <X size={20} strokeWidth={2} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto scrollbar-stable p-6 space-y-4">
            {/* Top Actions Row: Pin, Hidden, Delete, Category */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPinned(!pinned)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border ${pinned
                    ? 'bg-amber-50 border-amber-200 text-amber-600 dark:bg-amber-900/20 dark:border-amber-700/50 dark:text-amber-400'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-750'
                    }`}
                >
                  <Pin size={13} className={pinned ? 'fill-current' : ''} />
                  {pinned ? '已置顶' : '置顶'}
                </button>

                <button
                  type="button"
                  onClick={() => setHidden(!hidden)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border ${hidden
                    ? 'bg-slate-900/5 border-slate-300 text-slate-700 dark:bg-slate-900/40 dark:border-slate-600 dark:text-slate-200'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-750'
                    }`}
                  title="隐藏链接：需要密码才显示"
                >
                  <EyeOff size={13} />
                  {hidden ? '已隐藏' : '隐藏'}
                </button>

                {isEditRecord && onDelete && (
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 border bg-slate-50 border-slate-200 text-slate-500 hover:bg-red-50 hover:border-red-200 hover:text-red-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-red-900/20 dark:hover:border-red-800/30 dark:hover:text-red-400"
                  >
                    <Trash2 size={13} />
                    删除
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
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="flex-1 min-w-0 px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-medium font-mono"
                  placeholder="https://example.com"
                />
                <button
                  type="button"
                  onClick={() => void runSiteMetaFetch(url, true)}
                  disabled={!url.trim() || isFetchingMeta}
                  title="自动抓取网页标题、简介与多枚候选图标"
                  className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {isFetchingMeta ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
                  <span>{isFetchingMeta ? '抓取中' : '抓取'}</span>
                </button>
                {rootOriginUrl && (
                  <button
                    type="button"
                    onClick={handleSimplifyUrl}
                    title={`精简为根地址：${rootOriginUrl}`}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                  >
                    <Scissors size={14} />
                    <span>精简</span>
                  </button>
                )}
              </div>

              {/* Duplicate Detection Notice */}
              {duplicateInfo.exactMatches.length > 0 && (
                <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/80 dark:border-amber-700/40 text-amber-700 dark:text-amber-300 text-xs">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <span>
                    已存在相同链接：{duplicateInfo.exactMatches[0].title}
                    （{categoryNameMap.get(duplicateInfo.exactMatches[0].categoryId) || '默认分组'}）
                    {duplicateInfo.exactMatches.length > 1 ? ` 等 ${duplicateInfo.exactMatches.length} 项` : ''}
                  </span>
                </div>
              )}

              {duplicateInfo.exactMatches.length === 0 && duplicateInfo.domainMatches.length > 0 && (
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/50 text-slate-500 dark:text-slate-400 text-[11px]">
                  <Info size={12} className="shrink-0 text-slate-400" />
                  <span className="truncate">
                    同域名已有 {duplicateInfo.domainMatches.length} 条收藏（如 {duplicateInfo.domainMatches[0].title}）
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
                  <span>+ 添加备用线路（内网 / 公网 / Tailscale）</span>
                </button>
              ) : (
                <div className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <Network size={13} className="text-accent" />
                      <span>附加线路（{routes.length}/{MAX_LINK_ROUTES}）</span>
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
                        自定义
                      </button>
                    </div>
                  </div>

                  {routes.length === 0 ? (
                    <div className="text-[11px] text-slate-400 dark:text-slate-500">
                      点击上方按钮添加线路，留空保存则只保留主地址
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
                            placeholder="线路名"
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
                            title="移除线路"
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
              <input
                type="text"
                required
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (suggestedTitle) setSuggestedTitle('');
                }}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm font-medium"
                placeholder="网站标题"
              />
              {suggestedTitle && suggestedTitle !== title.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setTitle(suggestedTitle);
                    setSuggestedTitle('');
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/30 text-[11px] font-medium transition-colors"
                >
                  采用抓取标题：「{suggestedTitle}」
                </button>
              )}
            </div>

            {/* 3. Icon Section + Multi-Icon Candidates */}
            <div className="space-y-2.5">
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
                      value={icon}
                      onChange={(e) => setIcon(e.target.value)}
                      className="flex-1 min-w-0 px-3 py-2 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-600 dark:text-slate-300 placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
                      placeholder="图标链接..."
                    />
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={handleFetchIcon}
                        disabled={!url || isFetchingIcon}
                        className="p-2 bg-blue-50 text-blue-600 dark:bg-blue-900/20 dark:text-blue-400 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        title="自动获取"
                      >
                        {isFetchingIcon ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
                      </button>
                      <button
                        type="button"
                        onClick={handleUploadClick}
                        className="p-2 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                        title="上传"
                      >
                        <Upload size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleIconifyPanel}
                        className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                          showIconifyPanel
                            ? 'bg-accent text-white'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                        title="从开源图标库（Iconify / selfh.st）搜索内网服务图标"
                      >
                        <Shapes size={14} />
                        <span>图标库</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        id="autoFetchIcon"
                        checked={autoFetchIcon}
                        onChange={(e) => setAutoFetchIcon(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600 dark:bg-slate-700"
                      />
                      <label htmlFor="autoFetchIcon" className="text-[10px] text-slate-500 dark:text-slate-400 select-none cursor-pointer">
                        输入链接时自动获取
                      </label>
                    </div>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500">支持 PNG/JPG/WebP/SVG/ICO，自动压缩</span>
                  </div>
                </div>
              </div>

              {visibleCandidates.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    可用图标候选（点击选用）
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

              {showIconifyPanel && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={iconifyQuery}
                        onChange={(e) => setIconifyQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                          }
                        }}
                        placeholder="搜索英文名，如 docker / nas / router / plex..."
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-accent outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {[
                        { key: 'all', label: '全部' },
                        { key: 'selfhst', label: '自托管' },
                        { key: 'color', label: '彩色' }
                      ].map((tab) => (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => setIconifyFilter(tab.key as 'all' | 'selfhst' | 'color')}
                          className={`px-2 py-1 rounded-md text-[10px] font-medium transition-colors ${
                            iconifyFilter === tab.key
                              ? 'bg-accent text-white'
                              : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Quick Homelab Tags & Optional Monochrome Color */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1 flex-wrap">
                      {ICONIFY_QUICK_TAGS.map((tag) => (
                        <button
                          key={tag.query}
                          type="button"
                          onClick={() => setIconifyQuery(tag.query)}
                          className={`px-2 py-0.5 rounded-md text-[10px] transition-colors ${
                            iconifyQuery.trim().toLowerCase() === tag.query
                              ? 'bg-accent/15 text-accent font-semibold'
                              : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700 hover:text-accent'
                          }`}
                        >
                          {tag.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1 shrink-0" title="单色图标配色（彩色品牌图标保持原色）">
                      <button
                        type="button"
                        onClick={() => setIconifyColor('')}
                        className={`px-1.5 py-0.5 rounded text-[10px] border ${
                          !iconifyColor
                            ? 'border-accent text-accent bg-accent/10 font-semibold'
                            : 'border-slate-200 dark:border-slate-700 text-slate-400'
                        }`}
                      >
                        默认色
                      </button>
                      {['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#f43f5e', '#ffffff'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setIconifyColor(hex)}
                          className={`w-3.5 h-3.5 rounded-full border ${
                            iconifyColor === hex ? 'ring-2 ring-accent ring-offset-1' : 'border-slate-300 dark:border-slate-600'
                          }`}
                          style={{ backgroundColor: hex }}
                          aria-label={`选择单色图标颜色 ${hex}`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Iconify Results Grid */}
                  {iconifyLoading ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
                      <Loader2 size={14} className="animate-spin" />
                      <span>正在检索 Iconify 图标库...</span>
                    </div>
                  ) : iconifyError ? (
                    <div className="py-4 text-center text-xs text-amber-600 dark:text-amber-400">
                      {iconifyError}
                    </div>
                  ) : !iconifyQuery.trim() ? (
                    <div className="py-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
                      输入服务关键词或点击上方标签，即可免上传选用开源矢量图标
                    </div>
                  ) : filteredIconifyItems.length === 0 ? (
                    <div className="py-4 text-center text-[11px] text-slate-400 dark:text-slate-500">
                      未找到匹配的图标，试试换个英文关键词或切回「全部」
                    </div>
                  ) : (
                    <div className="grid grid-cols-6 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                      {filteredIconifyItems.map((item) => {
                        const targetUrl = buildIconifySvgUrl(item.id, item.isMulticolor ? undefined : iconifyColor);
                        const isSelected = icon === targetUrl;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectIconifyIcon(item)}
                            title={`${item.id} (${item.collectionName})`}
                            className={`p-2 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all ${
                              isSelected
                                ? 'border-accent bg-accent/10 ring-1 ring-accent'
                                : 'border-slate-200/70 dark:border-slate-700/70 bg-white dark:bg-slate-900/60 hover:border-accent/50'
                            }`}
                          >
                            <img
                              src={targetUrl}
                              alt={item.name}
                              loading="lazy"
                              crossOrigin="anonymous"
                              className={`w-6 h-6 object-contain ${
                                !item.isMulticolor && !iconifyColor ? 'dark:invert' : ''
                              }`}
                            />
                            <span className="text-[9px] text-slate-500 dark:text-slate-400 truncate w-full text-center">
                              {item.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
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
                  简短描述
                </label>
                <div className="flex items-center gap-1.5">
                  {fetchedMeta?.description && fetchedMeta.description !== description.trim() && (
                    <button
                      type="button"
                      onClick={() => setDescription(fetchedMeta.description)}
                      className="flex items-center gap-1 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:text-accent bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-md transition-colors"
                    >
                      <FileText size={10} />
                      填入网页简介
                    </button>
                  )}
                  {(title && url) && (
                    <button
                      type="button"
                      onClick={handleAIAssist}
                      disabled={isGenerating}
                      className="flex items-center gap-1 text-[10px] font-medium text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 transition-colors bg-purple-50 dark:bg-purple-900/20 px-2 py-1 rounded-md"
                    >
                      {isGenerating ? <Loader2 size={10} className="animate-spin" /> : <Sparkles size={10} />}
                      {isGenerating ? '生成中...' : 'AI 填写'}
                    </button>
                  )}
                </div>
              </div>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:bg-white dark:focus:bg-slate-800 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all text-sm min-h-[76px] resize-none"
                placeholder="添加描述..."
              />
            </div>

            {/* 5. Collapsible More Options (Note & Icon Tone) */}
            <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/60 dark:bg-slate-800/30 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowMoreOptions((prev) => !prev)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <span>更多选项</span>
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
                        多行备注（支持站内搜索）
                      </label>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        请勿记录敏感密码
                      </span>
                    </div>
                    <textarea
                      value={note}
                      maxLength={MAX_LINK_NOTE_LENGTH}
                      rows={3}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full px-3 py-2.5 bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all text-xs resize-y min-h-[72px]"
                      placeholder="记录使用说明、内网端口、账号提示等..."
                    />
                    <div className="text-right text-[10px] font-mono text-slate-400 dark:text-slate-500">
                      {note.length} / {MAX_LINK_NOTE_LENGTH}
                    </div>
                  </div>

                  {/* Icon Background Tone */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-600 dark:text-slate-300 shrink-0">图标色调</span>
                    <input
                      type="color"
                      value={normalizeHexColor(iconToneInput) || '#64748b'}
                      onChange={(e) => handleTonePickerChange(e.target.value)}
                      className="h-8 w-8 rounded-md border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer"
                      aria-label="选择图标颜色"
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
                      自动
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800/50 shrink-0 relative">
            {showSuccessMessage && (
              <div className="absolute -top-12 left-0 right-0 mx-auto w-fit z-10 px-4 py-2 bg-emerald-500 text-white text-xs font-bold rounded-full shadow-lg flex items-center gap-1.5 animate-in fade-in slide-in-from-bottom-2">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>
                保存成功
              </div>
            )}

            <button
              type="submit"
              className="w-full bg-slate-900 dark:bg-accent text-white font-bold py-3.5 px-4 rounded-xl hover:bg-slate-800 dark:hover:bg-accent/90 transition-all shadow-lg shadow-slate-200 dark:shadow-none active:scale-[0.99] text-sm flex items-center justify-center gap-2"
            >
              <span>保存链接</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"></path><path d="M12 5l7 7-7 7"></path></svg>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default LinkModal;
