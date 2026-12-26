import React from 'react';
import { Check, Eye, Undo2 } from 'lucide-react';
import type { SiteSettings } from '../../../types';
import { currentLayout, layoutIds, layouts, palettes } from '../../../utils/appearance';
import { useI18n } from '../../../i18n';

type Props = {
  settings: SiteSettings;
  original: SiteSettings;
  apply: (patch: Partial<SiteSettings>) => void;
  peek?: (active: boolean) => void;
};

export default function AppearancePresets({ settings, original, apply, peek }: Props) {
  const { t } = useI18n();
  const active = currentLayout(settings);
  const restore = () => apply({
    cardStyle: original.cardStyle, showGreeting: original.showGreeting ?? true,
    showClock: original.showClock ?? true, showClockSeconds: original.showClockSeconds ?? true,
    showHitokoto: original.showHitokoto ?? true, accentColor: original.accentColor ?? '99 102 241'
  });
  return <section className="appearance-presets space-y-4">
    <div className="flex flex-wrap items-center gap-3">
      <h3 className="text-sm font-semibold mr-auto">{t('looks.layout')}</h3>
      <button type="button" className="flex items-center gap-1 text-xs" onClick={restore}>
        <Undo2 size={14}/>{t('looks.restore')}
      </button>
      {peek && <button type="button" className="flex items-center gap-1 text-xs select-none touch-none"
        title={t('settings.width.peekTitle')} onPointerDown={() => peek(true)}
        onKeyDown={e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); peek(true); } }}
        onKeyUp={() => peek(false)} onBlur={() => peek(false)}>
        <Eye size={14}/>{t('settings.width.peek')}
      </button>}
    </div>
    <div className="preset-grid" role="group" aria-label={t('looks.layout')}>
      {layoutIds.map(id => <button key={id} type="button" className="preset-layout"
        aria-pressed={active === id} onClick={() => apply(layouts[id])}>
        <span className="preset-sample" data-layout={id} aria-hidden="true">
          <span/><span/><span/><span/><span/><span/>
        </span>
        <span className="flex items-center gap-1 font-semibold">{t(`looks.${id}`)}
          {active === id && <Check size={14} aria-hidden="true"/>}</span>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">{t(`looks.${id}Hint`)}</span>
      </button>)}
    </div>
    <h3 className="text-sm font-semibold">{t('looks.palette')}</h3>
    <div role="group" aria-label={t('looks.palette')} className="palette-grid">
      {palettes.map(({id, rgb}) => <button key={id} type="button" aria-pressed={settings.accentColor === rgb}
        className="palette-chip" style={{ '--swatch': 'rgb(' + rgb + ')' } as React.CSSProperties}
        onClick={() => apply({ accentColor: rgb })}>
        <span aria-hidden="true">{settings.accentColor === rgb && <Check size={16}/>}</span>
        {t(`looks.${id}`)}
      </button>)}
    </div>
    <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{t('looks.help')}</p>
  </section>;
}
