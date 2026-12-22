import React from 'react';
import { CardStyle, LinkItem } from '../../types';
import { useI18n } from '../../i18n';
import { getProgressiveBlockSize } from '../../utils/progressiveGrid';

// 不提前扩展视口：进入视口再按块挂载，避免高密度网格首屏一次多挂一整批。
const PRELOAD_MARGIN = '0px 0px';
const EMPTY_MOUNTED_BLOCKS = new Set<number>();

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
  const [mountedState, setMountedState] = React.useState<{ blockSize: number; indices: Set<number> }>(() => ({
    blockSize: 0,
    indices: new Set(),
  }));
  const focusBlockRef = React.useRef<number | null>(null);
  const blockSize = getProgressiveBlockSize(layout.columns);
  const mountedBlocks = mountedState.blockSize === blockSize ? mountedState.indices : EMPTY_MOUNTED_BLOCKS;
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

  const mountBlocks = React.useCallback((indices: number[]) => {
    if (indices.length === 0) return;
    setMountedState(previous => {
      const base = previous.blockSize === blockSize ? previous.indices : new Set<number>();
      const next = new Set(base);
      let changed = previous.blockSize !== blockSize;
      indices.forEach(index => {
        if (!next.has(index)) {
          next.add(index);
          changed = true;
        }
      });
      return changed ? { blockSize, indices: next } : previous;
    });
  }, [blockSize]);

  React.useEffect(() => {
    setMountedState(previous => previous.blockSize === blockSize ? previous : { blockSize, indices: new Set() });
  }, [blockSize]);

  React.useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const placeholders = grid.querySelectorAll<HTMLElement>('[data-progressive-placeholder]');
    if (typeof IntersectionObserver === 'undefined') {
      mountBlocks(blocks.map((_, index) => index));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      const visible = entries.filter(entry => entry.isIntersecting);
      if (!visible.length) return;
      const indices = visible.map(entry => {
        observer.unobserve(entry.target);
        return Number((entry.target as HTMLElement).dataset.progressivePlaceholder);
      });
      mountBlocks(indices);
    }, { root: scrollRoot.current, rootMargin: PRELOAD_MARGIN });
    placeholders.forEach(placeholder => observer.observe(placeholder));
    return () => observer.disconnect();
  }, [blocks, scrollRoot, mountBlocks]);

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
          onFocus={() => { focusBlockRef.current = index; mountBlocks([index]); }}
          onClick={() => mountBlocks([index])}
        >
          {t('common.loading')}
        </button>
      ))}
    </div>
  );
};

export default ProgressiveLinkGrid;
