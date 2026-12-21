import React from 'react';
import { CardStyle, LinkItem } from '../../types';
import { useI18n } from '../../i18n';

const ROWS_PER_BLOCK = 6;
const PRELOAD_MARGIN = '600px 0px';

interface ProgressiveLinkGridProps {
  links: LinkItem[];
  cardStyle: CardStyle;
  gridStyle: React.CSSProperties;
  gapClassName: string;
  scrollRoot: React.RefObject<HTMLDivElement | null>;
  renderCard: (link: LinkItem) => React.ReactNode;
}

const estimateBlockHeight = (links: LinkItem[], columns: number, gap: number, cardStyle: CardStyle): number => {
  let height = 0;
  for (let start = 0; start < links.length; start += columns) {
    const row = links.slice(start, start + columns);
    const baseHeight = cardStyle === 'detailed' ? 90 : cardStyle === 'compact' ? 86 : 66;
    const rowHeight = Math.max(...row.map(link => baseHeight
      + (cardStyle === 'detailed' && link.description ? 46 : 0)
      + (cardStyle !== 'compact' && link.tags?.length ? 26 : 0)));
    height += rowHeight + (start > 0 ? gap : 0);
  }
  return height;
};

const ProgressiveLinkGrid: React.FC<ProgressiveLinkGridProps> = ({ links, cardStyle, gridStyle, gapClassName, scrollRoot, renderCard }) => {
  const { t } = useI18n();
  const gridRef = React.useRef<HTMLDivElement>(null);
  const [layout, setLayout] = React.useState({ columns: 1, gap: 16 });
  const [mountedBlocks, setMountedBlocks] = React.useState<Set<number>>(() => new Set());
  const focusBlockRef = React.useRef<number | null>(null);
  const blockSize = layout.columns * ROWS_PER_BLOCK;
  const blocks = React.useMemo(() => {
    const result: LinkItem[][] = [];
    for (let start = 0; start < links.length; start += blockSize) {
      result.push(links.slice(start, start + blockSize));
    }
    return result;
  }, [links, blockSize]);

  React.useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const measure = () => {
      const style = getComputedStyle(grid);
      const columns = Math.max(1, style.gridTemplateColumns.trim().split(/\s+/).length);
      const gap = Number.parseFloat(style.rowGap) || 0;
      setLayout(previous => previous.columns === columns && previous.gap === gap ? previous : { columns, gap });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [gridStyle, gapClassName]);

  const mountBlock = React.useCallback((index: number) => {
    setMountedBlocks(previous => previous.has(index) ? previous : new Set(previous).add(index));
  }, []);

  React.useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const placeholders = grid.querySelectorAll<HTMLElement>('[data-progressive-placeholder]');
    if (typeof IntersectionObserver === 'undefined') {
      setMountedBlocks(new Set(blocks.map((_, index) => index)));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting);
      if (!visible.length) return;
      const indices = visible.map(entry => {
        observer.unobserve(entry.target);
        return Number((entry.target as HTMLElement).dataset.progressivePlaceholder);
      });
      setMountedBlocks(previous => {
        const next = new Set(previous);
        indices.forEach(index => next.add(index));
        return next.size === previous.size ? previous : next;
      });
    }, { root: scrollRoot.current, rootMargin: PRELOAD_MARGIN });
    placeholders.forEach(placeholder => observer.observe(placeholder));
    return () => observer.disconnect();
  }, [blocks, scrollRoot]);

  React.useLayoutEffect(() => {
    const index = focusBlockRef.current;
    if (index === null || !mountedBlocks.has(index)) return;
    focusBlockRef.current = null;
    gridRef.current?.querySelector<HTMLElement>(`[data-progressive-block="${index}"] a, [data-progressive-block="${index}"] button`)?.focus({ preventScroll: true });
  }, [mountedBlocks]);

  return (
    <div ref={gridRef} className={`grid ${gapClassName}`} style={gridStyle}>
      {blocks.map((block, index) => mountedBlocks.has(index) ? (
        <div key={index} className="contents" data-progressive-block={index}>
          {block.map(renderCard)}
        </div>
      ) : (
        <button
          key={index}
          type="button"
          aria-label={t('common.loading')}
          data-progressive-placeholder={index}
          className="col-span-full rounded-xl text-xs text-slate-400 focus-visible:ring-2 focus-visible:ring-accent/50"
          style={{ minHeight: estimateBlockHeight(block, layout.columns, layout.gap, cardStyle) }}
          onFocus={() => { focusBlockRef.current = index; mountBlock(index); }}
          onClick={() => mountBlock(index)}
        >
          {t('common.loading')}
        </button>
      ))}
    </div>
  );
};

export default ProgressiveLinkGrid;
