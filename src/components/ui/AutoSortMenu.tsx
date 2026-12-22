import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownWideNarrow } from 'lucide-react';
import { SortPreset } from '../../utils/sorting';
import { useI18n } from '../../i18n';

interface AutoSortMenuProps {
  onSelect: (preset: SortPreset) => void;
  compact?: boolean;
}

const PRESET_OPTIONS: Array<{ preset: SortPreset; labelKey: string }> = [
  { preset: 'title', labelKey: 'dashboard.sortByTitle' },
  { preset: 'url', labelKey: 'dashboard.sortByUrl' },
  { preset: 'createdDesc', labelKey: 'dashboard.sortByCreatedDesc' },
  { preset: 'createdAsc', labelKey: 'dashboard.sortByCreatedAsc' },
  { preset: 'recent', labelKey: 'dashboard.sortByRecent' },
];

const AutoSortMenu: React.FC<AutoSortMenuProps> = ({ onSelect, compact = false }) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`flex items-center gap-1 rounded-full font-medium border border-slate-200/70 dark:border-slate-700/70 text-slate-600 dark:text-slate-300 hover:text-accent hover:border-accent/50 bg-white/80 dark:bg-slate-800/80 transition-colors ${compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'}`}
        title={t('dashboard.autoSort')}
      >
        <ArrowDownWideNarrow size={compact ? 11 : 12} />
        <span className="hidden sm:inline">{t('dashboard.autoSort')}</span>
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-1.5 z-50 w-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xl py-1"
        >
          {PRESET_OPTIONS.map((option) => (
            <button
              key={option.preset}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSelect(option.preset);
              }}
              className="w-full text-left px-3 py-1.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-accent transition-colors"
            >
              {t(option.labelKey)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default AutoSortMenu;
