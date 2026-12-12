import React, { useState, useEffect } from 'react';
import { Search, ExternalLink } from 'lucide-react';
import { CustomIconItem, CustomIconLibrarySource } from '../../types';
import { isImageIconValue } from '../../utils/iconUrl';
import { loadLucideIcons, type LucideIcon } from '../../utils/lucideLoader';
import Icon from './Icon';
import IconLibraryBrowser from './IconLibraryBrowser';

interface IconSelectorProps {
  onSelectIcon: (iconName: string) => void;
  initialIcon?: string;
  customIcons?: CustomIconItem[];
  customIconLibraries?: CustomIconLibrarySource[];
  disabledBuiltinIconLibraries?: string[];
  onUpdateCustomIcons?: (next: CustomIconItem[]) => void;
  onUpdateCustomIconLibraries?: (next: CustomIconLibrarySource[]) => void;
  readOnly?: boolean;
}

// 常用图标列表，可以根据需要扩展
const commonIcons = [
  'Star', 'Heart', 'Bookmark', 'Flag', 'Tag', 'Hash',
  'Home', 'User', 'Users', 'Settings', 'Bell', 'Mail',
  'Calendar', 'Clock', 'MapPin', 'Phone', 'Camera', 'Image',
  'Folder', 'File', 'Archive', 'Trash2', 'Download', 'Upload',
  'Search', 'Filter', 'Menu', 'MoreVertical', 'ChevronDown', 'ChevronUp',
  'Plus', 'Minus', 'X', 'Check', 'AlertCircle', 'Info',
  'Edit', 'Copy', 'Share', 'Link', 'ExternalLink', 'Lock',
  'Code', 'Terminal', 'Database', 'Server', 'Cloud', 'Wifi',
  'ShoppingCart', 'CreditCard', 'Package', 'Truck', 'Store',
  'Music', 'Play', 'Pause', 'Volume2', 'Headphones', 'Mic',
  'Book', 'BookOpen', 'FileText', 'PenTool', 'Highlighter', 'Type',
  'Layout', 'Grid', 'List', 'Columns', 'Sidebar', 'Layers',
  'Circle', 'Square', 'Triangle', 'Hexagon', 'Zap', 'Target',
  'Rocket', 'Plane', 'Car', 'Bike', 'Ship', 'Train',
  'Moon', 'Sun', 'CloudRain', 'CloudSnow', 'Wind', 'Thermometer',
  'Github', 'Gitlab', 'Chrome', 'Firefox', 'Safari', 'Edge',
  'MessageSquare', 'MessageCircle', 'Send', 'AtSign', 'Percent'
];

// 将 kebab-case 转换为 PascalCase
const kebabToPascal = (kebabName: string): string => {
  return kebabName
    .split('-')
    .filter(Boolean)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join('');
};

const resolveIconName = (iconName: string, icons: Record<string, LucideIcon> | null): string | null => {
  const trimmed = iconName.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  const commonMatch = commonIcons.find(item => item === trimmed || item.toLowerCase() === lower);
  if (commonMatch) return commonMatch;

  if (icons) {
    if (trimmed in icons) return trimmed;
    if (trimmed.includes('-')) {
      const pascalName = kebabToPascal(trimmed);
      if (pascalName in icons) return pascalName;
    }
    const capitalizedName = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
    if (capitalizedName in icons) return capitalizedName;
  }

  return null;
};

