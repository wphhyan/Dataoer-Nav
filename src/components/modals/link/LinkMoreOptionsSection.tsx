import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { normalizeHexColor } from '../../../utils/iconTone';
import { MAX_LINK_NOTE_LENGTH } from '../../../utils/linkHelpers';
import { useI18n } from '../../../i18n';

interface LinkMoreOptionsSectionProps {
  showMoreOptions: boolean;
  extraTags: string[];
  note: string;
  iconToneInput: string;
  onToggleMoreOptions: () => void;
  onNoteChange: (value: string) => void;
  onTonePickerChange: (value: string) => void;
  onToneInputChange: (value: string) => void;
  onToneAuto: () => void;
}

const LinkMoreOptionsSection: React.FC<LinkMoreOptionsSectionProps> = ({
  showMoreOptions,
  extraTags,
  note,
  iconToneInput,
  onToggleMoreOptions,
  onNoteChange,
  onTonePickerChange,
  onToneInputChange,
  onToneAuto
}) => {
  const { t } = useI18n();

  return (
    <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/60 dark:bg-slate-800/30 overflow-hidden">
      <button
        type="button"
        onClick={onToggleMoreOptions}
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
              onChange={(e) => onNoteChange(e.target.value)}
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
              onChange={(e) => onTonePickerChange(e.target.value)}
              className="h-8 w-8 rounded-md border border-slate-200 dark:border-slate-700 bg-transparent cursor-pointer"
              aria-label={t('linkModal.pickIconToneAria')}
            />
            <input
              type="text"
              value={iconToneInput}
              onChange={(e) => onToneInputChange(e.target.value)}
              placeholder="#RRGGBB"
              className="w-24 px-2 py-1.5 bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-md text-[11px] text-slate-600 dark:text-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all font-mono"
            />
            <button
              type="button"
              onClick={onToneAuto}
              className="px-2.5 py-1.5 rounded-md text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              {t('linkModal.autoTone')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default LinkMoreOptionsSection;
