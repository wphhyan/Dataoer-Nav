import { useState, useCallback, useRef, useEffect } from 'react';
import { LinkItem, Category } from '../types';

interface UseSortingProps {
    links: LinkItem[];
    categories: Category[];
    selectedCategory: string;
    updateData: (links: LinkItem[], categories: Category[]) => void;
    reorderLinks: (activeId: string, overId: string, categoryId: string) => void;
    reorderPinnedLinks: (activeId: string, overId: string) => void;
}

export function useSorting({
    links,
    categories,
    selectedCategory,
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
    }, [selectedCategory, isSortingMode, isSortingPinned, categories, updateData]);

    // Handle drag reorder for category links
    const handleCategoryReorder = useCallback((activeId: string, overId: string) => {
        if (activeId !== overId) {
            reorderLinks(activeId, overId, selectedCategory);
        }
    }, [reorderLinks, selectedCategory]);

    // Handle drag reorder for pinned links
    const handlePinnedReorder = useCallback((activeId: string, overId: string) => {
        if (activeId !== overId) {
            reorderPinnedLinks(activeId, overId);
        }
    }, [reorderPinnedLinks]);

    // Check if sorting is possible
    const isSortingCategory = selectedCategory !== 'all' && isSortingMode === selectedCategory;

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
