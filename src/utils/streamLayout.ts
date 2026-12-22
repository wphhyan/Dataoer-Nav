import { CardStyle, Category, LinkItem } from '../types';
import { getChildCategories, getTopLevelCategories } from './categoryTree';
import { PRIVATE_CATEGORY_ID } from './constants';
import { estimateGridColumns, normalizeContentMaxWidth } from './pageWidth';
import { buildSubgroupCollapseKey } from './subgroupCollapse';

export const STREAM_SECTION_ID_PREFIX = 'stream-section-';
export const STREAM_COLLAPSE_SCOPE = '__stream__';
export const STREAM_ANCHOR_GAP = 16;

export interface StreamSubcategoryBlock {
  category: Category;
  links: LinkItem[];
}

export interface StreamCategorySection {
  category: Category;
  ownLinks: LinkItem[];
  children: StreamSubcategoryBlock[];
  totalCount: number;
}

export interface StreamAnchorPosition {
  id: string;
  top: number;
}

export interface ResolveActiveStreamAnchorParams {
  anchors: StreamAnchorPosition[];
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  activationOffset?: number;
}

export function getStreamSectionDomId(anchorId: string): string {
  return `${STREAM_SECTION_ID_PREFIX}${anchorId}`;
}

export function getStreamCollapseKey(categoryId: string): string {
  return buildSubgroupCollapseKey(STREAM_COLLAPSE_SCOPE, categoryId);
}

export const getStreamAnchorScrollTop = (anchorTop: number, clientHeight: number, scrollHeight: number): number =>
  Math.max(0, Math.min(anchorTop - STREAM_ANCHOR_GAP, scrollHeight - clientHeight));

export const getStreamTailHeight = (lastAnchorTop: number, tailTop: number, clientHeight: number): number =>
  Math.max(0, Math.ceil(lastAnchorTop - STREAM_ANCHOR_GAP + clientHeight - tailTop));

const sortCategoryLinks = (links: LinkItem[]): LinkItem[] =>
  links.slice().sort((a, b) => {
    const aOrder = a.order !== undefined ? a.order : a.createdAt;
    const bOrder = b.order !== undefined ? b.order : b.createdAt;
    return aOrder - bOrder;
  });

/**
 * 构建瀑布流浏览模式下的两级分类区块列表。
 * 顺序严格对齐侧边栏的分类树，并保留空分类以确保菜单锚点始终可达。
 */
export function buildStreamSections(
  categories: Category[],
  links: LinkItem[]
): StreamCategorySection[] {
  const bucketMap = new Map<string, LinkItem[]>();
  for (const link of links) {
    const list = bucketMap.get(link.categoryId);
    if (list) {
      list.push(link);
    } else {
      bucketMap.set(link.categoryId, [link]);
    }
  }

  const getSortedBucket = (categoryId: string): LinkItem[] => {
    const bucket = bucketMap.get(categoryId);
    return bucket ? sortCategoryLinks(bucket) : [];
  };

  const sections: StreamCategorySection[] = [];
  const placedIds = new Set<string>();

  for (const parent of getTopLevelCategories(categories)) {
    const ownLinks = getSortedBucket(parent.id);
    const childCategories = getChildCategories(categories, parent.id);
    const children: StreamSubcategoryBlock[] = childCategories.map((child) => {
      placedIds.add(child.id);
      return {
        category: child,
        links: getSortedBucket(child.id),
      };
    });
    const childrenCount = children.reduce((sum, child) => sum + child.links.length, 0);

    placedIds.add(parent.id);
    sections.push({
      category: parent,
      ownLinks,
      children,
      totalCount: ownLinks.length + childrenCount,
    });
  }

  // 兜底：存在异常三级嵌套或未归位节点时，追加在末尾作为独立区块
  for (const cat of categories) {
    if (placedIds.has(cat.id)) continue;
    const ownLinks = getSortedBucket(cat.id);
    placedIds.add(cat.id);
    sections.push({
      category: cat,
      ownLinks,
      children: [],
      totalCount: ownLinks.length,
    });
  }

  return sections;
}

/**
 * 按屏幕自上而下的视觉顺序收集展开区块内的链接 ID，供 Shift 连选与全选使用。
 */
