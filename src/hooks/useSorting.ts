import { useState, useCallback, useRef, useEffect } from 'react';
import { LinkItem, Category } from '../types';
import { PRIVATE_CATEGORY_ID } from '../utils/constants';

interface UseSortingProps {
    links: LinkItem[];
    categories: Category[];
    selectedCategory: string;
    isStreamMode?: boolean;
    updateData: (links: LinkItem[], categories: Category[]) => void;
    reorderLinks: (activeId: string, overId: string, categoryId: string) => void;
    reorderPinnedLinks: (activeId: string, overId: string) => void;
}

export function useSorting({
    links,
    categories,
    selectedCategory,
    isStreamMode = false,
    updateData,
    reorderLinks,
    reorderPinnedLinks
}: UseSortingProps) {
    const [isSortingMode, setIsSortingMode] = useState<string | null>(null);
    const [isSortingPinned, setIsSortingPinned] = useState(false);
    const linksSnapshotRef = useRef<LinkItem[] | null>(null);

    // Start sorting for a category
    const startSorting = useCallback((categoryId: string) => {
        linksSnapshotRef.current = links.map(link => ({ ...link }));
        setIsSortingPinned(false);
        setIsSortingMode(categoryId);
    }, [links]);

    // Save sorting
    const saveSorting = useCallback(() => {
        linksSnapshotRef.current = null;
        updateData(links, categories);
        setIsSortingMode(null);
    }, [links, categories, updateData]);

    // Cancel sorting
    const cancelSorting = useCallback(() => {
        if (linksSnapshotRef.current) {
            updateData(linksSnapshotRef.current, categories);
            linksSnapshotRef.current = null;
        }
        setIsSortingMode(null);
    }, [categories, updateData]);

    // Start pinned sorting
    const startPinnedSorting = useCallback(() => {
        linksSnapshotRef.current = links.map(link => ({ ...link }));
        setIsSortingMode(null);
        setIsSortingPinned(true);
    }, [links]);

    // Save pinned sorting
    const savePinnedSorting = useCallback(() => {
        linksSnapshotRef.current = null;
        updateData(links, categories);
        setIsSortingPinned(false);
    }, [links, categories, updateData]);

    // Cancel pinned sorting
    const cancelPinnedSorting = useCallback(() => {
        if (linksSnapshotRef.current) {
            updateData(linksSnapshotRef.current, categories);
            linksSnapshotRef.current = null;
        }
        setIsSortingPinned(false);
    }, [categories, updateData]);

    // 排序中切换分类时自动回滚并退出排序模式
    useEffect(() => {
        if (isStreamMode) {
            if (selectedCategory === PRIVATE_CATEGORY_ID) {
                if (isSortingMode !== null) {
                    if (linksSnapshotRef.current) {
                        updateData(linksSnapshotRef.current, categories);
                        linksSnapshotRef.current = null;
                    }
                    setIsSortingMode(null);
                }
                if (isSortingPinned) {
                    if (linksSnapshotRef.current) {
                        updateData(linksSnapshotRef.current, categories);
                        linksSnapshotRef.current = null;
                    }
                    setIsSortingPinned(false);
                }
            }
            return;
        }

        if (isSortingMode !== null && selectedCategory !== isSortingMode) {
            if (linksSnapshotRef.current) {
                updateData(linksSnapshotRef.current, categories);
                linksSnapshotRef.current = null;
            }
            setIsSortingMode(null);
        }
        if (isSortingPinned && selectedCategory !== 'all') {
            if (linksSnapshotRef.current) {
                updateData(linksSnapshotRef.current, categories);
                linksSnapshotRef.current = null;
            }
            setIsSortingPinned(false);
        }
    }, [isStreamMode, selectedCategory, isSortingMode, isSortingPinned, categories, updateData]);

    // Handle drag reorder for category links
    const handleCategoryReorder = useCallback((activeId: string, overId: string) => {
        const targetCategory = isSortingMode || selectedCategory;
        if (activeId !== overId && targetCategory) {
            reorderLinks(activeId, overId, targetCategory);
        }
    }, [reorderLinks, isSortingMode, selectedCategory]);

    // Handle drag reorder for pinned links
    const handlePinnedReorder = useCallback((activeId: string, overId: string) => {
        if (activeId !== overId) {
            reorderPinnedLinks(activeId, overId);
        }
    }, [reorderPinnedLinks]);

    // Check if sorting is possible
    const isSortingCategory = isStreamMode
        ? isSortingMode !== null
        : (selectedCategory !== 'all' && isSortingMode === selectedCategory);

    return {
        isSortingMode,
        isSortingPinned,
        isSortingCategory,
        startSorting,
        saveSorting,
        cancelSorting,
        startPinnedSorting,
        savePinnedSorting,
        cancelPinnedSorting,
        handleCategoryReorder,
        handlePinnedReorder
    };
}
