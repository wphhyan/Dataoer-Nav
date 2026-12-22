import { useState, useCallback, useRef, useEffect } from 'react';
import { LinkItem, Category } from '../types';
import { PRIVATE_CATEGORY_ID } from '../utils/constants';
import {
    SortPreset,
    captureCategoryOrderSnapshot,
    capturePinnedOrderSnapshot,
    restoreCategoryOrderSnapshot,
    restorePinnedOrderSnapshot
} from '../utils/sorting';

interface UseSortingProps {
    links: LinkItem[];
    categories: Category[];
    selectedCategory: string;
    activeCategoryScopeIds?: string[];
    isStreamMode?: boolean;
    updateData: (links: LinkItem[], categories: Category[]) => void;
    reorderLinks: (activeId: string, overId: string, categoryId: string, visibleOrderedIds?: string[]) => void;
    moveLinkToEdge: (linkId: string, edge: 'top' | 'bottom', categoryId: string, visibleOrderedIds?: string[]) => void;
    sortCategoryLinks: (categoryId: string, preset: SortPreset, recentOrderIds?: string[], visibleOrderedIds?: string[]) => void;
    reorderPinnedLinks: (activeId: string, overId: string) => void;
    movePinnedLinkToEdge: (linkId: string, edge: 'top' | 'bottom') => void;
}