export function collectStreamVisualLinkIds(
  sections: StreamCategorySection[],
  collapsedKeys?: Set<string>
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const pushLink = (link: LinkItem) => {
    if (seen.has(link.id)) return;
    seen.add(link.id);
    result.push(link.id);
  };

  for (const section of sections) {
    if (collapsedKeys?.has(getStreamCollapseKey(section.category.id))) {
      continue;
    }
    section.ownLinks.forEach(pushLink);
    for (const child of section.children) {
      if (collapsedKeys?.has(getStreamCollapseKey(child.category.id))) {
        continue;
      }
      child.links.forEach(pushLink);
    }
  }

  return result;
}

/**
 * 根据当前滚动位置计算应当高亮的锚点 ID（ScrollSpy）。
 */
export function resolveActiveStreamAnchor({
  anchors,
  scrollTop,
  clientHeight,
  scrollHeight,
  activationOffset = 96,
}: ResolveActiveStreamAnchorParams): string | null {
  if (anchors.length === 0) return null;
  if (scrollTop <= 8) return anchors[0].id;
  if (scrollHeight > clientHeight + 8 && scrollTop + clientHeight >= scrollHeight - 16) {
    return anchors[anchors.length - 1].id;
  }

  const threshold = scrollTop + activationOffset;
  let activeId = anchors[0].id;
  for (const anchor of anchors) {
    if (anchor.top <= threshold) {
      activeId = anchor.id;
    } else {
      break;
    }
  }
  return activeId;
}

/**
 * 当子分类处于侧边栏收起或父级折叠态时，高亮回退到其父分类，避免侧边栏高亮消失。
 */
export function resolveSidebarHighlightId(
  activeId: string,
  categories: Category[],
  collapsedParentIds: Set<string>,
  isSidebarCollapsed: boolean
): string {
  if (activeId === 'all' || activeId === PRIVATE_CATEGORY_ID) {
    return activeId;
  }

  const current = categories.find((cat) => cat.id === activeId);
  if (!current?.parentId || current.parentId === current.id) {
    return activeId;
  }

  const parentExists = categories.some((cat) => cat.id === current.parentId);
  if (!parentExists) {
    return activeId;
  }

  if (isSidebarCollapsed || collapsedParentIds.has(current.parentId)) {
    return current.parentId;
  }

  return activeId;
}

export interface EstimateStreamSectionHeightParams {
  ownCount: number;
  children?: Array<{ count: number; collapsed?: boolean }>;
  cardStyle: CardStyle;
  isParentCollapsed?: boolean;
  contentMaxWidth?: number;
}

const STREAM_SECTION_MIN_HEIGHT = 64;
const STREAM_SECTION_MAX_HEIGHT = 6000;

/**
 * 为瀑布流区块的 content-visibility: auto 提供接近真实高度的预估占位值，
 * 减少滚动进出视口时的滚动条总高度跳变。
 */
export function estimateStreamSectionHeight({
  ownCount,
  children = [],
  cardStyle,
  isParentCollapsed = false,
  contentMaxWidth,
}: EstimateStreamSectionHeightParams): number {
  if (isParentCollapsed) {
    return STREAM_SECTION_MIN_HEIGHT;
  }

  let cols: number;
  if (contentMaxWidth === undefined) {
    cols = cardStyle === 'compact' ? 7 : 4;
  } else {
    const normalized = normalizeContentMaxWidth(contentMaxWidth);
    cols = estimateGridColumns(normalized === 0 ? 1920 : normalized, cardStyle, normalized);
  }
  const rowHeight = cardStyle === 'detailed' ? 136 : cardStyle === 'compact' ? 108 : 76;

  let estimated = 72;
  if (ownCount > 0) {
    estimated += Math.ceil(ownCount / cols) * rowHeight;
  } else if (children.length === 0) {
    estimated += 52;
  }

  for (const child of children) {
    estimated += 56;
    if (child.collapsed) continue;
    if (child.count > 0) {
      estimated += Math.ceil(child.count / cols) * rowHeight;
    } else {
      estimated += 48;
    }
  }

  return Math.max(STREAM_SECTION_MIN_HEIGHT, Math.min(STREAM_SECTION_MAX_HEIGHT, estimated));
}
