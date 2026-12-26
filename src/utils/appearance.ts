import type { SiteSettings } from '../types';

export const palettes = [
  { id: 'mist', rgb: '73 101 125' },
  { id: 'sage', rgb: '75 105 91' },
  { id: 'clay', rgb: '142 88 74' },
  { id: 'iris', rgb: '111 92 135' },
  { id: 'sand', rgb: '125 99 64' },
] as const;

export function paletteFor(accent?: string) {
  return palettes.find(item => item.rgb === accent)?.id;
}

type LayoutOptions = Required<Pick<SiteSettings, 'cardStyle' | 'showGreeting' | 'showClock' | 'showClockSeconds' | 'showHitokoto'>>;
export const layouts = {
  classic: { cardStyle: 'detailed', showGreeting: true, showClock: true, showClockSeconds: true, showHitokoto: true },
  compact: { cardStyle: 'compact', showGreeting: false, showClock: true, showClockSeconds: false, showHitokoto: false },
  minimal: { cardStyle: 'simple', showGreeting: false, showClock: false, showClockSeconds: false, showHitokoto: false },
} as const satisfies Record<string, LayoutOptions>;

export const layoutIds = Object.keys(layouts) as (keyof typeof layouts)[];

export function currentLayout(settings: Partial<SiteSettings>) {
  return layoutIds.find(id => {
    const option = layouts[id];
    return option.cardStyle === (settings.cardStyle ?? 'detailed') &&
      option.showGreeting === (settings.showGreeting ?? true) &&
      option.showClock === (settings.showClock ?? true) &&
      (!option.showClock || option.showClockSeconds === (settings.showClockSeconds ?? true)) &&
      option.showHitokoto === (settings.showHitokoto ?? true);
  });
}
