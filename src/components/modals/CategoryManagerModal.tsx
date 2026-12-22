import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ArrowUp, ArrowDown, ArrowUpToLine, ArrowDownToLine, GripVertical, Trash2, Edit2, Plus, Check, Palette, Square, CheckSquare, Eye, EyeOff, CornerDownRight } from 'lucide-react';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { moveCategoryToEdgeWithinSiblings, reorderCategoriesWithinSiblings } from '../../utils/sorting';
import { Category, CustomIconItem, CustomIconLibrarySource } from '../../types';
import { useDialog } from '../ui/DialogProvider';
import Icon from '../ui/Icon';
import { generateId } from '../../utils/id';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useI18n } from '../../i18n';
const IconSelector = React.lazy(() => import('../ui/IconSelector'));
import {
  canSetParent,
  flattenCategoryTree,
  getCategoryCascadeIds,
  getChildCategories,
  getSiblingCategories,
  getTopLevelCategories,
  isTopLevelCategory
} from '../../utils/categoryTree';

interface CategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  onUpdateCategories: (newCategories: Category[]) => void;
  onDeleteCategory: (id: string) => void;
  onDeleteCategories?: (ids: string[]) => void;
  closeOnBackdrop?: boolean;
  customIcons?: CustomIconItem[];
  customIconLibraries?: CustomIconLibrarySource[];
  disabledBuiltinIconLibraries?: string[];
  onUpdateCustomIcons?: (next: CustomIconItem[]) => void;
  onUpdateCustomIconLibraries?: (next: CustomIconLibrarySource[]) => void;
  readOnly?: boolean;
}

