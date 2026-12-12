/**
 * 父分类视图下各子分组区块的折叠记忆工具。
 */
export function buildSubgroupCollapseKey(parentCategoryId: string, groupId: string): string {
  return `${parentCategoryId}::${groupId}`;
}

export function toggleSubgroupCollapsed(collapsedKeys: Set<string>, key: string): Set<string> {
  const next = new Set(collapsedKeys);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  return next;
}

export function areAllSubgroupsCollapsed(
  parentCategoryId: string,
  groupIds: string[],
  collapsedKeys: Set<string>
): boolean {
  if (groupIds.length === 0) return false;
  return groupIds.every((groupId) => collapsedKeys.has(buildSubgroupCollapseKey(parentCategoryId, groupId)));
}

export function setAllSubgroupsCollapsed(
  parentCategoryId: string,
  groupIds: string[],
  collapsedKeys: Set<string>,
  collapse: boolean
): Set<string> {
  const next = new Set(collapsedKeys);
  for (const groupId of groupIds) {
    const key = buildSubgroupCollapseKey(parentCategoryId, groupId);
    if (collapse) {
      next.add(key);
    } else {
      next.delete(key);
    }
  }
  return next;
}
