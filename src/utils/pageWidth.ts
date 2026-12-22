import { CardStyle } from '../types';
import { getLanguage, translate, type Language } from '../i18n';

export const CONTENT_WIDTH_MIN = 960;
export const CONTENT_WIDTH_MAX = 2400;
export const CONTENT_WIDTH_STEP = 40;
export const CONTENT_WIDTH_DEFAULT = 1600;
export const CONTENT_WIDTH_FULL = 0;
export const CONTENT_WIDTH_SLIDER_MAX = 2440;
export const CONTENT_WIDTH_CSS_VAR = '--content-max-width';
export const MAIN_SCROLL_CONTAINER_ID = 'ynav-main-scroll';

export interface ContentWidthPreset {
  value: number;
  label: string;
  shortLabel: string;
}

export const CONTENT_WIDTH_PRESETS: ContentWidthPreset[] = [
  { value: 1200, label: '紧凑', shortLabel: '1200' },
  { value: 1600, label: '标准', shortLabel: '1600' },
  { value: 1920, label: '宽屏', shortLabel: '1920' },
  { value: 2240, label: '超宽', shortLabel: '2240' },
  { value: CONTENT_WIDTH_FULL, label: '铺满', shortLabel: '铺满' }
];

export const CARD_GRID_MIN_WIDTH: Record<CardStyle, number> = {
  detailed: 182,
  simple: 182,
  compact: 116
};

export const CARD_GRID_GAP: Record<CardStyle, number> = {
  detailed: 12,
  simple: 12,
  compact: 12
};

/**
 * 归一化主内容区最大宽度：
 * - 0 代表不限宽（铺满 100%）
 * - 合法像素值限制在 [960, 2400]
 * - 无效或缺失时回退默认 1600px
 */
export function normalizeContentMaxWidth(value: unknown): number {
  if (value === CONTENT_WIDTH_FULL) return CONTENT_WIDTH_FULL;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return CONTENT_WIDTH_DEFAULT;
  }
  return Math.min(CONTENT_WIDTH_MAX, Math.max(CONTENT_WIDTH_MIN, Math.round(value)));
}

export function contentWidthToSliderValue(width: number): number {
  const normalized = normalizeContentMaxWidth(width);
  return normalized === CONTENT_WIDTH_FULL ? CONTENT_WIDTH_SLIDER_MAX : normalized;
}

export function sliderValueToContentWidth(sliderValue: number): number {
  if (!Number.isFinite(sliderValue)) return CONTENT_WIDTH_DEFAULT;
  return sliderValue >= CONTENT_WIDTH_SLIDER_MAX
    ? CONTENT_WIDTH_FULL
    : normalizeContentMaxWidth(sliderValue);
}

export function getContentMaxWidthCss(width?: number): string {
  const normalized = normalizeContentMaxWidth(width);
  return normalized === CONTENT_WIDTH_FULL ? 'none' : `${normalized}px`;
}

export function formatContentWidthLabel(width?: number, language: Language = getLanguage()): string {
  const normalized = normalizeContentMaxWidth(width);
  return normalized === CONTENT_WIDTH_FULL ? translate('settings.width.labelFull', language) : `${normalized}px`;
}

export function formatContentWidthPresetLabel(width: number, language: Language = getLanguage()): string {
  return translate(`settings.width.preset.${normalizeContentMaxWidth(width)}`, language);
}

export function formatContentWidthPresetShortLabel(width: number, language: Language = getLanguage()): string {
  return normalizeContentMaxWidth(width) === CONTENT_WIDTH_FULL
    ? translate('settings.width.full', language)
    : String(width);
}

export function applyContentMaxWidthCssVar(width?: number): void {
  if (typeof document === 'undefined') return;
  const normalized = normalizeContentMaxWidth(width);
  const expansion = normalized === CONTENT_WIDTH_FULL ? 1 : Math.max(0, normalized - CONTENT_WIDTH_DEFAULT) / (CONTENT_WIDTH_MAX - CONTENT_WIDTH_DEFAULT);
  const root = document.documentElement.style;
  root.setProperty(CONTENT_WIDTH_CSS_VAR, getContentMaxWidthCss(normalized));
  root.setProperty('--nav-extra-width', `${expansion * 48}vw`);
  root.setProperty('--wide-card-min', normalized === CONTENT_WIDTH_FULL ? '100%' : `${getWideCardMinWidth(normalized)}px`);
}

/**
 * 使用 CSS Grid auto-fill + 卡片最小基准宽，使每行列数随容器真实可用宽度自动增减，
 * 同时保证卡片稀疏时不拉伸铺满整行。
 */
function getWideCardMinWidth(width: number): number {
  return width > CONTENT_WIDTH_DEFAULT ? 182 + (width - CONTENT_WIDTH_DEFAULT) * 0.9 : 0;
}

export function getCardGridTemplateColumns(cardStyle: CardStyle): string {
  switch (cardStyle) {
    case 'compact':
      return 'repeat(auto-fill, minmax(min(100%, max(clamp(100px, 28vw, 116px), var(--wide-card-min, 0px))), 1fr))';
    default:
      return 'repeat(auto-fill, minmax(min(100%, max(clamp(148px, (100% - 60px) / 6, 182px), (100% - 84px) / 8, var(--wide-card-min, 0px))), 1fr))';
  }
}

export function estimateGridColumns(containerWidthPx: number, cardStyle: CardStyle, widthSetting = CONTENT_WIDTH_DEFAULT): number {
  if (!Number.isFinite(containerWidthPx) || containerWidthPx <= 0) return 1;
  if (widthSetting === CONTENT_WIDTH_FULL) return 1;
  const isNarrowCompact = cardStyle === 'compact' && containerWidthPx < 420;
  const minWidth = cardStyle === 'compact'
    ? (isNarrowCompact ? 100 : CARD_GRID_MIN_WIDTH.compact)
    : Math.min(CARD_GRID_MIN_WIDTH[cardStyle], Math.max(148, (containerWidthPx - 60) / 6));
  const gap = isNarrowCompact ? 10 : CARD_GRID_GAP[cardStyle];
  const columns = Math.max(1, Math.floor((containerWidthPx + gap) / (Math.max(minWidth, getWideCardMinWidth(widthSetting)) + gap)));
  return cardStyle === 'compact' ? columns : Math.min(8, columns);
}

export function measureAvailableContentWidth(): number | null {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;
  const el = document.getElementById(MAIN_SCROLL_CONTAINER_ID);
  if (!el) return null;
  const style = window.getComputedStyle(el);
  const padLeft = Number.parseFloat(style.paddingLeft) || 0;
  const padRight = Number.parseFloat(style.paddingRight) || 0;
  const inner = el.clientWidth - padLeft - padRight;
  return Math.max(0, Math.round(inner));
}

export function getEffectiveRenderedWidth(
  contentMaxWidth: number,
  availableWidth: number | null
): number | null {
  const normalized = normalizeContentMaxWidth(contentMaxWidth);
  if (availableWidth !== null && Number.isFinite(availableWidth) && availableWidth > 0) {
    return normalized === CONTENT_WIDTH_FULL
      ? availableWidth
      : Math.min(availableWidth, normalized);
  }
  return normalized === CONTENT_WIDTH_FULL ? null : normalized;
}
