import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Lock } from 'lucide-react';
import { fetchSharedView, SharedLink, SharedViewPayload } from '../services/shareApi';
import { getSafeHref, isSafeBookmarkIconUrl } from '../utils/urlSafety';
import { setLanguage, useI18n, Language } from '../i18n';
import { flattenCategoryTree } from '../utils/categoryTree';

interface SharedViewProps {
  token: string;
}

const SharedView: React.FC<SharedViewProps> = ({ token }) => {
  const { t } = useI18n();
  const [payload, setPayload] = useState<SharedViewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const language: Language = payload?.site?.language === 'en' ? 'en' : 'zh';

  useEffect(() => {
    let active = true;
    fetchSharedView(token)
      .then(result => {
        if (active) setPayload(result);
      })
      .catch(() => {
        if (active) setPayload({ success: false, error: 'load failed' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!payload?.site) return;
    setLanguage(language);
    document.documentElement.lang = language === 'en' ? 'en' : 'zh-CN';
    document.title = `${payload.site.title || 'Dataoer Nav'} · ${t('shared.title')}`;
    if (payload.site.accentColor) {
      document.documentElement.style.setProperty('--accent-color', payload.site.accentColor);
    }
    const savedTheme = localStorage.getItem('theme');
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const dark = savedTheme === 'dark' || ((!savedTheme || savedTheme === 'system') && prefersDark);
    document.documentElement.classList.toggle('dark', dark);
  }, [payload, language, t]);

  const categories = useMemo(() => payload?.categories || [], [payload]);
  const links = useMemo(() => (payload?.links || []).slice().sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return (a.order ?? a.createdAt) - (b.order ?? b.createdAt);
  }), [payload]);
  const categoryTree = useMemo(() => flattenCategoryTree(categories.map(cat => ({
    id: cat.id,
    name: cat.name,
    icon: cat.icon || 'Folder',
    parentId: cat.parentId
  }))), [categories]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 text-sm">
        {t('shared.loading')}
      </div>
    );
  }

  if (!payload?.success) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 px-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
          <Lock size={22} />
        </div>
        <p className="text-sm font-medium">{t('shared.notFound')}</p>
      </div>
    );
  }

  const siteTitle = payload.site?.title || 'Dataoer Nav';
  const showTags = payload.site?.showTags === true;
  const renderCard = (link: SharedLink) => {
    const href = getSafeHref(link.url);
    if (!href) return null;
    const iconSrc = link.icon && isSafeBookmarkIconUrl(link.icon) ? link.icon : '';
    return (
      <a
        key={link.id}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-start gap-3 p-4 rounded-2xl border border-slate-200/70 dark:border-white/10 bg-white dark:bg-slate-900/80 shadow-sm hover:shadow-lg hover:border-accent/40 transition-all"
      >
        <div className="w-10 h-10 rounded-xl bg-accent/10 flex items-center justify-center shrink-0 overflow-hidden">
          {iconSrc ? (
            <img
              src={iconSrc}
              alt=""
              loading="lazy"
              className="w-6 h-6 object-contain"
              onError={(event) => {
                (event.target as HTMLImageElement).style.display = 'none';
              }}
            />
          ) : (
            <span className="text-sm font-bold text-accent">{link.title.slice(0, 1).toUpperCase()}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate group-hover:text-accent transition-colors">
              {link.title}
            </span>
            <ExternalLink size={12} className="shrink-0 text-slate-300 group-hover:text-accent" />
          </div>
          {link.description && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{link.description}</p>
          )}
          {showTags && link.tags && link.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-2">
              {link.tags.slice(0, 4).map(tag => (
                <span key={tag} className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>
      </a>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-10 border-b border-slate-200/70 dark:border-slate-800 bg-white/90 dark:bg-slate-950/90 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            {payload.site?.favicon && isSafeBookmarkIconUrl(payload.site.favicon) && (
              <img src={payload.site.favicon} alt="" className="w-6 h-6 rounded-md object-contain" />
            )}
            <h1 className="text-base font-bold truncate">{siteTitle}</h1>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0">
            <Lock size={11} />
            {t('shared.title')}
          </span>
        </div>
      </header>
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {links.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-400 dark:text-slate-500">
            {t('shared.empty')}
          </div>
        ) : (
          categoryTree.map(({ cat, depth }) => {
            const categoryLinks = links.filter(link => link.categoryId === cat.id);
            if (categoryLinks.length === 0) return null;
            return (
              <section key={cat.id}>
                <div className="flex items-center gap-2 mb-3">
                  <span className="w-1 h-5 rounded-full bg-accent" />
                  <h2 className={`font-bold text-slate-700 dark:text-slate-200 ${depth > 0 ? 'text-sm' : 'text-base'}`}>
                    {cat.name}
                  </h2>
                  <span className="text-xs text-slate-400">{categoryLinks.length}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {categoryLinks.map(renderCard)}
                </div>
              </section>
            );
          })
        )}
        <footer className="pt-6 border-t border-slate-200/70 dark:border-slate-800 text-center text-[11px] text-slate-400 dark:text-slate-500">
          {t('shared.footer')}
        </footer>
      </main>
    </div>
  );
};

export default SharedView;