const IconSelector: React.FC<IconSelectorProps> = ({
  onSelectIcon,
  initialIcon,
  customIcons = [],
  customIconLibraries = [],
  disabledBuiltinIconLibraries = [],
  onUpdateCustomIcons,
  onUpdateCustomIconLibraries,
  readOnly = false
}) => {
  const [activeMode, setActiveMode] = useState<'lucide' | 'library'>(() =>
    isImageIconValue(initialIcon) ? 'library' : 'lucide'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIcon, setSelectedIcon] = useState(initialIcon || 'Folder');
  const [customIconName, setCustomIconName] = useState('');
  const [isValidIcon, setIsValidIcon] = useState(true);
  const [lucideIcons, setLucideIcons] = useState<Record<string, LucideIcon> | null>(null);

  useEffect(() => {
    let alive = true;
    loadLucideIcons()
      .then((icons) => {
        if (alive) setLucideIcons(icons);
      })
      .catch(() => {
        // 加载失败时仍可使用常用图标
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!lucideIcons || !customIconName.trim()) return;
    const resolved = resolveIconName(customIconName, lucideIcons);
    if (resolved) {
      setIsValidIcon(true);
      setSelectedIcon(resolved);
    } else {
      setIsValidIcon(false);
    }
  }, [lucideIcons, customIconName]);

  // 过滤图标
  const filteredIcons = commonIcons.filter(icon =>
    icon.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleSelect = (iconName: string) => {
    setSelectedIcon(iconName);
    setCustomIconName('');
    setIsValidIcon(true);
  };

  const handleCustomIconChange = (iconName: string) => {
    setCustomIconName(iconName);

    if (!iconName.trim()) {
      setIsValidIcon(true);
      return;
    }

    const resolved = resolveIconName(iconName, lucideIcons);
    if (resolved) {
      setIsValidIcon(true);
      setSelectedIcon(resolved);
    } else if (!lucideIcons) {
      setIsValidIcon(true);
    } else {
      setIsValidIcon(false);
    }
  };

  const handleConfirm = () => {
    onSelectIcon(selectedIcon);
  };

  const selectedDisplayLabel = isImageIconValue(selectedIcon)
    ? (selectedIcon.startsWith('data:image/') ? '自定义上传 / 文字图标' : selectedIcon)
    : selectedIcon;

  return (
    <div className="flex flex-col h-full">
      {/* Mode Switch */}
      <div className="px-4 pt-3 pb-2 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
        <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setActiveMode('lucide')}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeMode === 'lucide'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            内置图标 (Lucide)
          </button>
          <button
            type="button"
            onClick={() => setActiveMode('library')}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
              activeMode === 'library'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            第三方与自定义图标
          </button>
        </div>
      </div>

      {/* Current Selection & Confirm Bar */}
      <div className="px-4 py-3 bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-sm text-slate-600 dark:text-slate-400 shrink-0">当前选择:</span>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-600 min-w-0">
            <Icon name={selectedIcon} size={18} />
            <span className="text-sm font-medium dark:text-slate-200 max-w-[260px] truncate" title={selectedIcon}>
              {selectedDisplayLabel}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleConfirm}
          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors text-sm font-medium shrink-0"
        >
          确定选择
        </button>
      </div>

      {activeMode === 'lucide' ? (
        <>
          {/* Search */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-700">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="搜索图标..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
                autoFocus
              />
            </div>
          </div>

          {/* Custom Icon Input */}
          <div className="p-4 border-b border-slate-200 dark:border-slate-700">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-sm text-slate-600 dark:text-slate-400">输入 Lucide 图标名称:</span>
                <a
                  href="https://lucide.dev/icons/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <ExternalLink size={12} />
                  查看所有图标
                </a>
              </div>
              <div className="relative">
                <input
                  type="text"
                  placeholder="例如: star, heart, cloud..."
                  value={customIconName}
                  onChange={(e) => handleCustomIconChange(e.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border ${
                    customIconName && !isValidIcon
                      ? 'border-red-300 dark:border-red-700'
                      : 'border-slate-300 dark:border-slate-600'
                  } dark:bg-slate-700 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none`}
                />
                {customIconName && !isValidIcon && (
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    <span className="text-xs text-red-500">无效图标</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Icons Grid */}
          <div className="flex-1 overflow-y-auto p-4">
            {filteredIcons.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-slate-400">
                <Search size={40} className="mb-3 opacity-50" />
                <p>没有找到匹配的图标</p>
              </div>
            ) : (
              <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-10 gap-2">
                {filteredIcons.map(iconName => (
                  <button
                    key={iconName}
                    type="button"
                    onClick={() => handleSelect(iconName)}
                    className={`p-3 rounded-lg flex flex-col items-center justify-center gap-1 transition-all ${
                      selectedIcon === iconName
                        ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 ring-2 ring-blue-500'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                    title={iconName}
                  >
                    <Icon name={iconName} size={20} />
                    <span className="text-xs truncate w-full text-center">{iconName}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <IconLibraryBrowser
            selectedIcon={selectedIcon}
            customIcons={customIcons}
            customIconLibraries={customIconLibraries}
            disabledBuiltinIconLibraries={disabledBuiltinIconLibraries}
            onSelectIcon={(iconUrl) => {
              setSelectedIcon(iconUrl);
              setCustomIconName('');
              setIsValidIcon(true);
            }}
            onUpdateCustomIcons={onUpdateCustomIcons}
            onUpdateCustomIconLibraries={onUpdateCustomIconLibraries}
            readOnly={readOnly}
          />
        </div>
      )}
    </div>
  );
};

export default IconSelector;