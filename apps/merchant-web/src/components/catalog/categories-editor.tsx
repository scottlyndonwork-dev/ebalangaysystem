'use client';
import {
  type Announcements,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { queryKeys, useApiClient } from '@ebalangay/api-client';
import { useTranslation } from '@ebalangay/i18n/react';
import type { ProductCategory } from '@ebalangay/shared';
import { Button, cn, ConfirmDialog, Dialog } from '@ebalangay/ui-web';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GripVertical } from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';
import { FormError } from '@/components/code-form';
import { categoryTree, moveCategory, withOrder } from '@/lib/catalog';
import { useErrorText } from '@/lib/use-error-text';
import { CategoryForm } from './category-form';

export function CategoriesEditor({
  storeId,
  initial,
}: {
  storeId: string;
  initial: readonly ProductCategory[];
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const api = useApiClient();
  const qc = useQueryClient();
  const errorText = useErrorText();
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: queryKeys.products.categories(storeId),
    queryFn: ({ signal }) => api.categories.all(storeId, signal),
    initialData: [...initial],
  });
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.products.all() });
  const reorder = useMutation({
    mutationFn: (ids: string[]) => api.categories.reorder(storeId, { ids }),
    // Also after a failure: someone else may have changed the categories.
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.categories.remove(storeId, id),
    onSettled: refresh,
  });

  // The new order shows at once; the server's comes back with the refresh.
  const categories =
    reorder.isPending && reorder.variables ? withOrder(list.data, reorder.variables) : list.data;
  const tree = categoryTree(categories);
  const mains = tree.map((g) => g.category);
  const move = (id: string, overId: string) => {
    const ids = moveCategory(categories, id, overId);
    if (ids) reorder.mutate(ids);
  };
  const row = (c: ProductCategory, hasChildren: boolean) => (
    <CategoryRow
      category={c}
      mains={mains}
      hasChildren={hasChildren}
      onSaved={() => void refresh()}
      onRemove={async () => {
        await remove.mutateAsync(c.id).catch(() => undefined);
      }}
    />
  );
  const error = reorder.error ?? remove.error ?? list.error;

  return (
    <div className="flex flex-col gap-4">
      <FormError>{error ? errorText(error) : null}</FormError>
      {tree.length ? (
        <SortableList
          label={t('catalog.tabs.categories')}
          items={mains}
          disabled={reorder.isPending}
          onMove={move}
          render={(c) => {
            const children = tree.find((g) => g.category.id === c.id)?.children ?? [];
            return (
              <>
                {row(c, children.length > 0)}
                {children.length ? (
                  <div className="ml-6 mt-2 sm:ml-10">
                    <SortableList
                      label={t('catalog.categories.subsOf', { name: c.name })}
                      items={children}
                      disabled={reorder.isPending}
                      onMove={move}
                      render={(sub) => row(sub, false)}
                    />
                  </div>
                ) : null}
              </>
            );
          }}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{t('catalog.categories.empty')}</p>
      )}
      <div>
        <Dialog
          open={adding}
          onOpenChange={setAdding}
          trigger={<Button>{t('catalog.categories.add')}</Button>}
          title={t('catalog.categories.add')}
          closeLabel={t('common:actions.close')}
        >
          <CategoryForm
            storeId={storeId}
            category={null}
            mains={mains}
            hasChildren={false}
            onSaved={() => {
              setAdding(false);
              void refresh();
            }}
          />
        </Dialog>
      </div>
    </div>
  );
}

/**
 * The place whose top or bottom is nearest. Categories differ in height by their subcategories,
 * so comparing middles would jump over the tall ones.
 */
const closestEdge: CollisionDetection = ({ collisionRect, droppableRects, droppableContainers }) =>
  droppableContainers
    .flatMap((droppableContainer) => {
      const rect = droppableRects.get(droppableContainer.id);
      if (!rect) return [];
      const value = Math.min(
        Math.abs(rect.top - collisionRect.top),
        Math.abs(rect.bottom - collisionRect.bottom),
      );
      return [{ id: droppableContainer.id, data: { droppableContainer, value } }];
    })
    .sort((a, b) => a.data.value - b.data.value);

