import { generateId } from './id';
import { PRIVATE_CATEGORY_ID } from './constants';
import { Category, LinkItem } from '../types';
import { getChildCategories, getTopLevelCategories, isTopLevelCategory } from './categoryTree';
import { sanitizeLinkRoutes } from './linkRoutes';
import { isSafeHttpUrl } from './urlSafety';

export interface SelectiveExportOptions {
  links: LinkItem[];
  categories: Category[];
  selectedCategoryIds: string[];
  includeHidden?: boolean;
  includeNotes?: boolean;
  appVersion?: string;
}

export interface SelectiveExportPayload {
  format: 'dataoer-nav-export';
  schemaVersion: 1;
  exportedAt: string;
  appVersion?: string;
  categories: Category[];
  links: LinkItem[];
}

/**
 * 按勾选分类生成干净的 JSON 分享/导出数据。
 * 自动保护私密配置（不含 AI/隐私分组/密码），按开关过滤隐藏项和备注，并自动补全选中子分类的父级。
 */
export function buildSelectiveExportPayload({
  links,
  categories,
  selectedCategoryIds,
  includeHidden = false,
  includeNotes = false,
  appVersion
}: SelectiveExportOptions): SelectiveExportPayload {
  const hiddenCategoryIds = new Set<string>();
  categories.forEach((cat) => {
    if (!cat.hidden) return;
    hiddenCategoryIds.add(cat.id);
    getChildCategories(categories, cat.id).forEach((child) => hiddenCategoryIds.add(child.id));
  });

  const allowedCategoryIds = new Set<string>();
  categories.forEach((cat) => {
    if (includeHidden || !hiddenCategoryIds.has(cat.id)) {
      allowedCategoryIds.add(cat.id);
    }
  });

  const selectedSet = new Set(
    selectedCategoryIds.filter((id) => allowedCategoryIds.has(id))
  );

  // 若选了子分类但没选其父分类，自动带上父分类以保持完整的二级树结构
  const exportedCategoryIds = new Set(selectedSet);
  categories.forEach((cat) => {
    if (!exportedCategoryIds.has(cat.id)) return;
    if (cat.parentId && allowedCategoryIds.has(cat.parentId)) {
      exportedCategoryIds.add(cat.parentId);
    }
  });

  const exportedCategories = categories
    .filter((cat) => exportedCategoryIds.has(cat.id))
    .map((cat) => {
      const next: Category = {
        id: cat.id,
        name: cat.name,
        icon: cat.icon,
        ...(cat.parentId && exportedCategoryIds.has(cat.parentId) ? { parentId: cat.parentId } : {}),
        ...(includeHidden && cat.hidden ? { hidden: true } : {})
      };
      return next;
    });

  const exportedLinks = links
    .filter((link) => {
      if (!link || !isSafeHttpUrl(link.url)) return false;
      if (!selectedSet.has(link.categoryId)) return false;
      if (!includeHidden && (link.hidden || hiddenCategoryIds.has(link.categoryId))) {
        return false;
      }
      return true;
    })
    .map((link) => {
      const routes = sanitizeLinkRoutes(link.routes);
      const next: LinkItem = {
        id: link.id,
        title: link.title,
        url: link.url,
        categoryId: link.categoryId,
        createdAt: link.createdAt,
        ...(routes ? { routes } : {}),
        ...(link.icon ? { icon: link.icon } : {}),
        ...(link.iconTone ? { iconTone: link.iconTone } : {}),
        ...(link.description ? { description: link.description } : {}),
        ...(includeNotes && link.note ? { note: link.note } : {}),
        ...(Array.isArray(link.tags) && link.tags.length > 0 ? { tags: [...link.tags] } : {}),
        ...(includeHidden && link.hidden ? { hidden: true } : {}),
        ...(link.pinned ? { pinned: true } : {}),
        ...(link.pinnedOrder !== undefined ? { pinnedOrder: link.pinnedOrder } : {}),
        ...(link.order !== undefined ? { order: link.order } : {})
      };
      return next;
    });

  return {
    format: 'dataoer-nav-export',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    ...(appVersion ? { appVersion } : {}),
    categories: exportedCategories,
    links: exportedLinks
  };
}

export function formatExportFilename(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `dataoer-nav-export-${year}-${month}-${day}.json`;
}

/**
 * 保留两级父子结构的导入规划：
 * - 第一遍处理顶级分类（同名顶级已存在则复用 ID）
 * - 第二遍处理子分类（解析映射后的 parentId，在同一父分类下同名则复用，避免不同父级同名冲突）
 */
