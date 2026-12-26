import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom';
import {
  Copy,
  Edit2,
  Trash2,
  Pin,
  CopyPlus,
  FolderInput,
  ChevronRight,
  Eye,
  EyeOff,
  Network,
  ExternalLink,
  Activity,
  CircleSlash
} from 'lucide-react';
import { Category, LinkItem } from '../../types';
import { flattenCategoryTree } from '../../utils/categoryTree';
import { resolveLinkActiveUrl } from '../../utils/linkRoutes';
import { useI18n } from '../../i18n';

interface ContextMenuProps {
  isOpen: boolean;
  position: { x: number; y: number };
  categories: Category[];
  link?: LinkItem | null;
  activeRouteName?: string | null;
  readOnly?: boolean;
  linkHidden?: boolean;
  onClose: () => void;
  onCopyLink: () => void;
  onOpenRoute?: (url: string) => void;
  onCopyRouteUrl?: (url: string) => void;
  onEditLink: () => void;
  onDuplicateLink: () => void;
  onMoveLink: (categoryId: string) => void;
  onDeleteLink: () => void;
  onTogglePin: () => void;
  onToggleHidden: () => void;
  onCheckHealth?: () => void;
  onToggleHealthIgnore?: () => void;
  healthIgnored?: boolean;
}

interface MenuItemDef {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  label: string;
  onClick: () => void;
  className?: string;
  submenuType?: 'move' | 'routes';
}

