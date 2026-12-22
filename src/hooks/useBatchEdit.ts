import { useState, useCallback, useRef, useEffect } from 'react';
import { LinkItem, Category } from '../types';
import { useDialog } from '../components/ui/DialogProvider';
import { computeNextSelection } from '../utils/batchSelection';
import { translate } from '../i18n';

interface UseBatchEditProps {
    links: LinkItem[];
    categories: Category[];
    displayedLinks: LinkItem[];
    orderedIds?: string[];
    selectedCategory?: string;
    searchQuery?: string;
    updateData: (links: LinkItem[], categories: Category[]) => void;
    onTrashLinks?: (ids: string[]) => void;
}

export function useBatchEdit({
    links,
    categories,
    displayedLinks,
    orderedIds,
    selectedCategory,
    searchQuery,
    updateData,
    onTrashLinks
}: UseBatchEditProps) {
    const [isBatchEditMode, setIsBatchEditMode] = useState(false);
    const [selectedLinks, setSelectedLinks] = useState<Set<string>>(new Set());
    const lastAnchorIdRef = useRef<string | null>(null);
    const { notify, confirm } = useDialog();

    useEffect(() => {
        lastAnchorIdRef.current = null;
    }, [selectedCategory, searchQuery]);

    useEffect(() => {
        if (!isBatchEditMode) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (document.querySelector('.fixed.inset-0.z-50')) return;
            const target = e.target as HTMLElement | null;
            const tag = target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
                return;
            }
            e.preventDefault();
            setIsBatchEditMode(false);
            setSelectedLinks(new Set());
            lastAnchorIdRef.current = null;
        };

        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [isBatchEditMode]);

    const toggleBatchEditMode = useCallback(() => {
        setIsBatchEditMode(prev => !prev);
        setSelectedLinks(new Set()); // Clear selections when exiting
        lastAnchorIdRef.current = null;
    }, []);

    const toggleLinkSelection = useCallback((linkId: string, event?: { shiftKey?: boolean }) => {
        const effectiveOrderedIds = orderedIds && orderedIds.length > 0
            ? orderedIds
            : displayedLinks.map(link => link.id);
        const { nextSelection, nextAnchorId } = computeNextSelection({
            orderedIds: effectiveOrderedIds,
            currentSelection: selectedLinks,
            clickedId: linkId,
            anchorId: lastAnchorIdRef.current,
            shiftKey: Boolean(event?.shiftKey)
        });
        lastAnchorIdRef.current = nextAnchorId;
        setSelectedLinks(nextSelection);
    }, [orderedIds, displayedLinks, selectedLinks]);

    const handleBatchDelete = useCallback(async () => {
        if (selectedLinks.size === 0) {
            notify(translate('batchEdit.selectToDelete'), 'warning');
            return;
        }

        const shouldDelete = await confirm({
            title: translate('contextMenu.deleteTitle'),
            message: translate('batchEdit.deleteConfirm', undefined, { count: selectedLinks.size }),
            confirmText: translate('common.delete'),
            cancelText: translate('common.cancel'),
            variant: 'danger'
        });

        if (!shouldDelete) return;

        if (onTrashLinks) {
            onTrashLinks(Array.from(selectedLinks));
        } else {
            const newLinks = links.filter(link => !selectedLinks.has(link.id));
            updateData(newLinks, categories);
        }
        setSelectedLinks(new Set());
        lastAnchorIdRef.current = null;
        setIsBatchEditMode(false);
    }, [selectedLinks, links, categories, updateData, onTrashLinks, notify, confirm]);

    const handleBatchMove = useCallback((targetCategoryId: string) => {
        if (selectedLinks.size === 0) {
            notify(translate('batchEdit.selectToMove'), 'warning');
            return;
        }

        const newLinks = links.map(link =>
            selectedLinks.has(link.id) ? { ...link, categoryId: targetCategoryId } : link
        );
        updateData(newLinks, categories);
        setSelectedLinks(new Set());
        lastAnchorIdRef.current = null;
        setIsBatchEditMode(false);
    }, [selectedLinks, links, categories, updateData, notify]);

    const handleBatchPin = useCallback(() => {
        if (selectedLinks.size === 0) {
            notify(translate('batchEdit.selectToPin'), 'warning');
            return;
        }

        const maxPinnedOrder = links.reduce((max, link) => {
            if (!link.pinned || link.pinnedOrder === undefined) return max;
            return Math.max(max, link.pinnedOrder);
        }, -1);

        const selectedOrder = displayedLinks
            .filter(link => selectedLinks.has(link.id) && !link.pinned)
            .map(link => link.id);

        let nextOrder = maxPinnedOrder + 1;
        const orderMap = new Map<string, number>();
        selectedOrder.forEach(id => {
            orderMap.set(id, nextOrder);
            nextOrder += 1;
        });

        if (orderMap.size === 0) {
            notify(translate('batchEdit.alreadyPinned'), 'info');
            return;
        }

        const newLinks = links.map(link => {
            const order = orderMap.get(link.id);
            if (order === undefined) return link;
            return { ...link, pinned: true, pinnedOrder: order };
        });

        updateData(newLinks, categories);
        setSelectedLinks(new Set());
        lastAnchorIdRef.current = null;
    }, [selectedLinks, links, categories, updateData, displayedLinks, notify]);

    const handleSelectAll = useCallback(() => {
        const currentLinkIds = displayedLinks.map(link => link.id);
        lastAnchorIdRef.current = null;

        if (selectedLinks.size === currentLinkIds.length && currentLinkIds.every(id => selectedLinks.has(id))) {
            setSelectedLinks(new Set());
        } else {
            setSelectedLinks(new Set(currentLinkIds));
        }
    }, [displayedLinks, selectedLinks]);

    return {
        isBatchEditMode,
        selectedLinks,
        toggleBatchEditMode,
        toggleLinkSelection,
        handleBatchDelete,
        handleBatchMove,
        handleBatchPin,
        handleSelectAll
    };
}
