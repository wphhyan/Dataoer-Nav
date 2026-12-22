import React, { useMemo, useState } from 'react';
import { Keyboard, BookmarkPlus, Shield, Code2, Copy, Check, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';
import { GITHUB_REPO_URL } from '../../utils/constants';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: '⌘ / Ctrl + K', id: 'shortcut.commandPalette' },
  { keys: '/', id: 'shortcut.focusSearch' },
  { keys: 'N', id: 'shortcut.newLink' },
  { keys: '1 – 9', id: 'shortcut.jumpCategory' },
  { keys: '?', id: 'shortcut.help' },
  { keys: 'Esc', id: 'shortcut.escape' }
];

const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose }) => {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, onClose);
  const bookmarklet = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const target = `${window.location.origin}/?add_url=`;
    return `javascript:(function(){window.open('${target}'+encodeURIComponent(location.href)+'&add_title='+encodeURIComponent(document.title),'_blank');})()`;
  }, []);

  if (!isOpen) return null;

  const copyBookmarklet = async () => {
    try {
      await navigator.clipboard.writeText(bookmarklet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('help.title')}
        tabIndex={-1}
        className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl outline-none"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-heading flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 sticky top-0 bg-white dark:bg-slate-900">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">{t('help.title')}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5 space-y-5 text-xs">
          <section>
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-2">
              <Keyboard size={14} className="text-accent" /> {t('help.shortcuts')}
            </h4>
            <ul className="space-y-1.5">
              {SHORTCUTS.map(item => (
                <li key={item.keys} className="flex items-center justify-between gap-4">
                  <span className="text-slate-600 dark:text-slate-300">{t(item.id)}</span>
                  <kbd className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[11px] text-slate-500 dark:text-slate-300">
                    {item.keys}
                  </kbd>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-2">
              <BookmarkPlus size={14} className="text-accent" /> {t('help.bookmarklet')}
            </h4>
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{t('help.bookmarkletHint')}</p>
            <div className="flex items-center gap-2 mt-2">
              <a
                href={bookmarklet}
                onClick={(event) => event.preventDefault()}
                draggable
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-dashed border-accent/40 bg-accent/5 text-accent font-semibold truncate cursor-grab"
                title={bookmarklet}
              >
                {t('help.bookmarkletLabel')}
              </a>
              <button
                type="button"
                onClick={() => void copyBookmarklet()}
                aria-label={t('help.copyBookmarklet')}
                className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-accent"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>
          </section>

          <section>
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-2">
              <Code2 size={14} className="text-accent" /> {t('help.api')}
            </h4>
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{t('help.apiHint')}</p>
          </section>

          <section>
            <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-2">
              <Shield size={14} className="text-accent" /> {t('help.security')}
            </h4>
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{t('help.securityHint')}</p>
          </section>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:underline"
            >
              GitHub · Dataoer Nav
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default HelpModal;