export function planCategoryImport(
  existingCategories: Category[],
  incomingCategories: Category[],
  incomingLinks: LinkItem[]
): { categoriesToAdd: Category[]; remappedLinks: LinkItem[] } {
  const occupied = new Set([...existingCategories.map(c => c.id), PRIVATE_CATEGORY_ID, 'all']);
  const replacements = new Map<string, string>();
  const reserved = new Set([...occupied, ...incomingCategories.map(c => c.id)]);
  for (const category of incomingCategories) {
    if (!occupied.has(category.id)) continue;
    let id = generateId();
    while (reserved.has(id)) id = generateId();
    reserved.add(id);
    replacements.set(category.id, id);
  }
  const remap = (id: string) => replacements.get(id) ?? id;
  incomingCategories = incomingCategories.map(c => ({
    ...c, id: remap(c.id), ...(c.parentId ? { parentId: remap(c.parentId) } : {})
  }));
  incomingLinks = incomingLinks.map(link => ({ ...link, categoryId: remap(link.categoryId) }));
  const idMap = new Map<string, string>();
  const categoriesToAdd: Category[] = [];

  const existingTopLevel = getTopLevelCategories(existingCategories);
  const existingTopNameMap = new Map<string, string>();
  const existingTopIds = new Set<string>();
  existingTopLevel.forEach((cat) => {
    existingTopIds.add(cat.id);
    if (!existingTopNameMap.has(cat.name)) {
      existingTopNameMap.set(cat.name, cat.id);
    }
  });

  const addedTopNameMap = new Map<string, string>();
  const incomingIds = new Set(incomingCategories.map((c) => c.id));

  // Pass 1: 顶级分类（包括 parentId 无效/缺失的孤儿分类自动升为顶级）
  const childCandidates: Category[] = [];
  for (const pc of incomingCategories) {
    const hasKnownParent = Boolean(
      pc.parentId && pc.parentId !== pc.id && (incomingIds.has(pc.parentId) || existingTopIds.has(pc.parentId))
    );
    if (hasKnownParent) {
      childCandidates.push(pc);
      continue;
    }

    const existingId = existingTopNameMap.get(pc.name) || addedTopNameMap.get(pc.name);
    if (existingId) {
      idMap.set(pc.id, existingId);
    } else {
      const normalized: Category = { ...pc, parentId: undefined };
      categoriesToAdd.push(normalized);
      idMap.set(pc.id, pc.id);
      addedTopNameMap.set(pc.name, pc.id);
    }
  }

  // Pass 2: 子分类
  const existingChildMap = new Map<string, string>();
  existingCategories.forEach((cat) => {
    if (cat.parentId && !isTopLevelCategory(existingCategories, cat)) {
      existingChildMap.set(`${cat.parentId}::${cat.name}`, cat.id);
    }
  });
  const addedChildMap = new Map<string, string>();

  for (const pc of childCandidates) {
    const rawParentId = pc.parentId!;
    const mappedParentId = idMap.get(rawParentId) || (existingTopIds.has(rawParentId) ? rawParentId : undefined);

    if (!mappedParentId) {
      // 父分类映射失败或父级本身被降级/剔除时，安全降级为顶级分类
      const existingTopId = existingTopNameMap.get(pc.name) || addedTopNameMap.get(pc.name);
      if (existingTopId) {
        idMap.set(pc.id, existingTopId);
      } else {
        const normalized: Category = { ...pc, parentId: undefined };
        categoriesToAdd.push(normalized);
        idMap.set(pc.id, pc.id);
        addedTopNameMap.set(pc.name, pc.id);
      }
      continue;
    }

    const childKey = `${mappedParentId}::${pc.name}`;
    const existingChildId = existingChildMap.get(childKey) || addedChildMap.get(childKey);
    if (existingChildId) {
      idMap.set(pc.id, existingChildId);
    } else {
      const normalized: Category = { ...pc, parentId: mappedParentId };
      categoriesToAdd.push(normalized);
      idMap.set(pc.id, pc.id);
      addedChildMap.set(childKey, pc.id);
    }
  }

  const fallbackCategoryId = existingCategories.find((c) => c.id === 'common')?.id
    || existingCategories[0]?.id
    || categoriesToAdd[0]?.id;

  const remappedLinks = incomingLinks.map((link) => {
    const routes = sanitizeLinkRoutes(link.routes);
    const nextCategoryId = idMap.get(link.categoryId)
      || (existingCategories.some((c) => c.id === link.categoryId) ? link.categoryId : fallbackCategoryId);

    return {
      ...link,
      ...(routes ? { routes } : { routes: undefined }),
      ...(nextCategoryId ? { categoryId: nextCategoryId } : {})
    };
  });

  return { categoriesToAdd, remappedLinks };
}