export function useSorting({
    links,
    categories,
    selectedCategory,
    activeCategoryScopeIds,
    isStreamMode = false,
    updateData,
    reorderLinks,
    moveLinkToEdge,
    sortCategoryLinks,
    reorderPinnedLinks,
    movePinnedLinkToEdge
}: UseSortingProps) {
    const [isSortingMode, setIsSortingMode] = useState<string | null>(null);
    const [isSortingPinned, setIsSortingPinned] = useState(false);
    const [hasCategoryChanges, setHasCategoryChanges] = useState(false);
    const [hasPinnedChanges, setHasPinnedChanges] = useState(false);
    const linksSnapshotRef = useRef<Map<string, number | undefined> | null>(null);
    const pinnedSnapshotRef = useRef<Map<string, number | undefined> | null>(null);
    const hasCategoryChangesRef = useRef(false);
    const hasPinnedChangesRef = useRef(false);

    const linksRef = useRef(links);
    linksRef.current = links;
    const categoriesRef = useRef(categories);
    categoriesRef.current = categories;

    // Start sorting for a category (changes save immediately; order-only snapshot enables safe undo)
    const startSorting = useCallback((categoryId: string) => {
        linksSnapshotRef.current = captureCategoryOrderSnapshot(linksRef.current, categoryId);
        hasCategoryChangesRef.current = false;
        setHasCategoryChanges(false);
        setIsSortingPinned(false);
        pinnedSnapshotRef.current = null;
        hasPinnedChangesRef.current = false;
        setHasPinnedChanges(false);
        setIsSortingMode(categoryId);
    }, []);

    // Finish sorting: keep all already-saved changes and clear undo snapshot
    const saveSorting = useCallback(() => {
        linksSnapshotRef.current = null;
        hasCategoryChangesRef.current = false;
        setHasCategoryChanges(false);
        setIsSortingMode(null);
    }, []);

    // Undo / Cancel sorting: restore only order fields from snapshot, preserving concurrent edits/adds/syncs
    const cancelSorting = useCallback(() => {
        if (linksSnapshotRef.current && hasCategoryChangesRef.current) {
            const restored = restoreCategoryOrderSnapshot(linksRef.current, linksSnapshotRef.current);
            if (restored !== linksRef.current) {
                updateData(restored, categoriesRef.current);
            }
        }
        linksSnapshotRef.current = null;
        hasCategoryChangesRef.current = false;
        setHasCategoryChanges(false);
        setIsSortingMode(null);
    }, [updateData]);

    // Start pinned sorting
    const startPinnedSorting = useCallback(() => {
        pinnedSnapshotRef.current = capturePinnedOrderSnapshot(linksRef.current);
        hasPinnedChangesRef.current = false;
        setHasPinnedChanges(false);
        setIsSortingMode(null);
        linksSnapshotRef.current = null;
        hasCategoryChangesRef.current = false;
        setHasCategoryChanges(false);
        setIsSortingPinned(true);
    }, []);

    // Finish pinned sorting (changes are already persisted immediately)
    const savePinnedSorting = useCallback(() => {
        pinnedSnapshotRef.current = null;
        hasPinnedChangesRef.current = false;
        setHasPinnedChanges(false);
        setIsSortingPinned(false);
    }, []);

    // Undo / Cancel pinned sorting: restore only pinnedOrder fields
    const cancelPinnedSorting = useCallback(() => {
        if (pinnedSnapshotRef.current && hasPinnedChangesRef.current) {
            const restored = restorePinnedOrderSnapshot(linksRef.current, pinnedSnapshotRef.current);
            if (restored !== linksRef.current) {
                updateData(restored, categoriesRef.current);
            }
        }
        pinnedSnapshotRef.current = null;
        hasPinnedChangesRef.current = false;
        setHasPinnedChanges(false);
        setIsSortingPinned(false);
    }, [updateData]);

    // 切换分类时仅退出排序模式，保留用户已经完成的即时排序调整（不再静默回滚）
    useEffect(() => {
        if (isStreamMode) {
            if (selectedCategory === PRIVATE_CATEGORY_ID) {
                if (isSortingMode !== null) {
                    linksSnapshotRef.current = null;
                    hasCategoryChangesRef.current = false;
                    setHasCategoryChanges(false);
                    setIsSortingMode(null);
                }
                if (isSortingPinned) {
                    pinnedSnapshotRef.current = null;
                    hasPinnedChangesRef.current = false;
                    setHasPinnedChanges(false);
                    setIsSortingPinned(false);
                }
            }
            return;
        }

        if (isSortingMode !== null) {
            const stillInScope = selectedCategory === isSortingMode
                || Boolean(activeCategoryScopeIds?.includes(isSortingMode));
            if (!stillInScope) {
                linksSnapshotRef.current = null;
                hasCategoryChangesRef.current = false;
                setHasCategoryChanges(false);
                setIsSortingMode(null);
            }
        }
        if (isSortingPinned && selectedCategory !== 'all') {
            pinnedSnapshotRef.current = null;
            hasPinnedChangesRef.current = false;
            setHasPinnedChanges(false);
            setIsSortingPinned(false);
        }
    }, [isStreamMode, selectedCategory, activeCategoryScopeIds, isSortingMode, isSortingPinned]);

    const handleCategoryReorder = useCallback((activeId: string, overId: string, visibleOrderedIds?: string[]) => {
        const targetCategory = isSortingMode || selectedCategory;
        if (activeId !== overId && targetCategory) {
            reorderLinks(activeId, overId, targetCategory, visibleOrderedIds);
            if (isSortingMode) {
                hasCategoryChangesRef.current = true;
                setHasCategoryChanges(true);
            }
        }
    }, [reorderLinks, isSortingMode, selectedCategory]);

    const handleMoveCategoryLinkToEdge = useCallback((linkId: string, edge: 'top' | 'bottom', visibleOrderedIds?: string[]) => {
        const targetCategory = isSortingMode || selectedCategory;
        if (targetCategory) {
            moveLinkToEdge(linkId, edge, targetCategory, visibleOrderedIds);
            if (isSortingMode) {
                hasCategoryChangesRef.current = true;
                setHasCategoryChanges(true);
            }
        }
    }, [moveLinkToEdge, isSortingMode, selectedCategory]);

    const handleSortCategoryByPreset = useCallback((
        categoryId: string,
        preset: SortPreset,
        recentOrderIds: string[] = [],
        visibleOrderedIds?: string[]
    ) => {
        const snapshot = captureCategoryOrderSnapshot(linksRef.current, categoryId);
        sortCategoryLinks(categoryId, preset, recentOrderIds, visibleOrderedIds);
        if (isSortingMode === categoryId) {
            hasCategoryChangesRef.current = true;
            setHasCategoryChanges(true);
        }
        return () => {
            const restored = restoreCategoryOrderSnapshot(linksRef.current, snapshot);
            if (restored !== linksRef.current) {
                updateData(restored, categoriesRef.current);
            }
        };
    }, [sortCategoryLinks, isSortingMode, updateData]);

    const handlePinnedReorder = useCallback((activeId: string, overId: string) => {
        if (activeId !== overId) {
            reorderPinnedLinks(activeId, overId);
            if (isSortingPinned) {
                hasPinnedChangesRef.current = true;
                setHasPinnedChanges(true);
            }
        }
    }, [reorderPinnedLinks, isSortingPinned]);

    const handleMovePinnedLinkToEdge = useCallback((linkId: string, edge: 'top' | 'bottom') => {
        movePinnedLinkToEdge(linkId, edge);
        if (isSortingPinned) {
            hasPinnedChangesRef.current = true;
            setHasPinnedChanges(true);
        }
    }, [movePinnedLinkToEdge, isSortingPinned]);

    const isSortingCategory = isStreamMode
        ? isSortingMode !== null
        : (
            selectedCategory !== 'all'
            && isSortingMode !== null
            && (isSortingMode === selectedCategory || Boolean(activeCategoryScopeIds?.includes(isSortingMode)))
        );

    return {
        isSortingMode,
        isSortingPinned,
        isSortingCategory,
        hasCategoryChanges,
        hasPinnedChanges,
        startSorting,
        saveSorting,
        cancelSorting,
        startPinnedSorting,
        savePinnedSorting,
        cancelPinnedSorting,
        handleCategoryReorder,
        handleMoveCategoryLinkToEdge,
        handleSortCategoryByPreset,
        handlePinnedReorder,
        handleMovePinnedLinkToEdge
    };
}
