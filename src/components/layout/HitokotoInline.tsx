import React from 'react';
import { RefreshCw } from 'lucide-react';
import { safeGetJsonStorage, safeSetJsonStorage } from '../../utils/storage';
import { useDialog } from '../ui/DialogProvider';
import { useI18n } from '../../i18n';

interface HitokotoPayload {
  hitokoto: string;
  from?: string;
  from_who?: string | null;
}

const HITOKOTO_CACHE_KEY = 'ynav_hitokoto_cache_v1';

const getTodayKey = () => new Date().toLocaleDateString('sv-SE');

const readHitokotoCache = () => {
  const parsed = safeGetJsonStorage<{ date?: string; data?: HitokotoPayload } | null>(HITOKOTO_CACHE_KEY, null);
  if (!parsed?.date || !parsed?.data?.hitokoto) return null;
  return parsed;
};

const writeHitokotoCache = (payload: HitokotoPayload) => {
  safeSetJsonStorage(HITOKOTO_CACHE_KEY, { date: getTodayKey(), data: payload });
};

const HitokotoInline: React.FC = React.memo(() => {
  const { notify } = useDialog();
  const { t } = useI18n();
  const [hitokoto, setHitokoto] = React.useState<HitokotoPayload | null>(null);
  const [isLoading, setIsLoading] = React.useState(false);
  const fetchingRef = React.useRef(false);

  const fetchHitokoto = React.useCallback(async (notifyOnError = false) => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    setIsLoading(true);
    try {
      const response = await fetch('https://v1.hitokoto.cn');
      if (!response.ok) {
        throw new Error(`Hitokoto request failed: ${response.status}`);
      }
      const payload = (await response.json()) as HitokotoPayload;
      if (!payload?.hitokoto) {
        throw new Error('Hitokoto payload missing text');
      }
      const normalized: HitokotoPayload = {
        hitokoto: payload.hitokoto,
        from: payload.from,
        from_who: payload.from_who ?? null
      };
      setHitokoto(normalized);
      writeHitokotoCache(normalized);
    } catch {
      if (notifyOnError) {
        notify(t('sections.hitokotoFailed'), 'warning');
      }
    } finally {
      fetchingRef.current = false;
      setIsLoading(false);
    }
  }, [notify, t]);

  React.useEffect(() => {
    const cache = readHitokotoCache();
    const todayKey = getTodayKey();
    if (cache?.data) {
      setHitokoto(cache.data);
    }
    if (!cache || cache.date !== todayKey) {
      void fetchHitokoto(false);
    }
  }, [fetchHitokoto]);

  const hitokotoAuthor = React.useMemo(() => {
    if (!hitokoto) return '';
    const from = hitokoto.from?.trim();
    const fromWho = hitokoto.from_who?.trim();
    if (from && fromWho) return `${from} · ${fromWho}`;
    if (from) return from;
    if (fromWho) return fromWho;
    return t('sections.anonymous');
  }, [hitokoto, t]);

  const hitokotoText = hitokoto?.hitokoto?.trim() || '';
  const fullQuoteTitle = hitokotoText
    ? (hitokotoAuthor ? `${hitokotoText} — ${hitokotoAuthor}` : hitokotoText)
    : t('sections.hitokotoLoading');

  const handleCopy = async () => {
    if (!hitokotoText) return;
    const textToCopy = hitokotoAuthor ? `${hitokotoText} — ${hitokotoAuthor}` : hitokotoText;
    try {
      await navigator.clipboard.writeText(textToCopy);
      notify(t('sections.copiedClipboard'), 'success');
    } catch {
      notify(t('sections.copyFailed'), 'warning');
    }
  };

  return (
    <span className="nav-hitokoto inline-flex items-center gap-1.5 min-w-0 max-w-full">
      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex min-w-0 items-baseline gap-1 text-left opacity-80 hover:opacity-100 hover:text-slate-700 dark:hover:text-slate-200 transition-all"
        title={fullQuoteTitle}
        aria-label={t('sections.hitokotoCopyAria')}
      >
        <span className="truncate italic">
          {hitokotoText
            ? `“${hitokotoText}”`
            : (isLoading ? t('sections.hitokotoLoadingEllipsis') : t('sections.hitokotoClickRefresh'))}
        </span>
        {hitokotoText && (
          <span className="shrink-0 not-italic opacity-65 text-[12px]">
            — {hitokotoAuthor}
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={() => void fetchHitokoto(true)}
        className="h-5 w-5 shrink-0 inline-flex items-center justify-center rounded-full opacity-60 hover:opacity-100 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-all disabled:opacity-35"
        title={t('sections.hitokotoRefresh')}
        aria-label={t('sections.hitokotoRefresh')}
        disabled={isLoading}
      >
        <RefreshCw size={12} className={isLoading ? 'animate-spin' : ''} />
      </button>
    </span>
  );
});

export default HitokotoInline;