const ContextMenu: React.FC<ContextMenuProps> = ({
  isOpen,
  position,
  categories,
  link,
  activeRouteName,
  readOnly = false,
  linkHidden = false,
  onClose,
  onCopyLink,
  onOpenRoute,
  onCopyRouteUrl,
  onEditLink,
  onDuplicateLink,
  onMoveLink,
  onDeleteLink,
  onTogglePin,
  onToggleHidden,
  onCheckHealth,
  onToggleHealthIgnore,
  healthIgnored = false
}) => {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement | null>(null);

  const { refs, floatingStyles, x } = useFloating({
    open: isOpen,
    placement: 'bottom-start',
    strategy: 'fixed',
    middleware: [
      offset(4),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
    ],
    whileElementsMounted: autoUpdate,
  });

  useLayoutEffect(() => {
    if (!isOpen) return;
    refs.setReference({
      getBoundingClientRect: () => ({
        width: 0,
        height: 0,
        x: position.x,
        y: position.y,
        top: position.y,
        left: position.x,
        right: position.x,
        bottom: position.y,
      }),
    });
  }, [isOpen, position.x, position.y, refs]);

  const setFloatingRef = useCallback((node: HTMLDivElement | null) => {
    menuRef.current = node;
    refs.setFloating(node);
  }, [refs]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);

      // 防止页面滚动
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const extraRoutes = link?.routes || [];
  const hasRoutes = extraRoutes.length > 0;
  const activeRouteInfo = link ? resolveLinkActiveUrl(link, activeRouteName) : null;

  const SUBMENU_WIDTH = 224;
  const MENU_WIDTH = 196;
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const menuLeft = x || position.x;
  const spaceOnRight = viewportWidth - (menuLeft + MENU_WIDTH);
  const spaceOnLeft = menuLeft;
  const submenuPositionClass = spaceOnRight >= SUBMENU_WIDTH + 8
    ? 'left-full top-0 ml-1'
    : spaceOnLeft >= SUBMENU_WIDTH + 8
      ? 'right-full top-0 mr-1'
      : 'right-0 top-full mt-1';

  const routeEntries = link
    ? [
        { id: '__default__', name: t('contextMenu.defaultRoute'), url: link.url, isActive: !activeRouteInfo?.routeName },
        ...extraRoutes.map((r) => ({
          id: r.id,
          name: r.name,
          url: r.url,
          isActive: Boolean(
            activeRouteInfo?.routeName
            && r.name.trim().toLowerCase() === activeRouteInfo.routeName.trim().toLowerCase()
            && r.url === activeRouteInfo.url
          )
        }))
      ]
    : [];

  const menuItems: MenuItemDef[] = readOnly
    ? [
      ...(hasRoutes
        ? [{
            icon: Network,
            label: t('contextMenu.allRoutes'),
            onClick: () => {},
            submenuType: 'routes' as const
          }]
        : []),
      { icon: Copy, label: t('contextMenu.copyLink'), onClick: onCopyLink }
    ]
    : [
      ...(hasRoutes
        ? [{
            icon: Network,
            label: t('contextMenu.allRoutes'),
            onClick: () => {},
            submenuType: 'routes' as const
          }]
        : []),
      { icon: Copy, label: t('contextMenu.copyLink'), onClick: onCopyLink },
      { icon: CopyPlus, label: t('contextMenu.duplicateLink'), onClick: onDuplicateLink },
      {
        icon: FolderInput,
        label: t('contextMenu.moveCategory'),
        onClick: () => {},
        submenuType: 'move' as const
      },
      { icon: linkHidden ? Eye : EyeOff, label: linkHidden ? t('contextMenu.showLink') : t('contextMenu.hideLink'), onClick: onToggleHidden },
      { icon: Edit2, label: t('contextMenu.editLink'), onClick: onEditLink },
      { icon: Pin, label: t('contextMenu.togglePin'), onClick: onTogglePin },
      ...(onCheckHealth ? [{ icon: Activity, label: t('contextMenu.checkHealth'), onClick: onCheckHealth }] : []),
      ...(onToggleHealthIgnore ? [{
        icon: CircleSlash,
        label: healthIgnored ? t('contextMenu.unignoreHealth') : t('contextMenu.ignoreHealth'),
        onClick: onToggleHealthIgnore
      }] : []),
      { icon: Trash2, label: t('contextMenu.deleteLink'), onClick: onDeleteLink, className: 'text-red-500 dark:text-red-400' }
    ];

  return (
    <div
      ref={setFloatingRef}
      className="bookmark-menu z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-xl py-1.5 min-w-[180px] backdrop-blur-sm bg-white/95 dark:bg-slate-900/95"
      style={floatingStyles}
    >
      {menuItems.map((item, index) => (
        <div key={index} className="relative group">
          <button
            onClick={(e) => {
              if (item.submenuType) return; // Prevent closing for submenu trigger
              e.preventDefault();
              e.stopPropagation();
              item.onClick();
              onClose();
            }}
            className={`w-full flex items-center justify-between px-4 py-2.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${item.className || 'text-slate-700 dark:text-slate-300'
              }`}
          >
            <div className="flex items-center gap-3">
              <item.icon size={15} className={item.className || 'text-slate-500 dark:text-slate-400'} />
              <span>{item.label}</span>
            </div>
            {item.submenuType && <ChevronRight size={14} className="text-slate-400" />}
          </button>

          {/* Move Category Submenu */}
          {item.submenuType === 'move' && (
            <div className={`absolute z-10 w-48 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-xl invisible opacity-0 group-hover:visible group-hover:opacity-100 transition-all duration-200 max-h-64 overflow-y-auto scrollbar-hide ${submenuPositionClass}`}>
              {flattenCategoryTree(categories).map(({ cat, depth }) => (
                <button
                  key={cat.id}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onMoveLink(cat.id);
                    onClose();
                  }}
                  className={`w-full flex items-center gap-1.5 py-2 pr-4 text-sm text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-left ${depth > 0 ? 'pl-7' : 'pl-4'}`}
                >
                  {depth > 0 && <span className="text-slate-300 dark:text-slate-600">└</span>}
                  <span className="truncate">{cat.name}</span>
                </button>
              ))}
            </div>
          )}

          {/* All Routes Submenu */}
          {item.submenuType === 'routes' && (
            <div className={`absolute z-10 w-56 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/60 rounded-xl shadow-xl invisible opacity-0 group-hover:visible group-hover:opacity-100 transition-all duration-200 max-h-64 overflow-y-auto scrollbar-hide ${submenuPositionClass}`}>
              {routeEntries.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex items-center gap-1 px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${
                    entry.isActive ? 'bg-accent/10' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onOpenRoute?.(entry.url);
                      onClose();
                    }}
                    title={t('contextMenu.openRouteTitle', { url: entry.url })}
                    className="flex-1 min-w-0 flex items-center gap-2 px-1.5 py-1 text-left"
                  >
                    <ExternalLink size={12} className={entry.isActive ? 'text-accent shrink-0' : 'text-slate-400 shrink-0'} />
                    <div className="min-w-0 flex-1">
                      <div className={`text-xs truncate ${entry.isActive ? 'text-accent font-semibold' : 'text-slate-700 dark:text-slate-200'}`}>
                        {entry.name}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate font-mono">
                        {entry.url}
                      </div>
                    </div>
                  </button>
                  {onCopyRouteUrl && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onCopyRouteUrl(entry.url);
                        onClose();
                      }}
                      title={t('contextMenu.copyRouteTitle')}
                      className="p-1.5 rounded-md text-slate-400 hover:text-accent hover:bg-white dark:hover:bg-slate-700 transition-colors shrink-0"
                    >
                      <Copy size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

export default ContextMenu;