const CategoryManagerModal: React.FC<CategoryManagerModalProps> = ({
  isOpen,
  onClose,
  categories,
  onUpdateCategories,
  onDeleteCategory,
  onDeleteCategories,
  closeOnBackdrop = true,
  customIcons = [],
  customIconLibraries = [],
  disabledBuiltinIconLibraries = [],
  onUpdateCustomIcons,
  onUpdateCustomIconLibraries,
  readOnly = false
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editIcon, setEditIcon] = useState('');
  const [editHidden, setEditHidden] = useState(false);
  const [editParentId, setEditParentId] = useState('');

  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('Folder');
  const [newCatHidden, setNewCatHidden] = useState(false);
  const [newCatParentId, setNewCatParentId] = useState('');

  const [isIconSelectorOpen, setIsIconSelectorOpen] = useState(false);
  const [iconSelectorTarget, setIconSelectorTarget] = useState<'edit' | 'new' | null>(null);

  // 多选模式状态
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(new Set());
  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const { notify, confirm } = useDialog();
  const { t } = useI18n();
  const dialogRef = useFocusTrap<HTMLDivElement>(isOpen, onClose);
  const closeIconSelector = React.useCallback(() => {
    setIsIconSelectorOpen(false);
    setIconSelectorTarget(null);
  }, []);
  const iconSelectorDialogRef = useFocusTrap<HTMLDivElement>(isOpen && isIconSelectorOpen, closeIconSelector);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  // 带层级的展示顺序（顶级在前，子分类紧随其父）
  const categoryNodes = React.useMemo(() => flattenCategoryTree(categories), [categories]);
  const sortableIds = React.useMemo(() => categoryNodes.map(n => n.cat.id), [categoryNodes]);
  const activeDragCategory = React.useMemo(
    () => (activeDragId ? categories.find(c => c.id === activeDragId) ?? null : null),
    [activeDragId, categories]
  );

  if (!isOpen) return null;

  const handleDragStart = (event: DragStartEvent) => {
    setActiveDragId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const next = reorderCategoriesWithinSiblings(categories, String(active.id), String(over.id));
    if (next !== categories) {
      onUpdateCategories(next);
    }
  };

  const handleMoveToEdge = (cat: Category, edge: 'top' | 'bottom') => {
    const next = moveCategoryToEdgeWithinSiblings(categories, cat.id, edge);
    if (next !== categories) {
      onUpdateCategories(next);
    }
  };

  // 切换多选模式
  const toggleBatchMode = () => {
    setIsBatchMode(!isBatchMode);
    setSelectedCategories(new Set()); // 清空选中
  };

  // 切换分类选中状态
  const toggleCategorySelection = (categoryId: string) => {
    const newSelected = new Set(selectedCategories);
    if (newSelected.has(categoryId)) {
      newSelected.delete(categoryId);
    } else {
      newSelected.add(categoryId);
    }
    setSelectedCategories(newSelected);
  };

  // 全选/取消全选
  const toggleSelectAll = () => {
    if (selectedCategories.size === categories.length) {
      // 已全选,取消全选
      setSelectedCategories(new Set());
    } else {
      // 全选所有分类
      const allIds = new Set(categories.map(c => c.id));
      setSelectedCategories(allIds);
    }
  };

  const getFallbackCategory = (excludeIds: Set<string>) => {
    // 级联：被删除分类的子分类也一并排除
    const cascadeExclude = new Set(getCategoryCascadeIds(categories, Array.from(excludeIds)));
    const remaining = categories.filter(c => !cascadeExclude.has(c.id));
    if (remaining.length === 0) return null;
    const common = remaining.find(c => c.id === 'common');
    if (common) return common;
    // 优先把书签落到顶级分类，避免落到子分类里难以发现
    return remaining.find(c => isTopLevelCategory(remaining, c)) || remaining[0];
  };

  // 批量删除
  const handleBatchDelete = async () => {
    if (selectedCategories.size === 0) {
      notify(t('categoryManager.selectToDelete'), 'warning');
      return;
    }

    const fallbackCategory = getFallbackCategory(selectedCategories);
    if (!fallbackCategory) {
      notify(t('dataStore.keepOneCategory'), 'warning');
      return;
    }

    const shouldDelete = await confirm({
      title: t('categoryManager.deleteTitle'),
      message: t('categoryManager.batchDeleteConfirm', {
        count: selectedCategories.size,
        childHint: buildChildHint(Array.from(selectedCategories)),
        fallback: fallbackCategory.name
      }),
      confirmText: t('common.delete'),
      cancelText: t('common.cancel'),
      variant: 'danger'
    });

    if (!shouldDelete) return;

    if (onDeleteCategories) {
      onDeleteCategories(Array.from(selectedCategories));
    } else {
      selectedCategories.forEach(id => onDeleteCategory(id));
    }
    setSelectedCategories(new Set());
    setIsBatchMode(false);
  };

  const handleMove = (cat: Category, direction: 'up' | 'down') => {
    // 只在同级内移动，避免把子分类挪到别的父分类下面
    const siblings = getSiblingCategories(categories, cat);
    const currentIndex = siblings.findIndex(c => c.id === cat.id);
    if (currentIndex === -1) return;

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= siblings.length) return;

    const target = siblings[targetIndex];
    const newCats = [...categories];
    const a = newCats.findIndex(c => c.id === cat.id);
    const b = newCats.findIndex(c => c.id === target.id);
    if (a === -1 || b === -1) return;
    [newCats[a], newCats[b]] = [newCats[b], newCats[a]];
    onUpdateCategories(newCats);
  };

  const handleStartEdit = (cat: Category) => {
    startEdit(cat);
  };

  // 删除提示：附带将被级联删除的子分类数量
  const buildChildHint = (ids: string[]) => {
    const cascade = getCategoryCascadeIds(categories, ids);
    const extra = cascade.length - new Set(ids).size;
    return extra > 0 ? t('categoryManager.childCascadeHint', { count: extra }) : '';
  };

  const handleDeleteClick = async (cat: Category) => {
    const fallbackCategory = getFallbackCategory(new Set([cat.id]));
    if (!fallbackCategory) {
      notify(t('dataStore.keepOneCategory'), 'warning');
      return;
    }

    const childHint = buildChildHint([cat.id]);
    const prompt = cat.id === 'common'
      ? t('categoryManager.deleteDefaultConfirm', { name: cat.name, childHint, fallback: fallbackCategory.name })
      : t('categoryManager.deleteSingleConfirm', { name: cat.name, childHint, fallback: fallbackCategory.name });

    const shouldDelete = await confirm({
      title: t('categoryManager.deleteTitle'),
      message: prompt,
      confirmText: t('common.delete'),
      cancelText: t('common.cancel'),
      variant: 'danger'
    });

    if (shouldDelete) {
      onDeleteCategory(cat.id);
    }
  };

  const startEdit = (cat: Category) => {
    setEditingId(cat.id);
    setEditName(cat.name);
    setEditIcon(cat.icon);
    setEditHidden(!!cat.hidden);
    setEditParentId(cat.parentId || '');
  };

  const saveEdit = () => {
    if (!editingId || !editName.trim()) return;
    // 防止把有子分类的分类挂到别人下面（会形成三级）
    const nextParentId = editParentId && canSetParent(categories, editingId, editParentId)
      ? editParentId
      : undefined;
    const newCats = categories.map(c => c.id === editingId ? {
      ...c,
      name: editName.trim(),
      icon: editIcon,
      hidden: editHidden,
      parentId: nextParentId
    } : c);
    onUpdateCategories(newCats);
    setEditingId(null);
  };

  const handleAdd = () => {
    if (!newCatName.trim()) return;
    const newCat: Category = {
      id: generateId(),
      name: newCatName.trim(),
      icon: newCatIcon,
      hidden: newCatHidden,
      parentId: newCatParentId || undefined
    };
    onUpdateCategories([...categories, newCat]);
    setNewCatName('');
    setNewCatIcon('Folder');
    setNewCatHidden(false);
    setNewCatParentId('');
  };

  const openIconSelector = (target: 'edit' | 'new') => {
    setIconSelectorTarget(target);
    setIsIconSelectorOpen(true);
  };

  const handleIconSelect = (iconName: string) => {
    if (iconSelectorTarget === 'edit') {
      setEditIcon(iconName);
    } else if (iconSelectorTarget === 'new') {
      setNewCatIcon(iconName);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      onClick={closeOnBackdrop ? onClose : undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ynav-category-manager-title"
        tabIndex={-1}
        className="bg-white dark:bg-slate-800 rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden border border-slate-200 dark:border-slate-700 flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-heading flex justify-between items-center p-4 border-b border-slate-200 dark:border-slate-700">
          <h3 id="ynav-category-manager-title" className="text-lg font-semibold dark:text-white">{t('categoryManager.title')}</h3>
          <div className="flex items-center gap-2">
            {/* 多选模式切换按钮 */}
            <button
              onClick={toggleBatchMode}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${isBatchMode
                ? 'bg-accent text-white'
                : 'bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600'
                }`}
            >
              {isBatchMode ? t('categoryManager.batchOn') : t('categoryManager.batchOff')}
            </button>
            <button onClick={onClose} aria-label={t('categoryManager.closeAria')} className="p-1 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-full transition-colors">
              <X className="w-5 h-5 dark:text-slate-400" />
            </button>
          </div>
        </div>

        {/* 多选模式工具栏 */}
        {isBatchMode && (
          <div className="px-4 py-2 bg-accent/10 dark:bg-accent/20 border-b border-accent/20 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button
                onClick={toggleSelectAll}
                className="flex items-center gap-2 text-sm text-accent dark:text-accent hover:opacity-80"
              >
                {selectedCategories.size === categories.length ? (
                  <CheckSquare size={16} />
                ) : (
                  <Square size={16} />
                )}
                <span>{t('common.selectAll')}</span>
              </button>
              <span className="text-sm text-slate-600 dark:text-slate-400">
                {t('categoryManager.selectedCount', { count: selectedCategories.size })}
              </span>
            </div>
            <button
              onClick={handleBatchDelete}
              disabled={selectedCategories.size === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium transition-colors"
            >
              <Trash2 size={14} />
              <span>{t('categoryManager.deleteSelected')}</span>
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
            onDragCancel={() => setActiveDragId(null)}
          >
            <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
          {categoryNodes.map(({ cat, depth, hasChildren }) => {
            // 上下移动只在同级内生效，因此要按同级列表判断边界
            const siblings = getSiblingCategories(categories, cat);
            const siblingIndex = siblings.findIndex(c => c.id === cat.id);
            const canMoveUp = siblingIndex > 0;
            const canMoveDown = siblingIndex !== -1 && siblingIndex < siblings.length - 1;
            const canDrag = !isBatchMode && !readOnly && editingId !== cat.id && siblings.length > 1;

            return (
            <SortableCategoryRow
              key={cat.id}
              id={cat.id}
              disabled={!canDrag}
              depth={depth}
              className={`flex flex-col p-3 rounded-lg group gap-2 ${isBatchMode && selectedCategories.has(cat.id)
                ? 'bg-accent/10 dark:bg-accent/20 border-2 border-accent'
                : depth > 0
                  ? 'bg-slate-50/70 dark:bg-slate-700/30 border border-slate-200/60 dark:border-slate-700/50'
                  : 'bg-slate-50 dark:bg-slate-700/50'
                }`}
              dragHandleTitle={t('categoryManager.dragHandle')}
              showHandle={!isBatchMode && !readOnly && editingId !== cat.id}
              handleDisabled={!canDrag}
            >
              <div className="flex items-center gap-2 flex-1 min-w-0">
                {/* 多选模式复选框 */}
                {isBatchMode && (
                  <button
                    onClick={() => toggleCategorySelection(cat.id)}
                    aria-label={t('categoryManager.selectAria', { name: cat.name })}
                    aria-pressed={selectedCategories.has(cat.id)}
                    className="flex-shrink-0 p-1"
                  >
                    {selectedCategories.has(cat.id) ? (
                      <CheckSquare size={18} className="text-accent" />
                    ) : (
                      <Square size={18} className="text-slate-400 hover:text-accent" />
                    )}
                  </button>
                )}

                {/* Order Controls - 非多选模式显示 */}
                {!isBatchMode && (
                  <div className="flex items-center gap-0.5 mr-1 shrink-0">
                    {siblings.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleMoveToEdge(cat, 'top')}
                        disabled={!canMoveUp}
                        className="p-0.5 text-slate-400 hover:text-blue-500 disabled:opacity-25"
                        title={t('categoryManager.moveTop')}
                        aria-label={`${t('categoryManager.moveTop')} ${cat.name}`}
                      >
                        <ArrowUpToLine size={13} />
                      </button>
                    )}
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        onClick={() => handleMove(cat, 'up')}
                        disabled={!canMoveUp}
                        className="p-0.5 text-slate-400 hover:text-blue-500 disabled:opacity-30"
                        title={t('categoryManager.moveUp')}
                      >
                        <ArrowUp size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(cat, 'down')}
                        disabled={!canMoveDown}
                        className="p-0.5 text-slate-400 hover:text-blue-500 disabled:opacity-30"
                        title={t('categoryManager.moveDown')}
                      >
                        <ArrowDown size={13} />
                      </button>
                    </div>
                    {siblings.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleMoveToEdge(cat, 'bottom')}
                        disabled={!canMoveDown}
                        className="p-0.5 text-slate-400 hover:text-blue-500 disabled:opacity-25"
                        title={t('categoryManager.moveBottom')}
                        aria-label={`${t('categoryManager.moveBottom')} ${cat.name}`}
                      >
                        <ArrowDownToLine size={13} />
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2 flex-1 min-w-0">
                  {editingId === cat.id ? (
                    <div className="flex flex-col gap-2 flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <Icon name={editIcon} size={16} />
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="flex-1 p-1.5 px-2 text-sm rounded border border-accent dark:bg-slate-800 dark:text-white outline-none"
                          placeholder={t('categoryManager.namePlaceholder')}
                          autoFocus
                        />
                        <button
                          type="button"
                          className="p-1 text-slate-400 hover:text-blue-600 transition-colors"
                          onClick={() => openIconSelector('edit')}
                          title={t('categoryManager.chooseIcon')}
                        >
                          <Palette size={16} />
                        </button>
                        <button
                          type="button"
                          className={`p-1 transition-colors ${editHidden ? 'text-slate-700 dark:text-slate-200' : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'}`}
                          onClick={() => setEditHidden(!editHidden)}
                          title={editHidden ? t('categoryManager.hiddenTitle') : t('categoryManager.hideTitle')}
                        >
                          {editHidden ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                      {/* 所属父分类：只允许挂到顶级分类下（最多两级） */}
                      <div className="flex items-center gap-2">
                        <CornerDownRight size={14} className="text-slate-400 shrink-0" />
                        <select
                          value={editParentId}
                          onChange={(e) => setEditParentId(e.target.value)}
                          className="flex-1 p-1.5 px-2 text-sm rounded border border-slate-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white outline-none"
                          title={t('categoryManager.parentTitle')}
                        >
                          <option value="">{t('categoryManager.topLevel')}</option>
                          {getTopLevelCategories(categories)
                            .filter(parent => canSetParent(categories, cat.id, parent.id))
                            .map(parent => (
                              <option key={parent.id} value={parent.id}>{parent.name}</option>
                            ))}
                        </select>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 min-w-0">
                      {depth > 0 && <CornerDownRight size={13} className="text-slate-400 shrink-0" />}
                      <Icon name={cat.icon} size={16} />
                      <span className="font-medium dark:text-slate-200 truncate">
                        {cat.name}
                        {cat.hidden && (
                          <span className="ml-2 inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                            <EyeOff size={12} />
                            {t('categoryManager.hiddenBadge')}
                          </span>
                        )}
                        {cat.id === 'common' && (
                          <span className="ml-2 text-xs text-slate-400">{t('categoryManager.defaultBadge')}</span>
                        )}
                        {hasChildren && (
                          <span className="ml-2 text-xs text-slate-400">
                            {t('categoryManager.childCount', { count: getChildCategories(categories, cat.id).length })}
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                </div>

                {/* Actions */}
                {!isBatchMode && (
                  <div className="flex items-center gap-1 self-start mt-1">
                    {editingId === cat.id ? (
                      <button onClick={saveEdit} className="text-green-500 hover:bg-green-50 dark:hover:bg-slate-600 p-1.5 rounded bg-white dark:bg-slate-800 shadow-sm border border-slate-200 dark:border-slate-600"><Check size={16} /></button>
                    ) : (
                      <>
                        <button
                          onClick={() => {
                            const newCats = categories.map(c => c.id === cat.id ? { ...c, hidden: !c.hidden } : c);
                            onUpdateCategories(newCats);
                          }}
                          className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded"
                          title={cat.hidden ? t('categoryManager.unhide') : t('categoryManager.setHidden')}
                        >
                          {cat.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                        <button onClick={() => handleStartEdit(cat)} className="p-1.5 text-slate-400 hover:text-blue-500 hover:bg-slate-200 dark:hover:bg-slate-600 rounded">
                          <Edit2 size={14} />
                        </button>
                        <button
                          aria-label={t('categoryManager.deleteAria', { name: cat.name })}
                          onClick={() => handleDeleteClick(cat)}
                          className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-slate-200 dark:hover:bg-slate-600 rounded"
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </SortableCategoryRow>
            );
          })}
            </SortableContext>
            <DragOverlay dropAnimation={null}>
              {activeDragCategory ? (
                <div className="flex items-center gap-2.5 p-3 rounded-lg bg-white dark:bg-slate-800 border-2 border-accent shadow-2xl pointer-events-none">
                  <GripVertical size={15} className="text-accent shrink-0" />
                  <Icon name={activeDragCategory.icon} size={16} />
                  <span className="font-medium dark:text-slate-100 truncate">{activeDragCategory.name}</span>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50">
          <label className="text-xs font-semibold text-slate-500 uppercase mb-2 block">{t('categoryManager.addNew')}</label>
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <Icon name={newCatIcon} size={16} />
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder={t('categoryManager.namePlaceholder')}
                className="flex-1 p-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none"
              />
              <button
                type="button"
                className="p-1 text-gray-500 hover:text-blue-600 transition-colors"
                onClick={() => openIconSelector('new')}
                title={t('categoryManager.chooseIcon')}
              >
                <Palette size={16} />
              </button>
              <button
                type="button"
                className={`p-1 transition-colors ${newCatHidden ? 'text-slate-700 dark:text-slate-200' : 'text-gray-500 hover:text-slate-700 dark:hover:text-slate-200'}`}
                onClick={() => setNewCatHidden(!newCatHidden)}
                title={newCatHidden ? t('categoryManager.hiddenTitle') : t('categoryManager.hideTitle')}
              >
                {newCatHidden ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {/* 新建时可选择挂到某个顶级分类下，构成二级分类 */}
            <div className="flex items-center gap-2">
              <CornerDownRight size={14} className="text-slate-400 shrink-0" />
              <select
                value={newCatParentId}
                onChange={(e) => setNewCatParentId(e.target.value)}
                className="flex-1 p-2 rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-700 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                title={t('categoryManager.parentTitle')}
              >
                <option value="">{t('categoryManager.topLevel')}</option>
                {getTopLevelCategories(categories).map(parent => (
                  <option key={parent.id} value={parent.id}>{parent.name}</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end">
              <button
                onClick={handleAdd}
                disabled={!newCatName.trim()}
                className="bg-accent text-white hover:opacity-90 disabled:opacity-50 px-4 py-2 rounded-lg transition-colors flex items-center"
              >
                <Plus size={18} />
              </button>
            </div>
          </div>

          {/* 图标选择器弹窗：独立 portal 与焦点陷阱，Esc/遮罩只关闭最上层 */}
          {isIconSelectorOpen && createPortal(
            <div
              className="fixed inset-0 z-[105] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
              onClick={(event) => {
                event.stopPropagation();
                if (closeOnBackdrop) closeIconSelector();
              }}
            >
              <div
                ref={iconSelectorDialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="ynav-icon-selector-title"
                tabIndex={-1}
                className="bg-white dark:bg-slate-800 rounded-lg shadow-xl w-full max-w-2xl max-h-[80vh] overflow-hidden flex flex-col outline-none"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-slate-700">
                  <h3 id="ynav-icon-selector-title" className="text-lg font-semibold text-slate-800 dark:text-slate-200">{t('categoryManager.chooseIcon')}</h3>
                  <button
                    type="button"
                    onClick={closeIconSelector}
                    aria-label={t('categoryManager.closeIconSelector')}
                    className="p-1 rounded-md text-slate-400 hover:text-slate-600 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>
                <div className="flex-1 overflow-auto p-4">
                  <React.Suspense fallback={<div className="py-12 text-center text-sm text-slate-400">{t('categoryManager.loadingIcons')}</div>}>
                    <IconSelector
                      initialIcon={iconSelectorTarget === 'edit' ? editIcon : newCatIcon}
                      customIcons={customIcons}
                      customIconLibraries={customIconLibraries}
                      disabledBuiltinIconLibraries={disabledBuiltinIconLibraries}
                      onUpdateCustomIcons={onUpdateCustomIcons}
                      onUpdateCustomIconLibraries={onUpdateCustomIconLibraries}
                      readOnly={readOnly}
                      onSelectIcon={(iconName) => {
                        handleIconSelect(iconName);
                        closeIconSelector();
                      }}
                    />
                  </React.Suspense>
                </div>
              </div>
            </div>,
            document.body
          )}

        </div>
      </div>
    </div>
  );
};

interface SortableCategoryRowProps {
  id: string;
  disabled: boolean;
  depth: number;
  className: string;
  dragHandleTitle: string;
  showHandle: boolean;
  handleDisabled: boolean;
  children: React.ReactNode;
}

const SortableCategoryRow: React.FC<SortableCategoryRowProps> = ({
  id,
  disabled,
  depth,
  className,
  dragHandleTitle,
  showHandle,
  handleDisabled,
  children
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id, disabled });

  const style: React.CSSProperties = {
    marginLeft: depth * 24,
    transform: CSS.Transform.toString(transform),
    transition: isDragging ? 'none' : transition,
    opacity: isDragging ? 0.4 : 1,
    zIndex: isDragging ? 20 : 'auto',
  };

  return (
    <div ref={setNodeRef} style={style} className={className}>
      <div className="flex items-center gap-1.5">
        {showHandle && (
          <button
            type="button"
            disabled={handleDisabled}
            className={`touch-none p-1 text-slate-400 shrink-0 transition-colors ${handleDisabled ? 'opacity-25 cursor-default' : 'cursor-grab active:cursor-grabbing hover:text-accent'}`}
            title={dragHandleTitle}
            aria-label={dragHandleTitle}
            {...attributes}
            {...listeners}
          >
            <GripVertical size={15} />
          </button>
        )}
        {children}
      </div>
    </div>
  );
};

export default CategoryManagerModal;
