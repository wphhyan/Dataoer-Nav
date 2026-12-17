import React, { useState, useEffect } from 'react';
import { X, ArrowRight, ArrowLeft, Plus, Upload, Compass, Languages, Palette, Shield, Keyboard } from 'lucide-react';
import { CardStyle } from '../../types';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';

interface WelcomeWizardProps {
  isOpen: boolean;
  onClose: () => void;
  siteMode: 'personal' | 'webmaster';
  themeMode: 'light' | 'dark' | 'system';
  onChangeLanguage: (language: 'zh' | 'en') => void;
  onChangeSiteMode: (mode: 'personal' | 'webmaster') => void;
  onSetTheme: (mode: 'light' | 'dark' | 'system') => void;
  onFinish: (action: 'add' | 'import' | null) => void;
}

const SHORTCUT_KEYS = [
  { keys: '⌘ / Ctrl + K', id: 'shortcut.commandPalette' },
  { keys: '/', id: 'shortcut.focusSearch' },
  { keys: 'N', id: 'shortcut.newLink' },
  { keys: '1 – 9', id: 'shortcut.jumpCategory' },
  { keys: '?', id: 'shortcut.help' },
  { keys: 'Esc', id: 'shortcut.escape' }
];

const WelcomeWizard: React.FC<WelcomeWizardProps> = ({
  isOpen,
  onClose,
  siteMode,
  themeMode,
  onChangeLanguage,
  onChangeSiteMode,
  onSetTheme,
  onFinish
}) => {
  const { language, t } = useI18n();
  const [step, setStep] = useState(0);
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, onClose);

  useEffect(() => {
    if (isOpen) setStep(0);
  }, [isOpen]);

  if (!isOpen) return null;

  const chooseAction = (action: 'add' | 'import' | null) => {
    onFinish(action);
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ynav-welcome-title"
        tabIndex={-1}
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden outline-none"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-accent/10 text-accent flex items-center justify-center text-sm font-black">D</span>
            <div>
              <h2 id="ynav-welcome-title" className="text-sm font-bold text-slate-800 dark:text-slate-100">
                {t('welcome.title')}
              </h2>
              <p className="text-[11px] text-slate-400 dark:text-slate-500">{t('welcome.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {step === 0 && (
            <>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                  <Languages size={14} /> {t('welcome.language')}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { value: 'zh' as const, label: '中文' },
                    { value: 'en' as const, label: 'English' }
                  ]).map(option => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => onChangeLanguage(option.value)}
                      aria-pressed={language === option.value}
                      className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                        language === option.value
                          ? 'bg-accent/10 border-accent/40 text-accent'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                  <Palette size={14} /> {t('welcome.theme')}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { value: 'light' as const, id: 'welcome.light' },
                    { value: 'dark' as const, id: 'welcome.dark' },
                    { value: 'system' as const, id: 'welcome.system' }
                  ]).map(option => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => onSetTheme(option.value)}
                      aria-pressed={themeMode === option.value}
                      className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors ${
                        themeMode === option.value
                          ? 'bg-accent/10 border-accent/40 text-accent'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {t(option.id)}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                  <Shield size={14} /> {language === 'en' ? 'Site mode' : '站点模式'}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeSiteMode('personal')}
                    aria-pressed={siteMode === 'personal'}
                    className={`px-3 py-2.5 rounded-xl text-left border transition-colors ${
                      siteMode === 'personal' ? 'bg-accent/10 border-accent/40' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">{language === 'en' ? 'Personal' : '个人自用'}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{language === 'en' ? 'Requires the sync password' : '需要同步密码才能访问'}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeSiteMode('webmaster')}
                    aria-pressed={siteMode === 'webmaster'}
                    className={`px-3 py-2.5 rounded-xl text-left border transition-colors ${
                      siteMode === 'webmaster' ? 'bg-accent/10 border-accent/40' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">{language === 'en' ? 'Public read-only' : '公开只读'}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">{language === 'en' ? 'Visitors see public links' : '访客可浏览公开链接'}</div>
                  </button>
                </div>
              </div>
            </>
          )}

          {step === 1 && (
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">{t('welcome.startTitle')}</h3>
              {([
                { action: 'add' as const, icon: Plus, title: t('welcome.addFirst'), hint: t('welcome.addFirstHint') },
                { action: 'import' as const, icon: Upload, title: t('welcome.importBookmarks'), hint: t('welcome.importBookmarksHint') },
                { action: null, icon: Compass, title: t('welcome.browseFirst'), hint: t('welcome.browseFirstHint') }
              ]).map(item => {
                const IconComponent = item.icon;
                return (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => chooseAction(item.action)}
                    className="w-full flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 hover:border-accent/50 hover:bg-accent/5 text-left transition-colors"
                  >
                    <span className="w-9 h-9 rounded-lg bg-accent/10 text-accent flex items-center justify-center shrink-0">
                      <IconComponent size={16} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">{item.title}</span>
                      <span className="block text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">{item.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Keyboard size={15} className="text-accent" /> {t('welcome.helpTitle')}
              </h3>
              <ul className="space-y-2">
                {SHORTCUT_KEYS.map(item => (
                  <li key={item.keys} className="flex items-center justify-between gap-4 text-xs">
                    <span className="text-slate-600 dark:text-slate-300">{t(item.id)}</span>
                    <kbd className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-[11px] text-slate-500 dark:text-slate-300">
                      {item.keys}
                    </kbd>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
          >
            {t('welcome.skip')}
          </button>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep(prev => prev - 1)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ArrowLeft size={13} /> {t('welcome.back')}
              </button>
            )}
            {step < 2 ? (
              <button
                type="button"
                onClick={() => setStep(prev => prev + 1)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90"
              >
                {t('welcome.next')} <ArrowRight size={13} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => chooseAction(null)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-900 dark:bg-accent text-white hover:bg-slate-800 dark:hover:bg-accent/90"
              >
                {t('welcome.finish')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default WelcomeWizard;