/** One level of categories that can be dragged, by mouse, touch or keyboard, among themselves. */
function SortableList({
  label,
  items,
  disabled,
  onMove,
  render,
}: {
  label: string;
  items: readonly ProductCategory[];
  disabled: boolean;
  onMove: (id: string, overId: string) => void;
  render: (category: ProductCategory) => ReactNode;
}) {
  const { t } = useTranslation('merchant');
  // Without a fixed id the server and the browser would number the hints differently.
  const id = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const name = (x: string | number) => items.find((c) => c.id === x)?.name ?? '';
  const position = (x: string | number) => items.findIndex((c) => c.id === x) + 1;
  // Picking up also counts as being over its own place, which would drown out "picked up".
  const moved = useRef(false);
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      moved.current = false;
      return t('catalog.drag.start', { name: name(active.id) });
    },
    onDragOver: ({ active, over }) => {
      if (!moved.current && over?.id === active.id) return undefined;
      moved.current = true;
      return over
        ? t('catalog.drag.over', {
            name: name(active.id),
            position: position(over.id),
            total: items.length,
          })
        : undefined;
    },
    onDragEnd: ({ active, over }) =>
      over
        ? t('catalog.drag.end', {
            name: name(active.id),
            position: position(over.id),
            total: items.length,
          })
        : t('catalog.drag.cancel', { name: name(active.id) }),
    onDragCancel: ({ active }) => t('catalog.drag.cancel', { name: name(active.id) }),
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) onMove(String(active.id), String(over.id));
  };
  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={closestEdge}
      onDragEnd={onDragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t('catalog.drag.help') },
      }}
    >
      <SortableContext
        items={items.map((c) => c.id)}
        strategy={verticalListSortingStrategy}
        disabled={disabled}
      >
        <ul aria-label={label} className="flex flex-col gap-2">
          {items.map((c) => (
            <SortableItem key={c.id} category={c} disabled={disabled || items.length < 2}>
              {render(c)}
            </SortableItem>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function SortableItem({
  category: c,
  disabled,
  children,
}: {
  category: ProductCategory;
  disabled: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation('merchant');
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: c.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('flex items-start gap-1', isDragging && 'relative z-10 opacity-80')}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t('catalog.drag.handle', { name: c.name })}
        aria-disabled={disabled}
        // Touch on the handle drags; elsewhere it still scrolls the page.
        className="mt-1.5 flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted aria-disabled:opacity-40"
      >
        <GripVertical aria-hidden className="size-4" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}

function CategoryRow({
  category: c,
  mains,
  hasChildren,
  onSaved,
  onRemove,
}: {
  category: ProductCategory;
  mains: readonly ProductCategory[];
  hasChildren: boolean;
  onSaved: () => void;
  onRemove: () => Promise<void>;
}) {
  const { t } = useTranslation(['merchant', 'common']);
  const [open, setOpen] = useState<'edit' | 'add' | null>(null);
  const dialog = (kind: 'edit' | 'add') => ({
    open: open === kind,
    onOpenChange: (next: boolean) => setOpen(next ? kind : null),
    closeLabel: t('common:actions.close'),
  });
  const saved = () => {
    setOpen(null);
    onSaved();
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-background px-3 py-1.5 text-sm">
      <div className={cn('min-w-0 flex-1 basis-40', !c.isActive && 'opacity-60')}>
        <p className="break-words font-medium">{c.name}</p>
        <p className="text-xs text-muted-foreground">
          {t('catalog.categories.count', { count: c.productCount })}
        </p>
      </div>
      {c.isActive ? null : (
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
          {t('catalog.categories.hidden')}
        </span>
      )}
      <div className="flex gap-1">
        {c.parentId ? null : (
          <Dialog
            {...dialog('add')}
            trigger={
              <Button
                variant="ghost"
                size="sm"
                aria-label={t('catalog.categories.addSubTo', { name: c.name })}
              >
                {t('catalog.categories.addSub')}
              </Button>
            }
            title={t('catalog.categories.addSubTo', { name: c.name })}
          >
            <CategoryForm
              storeId={c.merchantId}
              category={null}
              parentId={c.id}
              mains={mains}
              hasChildren={false}
              onSaved={saved}
            />
          </Dialog>
        )}
        <Dialog
          {...dialog('edit')}
          trigger={
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('catalog.categories.editNamed', { name: c.name })}
            >
              {t('common:actions.edit')}
            </Button>
          }
          title={t('catalog.categories.editNamed', { name: c.name })}
        >
          <CategoryForm
            storeId={c.merchantId}
            category={c}
            mains={mains}
            hasChildren={hasChildren}
            onSaved={saved}
          />
        </Dialog>
        <ConfirmDialog
          trigger={
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('catalog.categories.deleteNamed', { name: c.name })}
            >
              {t('common:actions.delete')}
            </Button>
          }
          title={t('catalog.categories.deleteTitle', { name: c.name })}
          description={t('catalog.categories.deleteBody')}
          confirmLabel={t('common:actions.delete')}
          cancelLabel={t('common:actions.cancel')}
          destructive
          onConfirm={onRemove}
        />
      </div>
    </div>
  );
}
