import React, { useState, useCallback } from 'react';
import { LinkItem, Category } from '../types';
import { generateId } from '../utils/id';
import { resolveLinkActiveUrl } from '../utils/linkRoutes';
import { getSafeHref } from '../utils/urlSafety';
import { useDialog } from '../components/ui/DialogProvider';
import { translate } from '../i18n';

interface ContextMenuState {
    isOpen: boolean;
    position: { x: number; y: number };
    link: LinkItem | null;
}

interface UseContextMenuProps {
    links: LinkItem[];
    categories: Category[];
    updateData: (links: LinkItem[], categories: Category[]) => void;
    onEditLink: (link: LinkItem) => void;
    onDeleteLink?: (link: LinkItem) => void;
    onCheckHealth?: (link: LinkItem) => void;
    onToggleHealthIgnore?: (link: LinkItem) => void;
    isHealthIgnored?: (link: LinkItem) => boolean;
    isBatchEditMode: boolean;
    activeRouteName?: string | null;
}

export function useContextMenu({
    links,
    categories,
    updateData,
    onEditLink,
    onDeleteLink,
    onCheckHealth,
    onToggleHealthIgnore,
    isHealthIgnored,
    isBatchEditMode,
    activeRouteName = null
}: UseContextMenuProps) {
    const [contextMenu, setContextMenu] = useState<ContextMenuState>({
        isOpen: false,
        position: { x: 0, y: 0 },
        link: null
    });
    const { confirm, notify } = useDialog();

    const handleContextMenu = useCallback((event: React.MouseEvent, link: LinkItem) => {
        event.preventDefault();
        event.stopPropagation();

        // Disable context menu in batch edit mode
        if (isBatchEditMode) return;

        setContextMenu({
            isOpen: true,
            position: { x: event.clientX, y: event.clientY },
            link: link
        });
    }, [isBatchEditMode]);

    const closeContextMenu = useCallback(() => {
        setContextMenu({
            isOpen: false,
            position: { x: 0, y: 0 },
            link: null
        });
    }, []);

    const copyLinkToClipboard = useCallback(() => {
        if (!contextMenu.link) return;
        const activeUrl = resolveLinkActiveUrl(contextMenu.link, activeRouteName).url;

        navigator.clipboard.writeText(activeUrl)
            .then(() => notify(translate('contextMenu.copiedLink'), 'success'))
            .catch(err => {
                console.error('Failed to copy link:', err);
            });

        closeContextMenu();
    }, [contextMenu.link, activeRouteName, notify, closeContextMenu]);

    const openRouteFromContextMenu = useCallback((url: string) => {
        const safeHref = getSafeHref(url);
        if (safeHref) {
            window.open(safeHref, '_blank', 'noopener,noreferrer');
        }
        closeContextMenu();
    }, [closeContextMenu]);

    const copyRouteUrlFromContextMenu = useCallback((url: string) => {
        const safeHref = getSafeHref(url);
        if (safeHref) {
            navigator.clipboard.writeText(safeHref)
                .then(() => notify(translate('contextMenu.copiedRoute'), 'success'))
                .catch(err => {
                    console.error('Failed to copy route URL:', err);
                });
        }
        closeContextMenu();
    }, [notify, closeContextMenu]);

    const editLinkFromContextMenu = useCallback(() => {
        if (!contextMenu.link) return;
        onEditLink(contextMenu.link);
        closeContextMenu();
    }, [contextMenu.link, onEditLink, closeContextMenu]);

    const deleteLinkFromContextMenu = useCallback(async () => {
        if (!contextMenu.link) return;
        const targetLink = contextMenu.link;

        const shouldDelete = await confirm({
            title: translate('contextMenu.deleteTitle'),
            message: translate('contextMenu.deleteConfirm', undefined, { title: targetLink.title }),
            confirmText: translate('common.delete'),
            cancelText: translate('common.cancel'),
            variant: 'danger'
        });

        if (shouldDelete) {
            if (onDeleteLink) {
                onDeleteLink(targetLink);
            } else {
                const newLinks = links.filter(link => link.id !== targetLink.id);
                updateData(newLinks, categories);
            }
        }

        closeContextMenu();
    }, [contextMenu.link, links, categories, updateData, onDeleteLink, closeContextMenu, confirm]);

    const checkHealthFromContextMenu = useCallback(() => {
        if (!contextMenu.link || !onCheckHealth) return;
        onCheckHealth(contextMenu.link);
        closeContextMenu();
    }, [contextMenu.link, onCheckHealth, closeContextMenu]);

    const toggleHealthIgnoreFromContextMenu = useCallback(() => {
        if (!contextMenu.link || !onToggleHealthIgnore) return;
        onToggleHealthIgnore(contextMenu.link);
        closeContextMenu();
    }, [contextMenu.link, onToggleHealthIgnore, closeContextMenu]);

    const togglePinFromContextMenu = useCallback(() => {
        if (!contextMenu.link) return;

        const linkToToggle = links.find(l => l.id === contextMenu.link!.id);
        if (!linkToToggle) return;

        const updated = links.map(l => {
            if (l.id === contextMenu.link!.id) {
                const isPinned = !l.pinned;
                return {
                    ...l,
                    pinned: isPinned,
                    pinnedOrder: isPinned ? links.filter(link => link.pinned).length : undefined
                };
            }
            return l;
        });

        updateData(updated, categories);
        closeContextMenu();
    }, [contextMenu.link, links, categories, updateData, closeContextMenu]);

    const toggleHiddenFromContextMenu = useCallback(() => {
        if (!contextMenu.link) return;

        const linkToToggle = links.find(l => l.id === contextMenu.link!.id);
        if (!linkToToggle) return;

        const updated = links.map(l => (
            l.id === contextMenu.link!.id
                ? { ...l, hidden: !l.hidden }
                : l
        ));
        updateData(updated, categories);
        closeContextMenu();
    }, [contextMenu.link, links, categories, updateData, closeContextMenu]);

    const duplicateLinkFromContextMenu = useCallback(() => {
        if (!contextMenu.link) return;
        const newLink: LinkItem = {
            ...contextMenu.link,
            id: generateId(),
            createdAt: Date.now(),
            title: translate('contextMenu.copySuffix', undefined, { title: contextMenu.link.title }),
            pinned: false, // Default to unpinned for duplicate? Or copy state? Let's unpin to be safe/clean.
        };
        const updatedLinks = [...links, newLink];
        updateData(updatedLinks, categories);
        closeContextMenu();
    }, [contextMenu.link, links, categories, updateData, closeContextMenu]);

    const moveLinkFromContextMenu = useCallback((targetCategoryId: string) => {
        if (!contextMenu.link) return;
        const updatedLinks = links.map(l =>
            l.id === contextMenu.link!.id ? { ...l, categoryId: targetCategoryId } : l
        );
        updateData(updatedLinks, categories);
        closeContextMenu();
    }, [contextMenu.link, links, categories, updateData, closeContextMenu]);

    return {
        contextMenu,
        handleContextMenu,
        closeContextMenu,
        copyLinkToClipboard,
        openRouteFromContextMenu,
        copyRouteUrlFromContextMenu,
        editLinkFromContextMenu,
        deleteLinkFromContextMenu,
        checkHealthFromContextMenu,
        toggleHealthIgnoreFromContextMenu,
        isHealthIgnored: isHealthIgnored ? (contextMenu.link ? isHealthIgnored(contextMenu.link) : false) : false,
        togglePinFromContextMenu,
        toggleHiddenFromContextMenu,
        duplicateLinkFromContextMenu,
        moveLinkFromContextMenu
    };
}
