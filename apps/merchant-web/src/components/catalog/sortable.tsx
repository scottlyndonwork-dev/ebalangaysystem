'use client';
import {
  type Announcements,
  type CollisionDetection,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  type SortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useTranslation } from '@ebalangay/i18n/react';
import { cn } from '@ebalangay/ui-web';
import { GripVertical } from 'lucide-react';
import { type ReactNode, useId, useRef } from 'react';

/** Things that can be put in order by mouse, touch or keyboard, with spoken feedback. */
export function SortableArea({
  items,
  disabled,
  strategy,
  collisionDetection,
  onMove,
  children,
}: {
  items: readonly { id: string; name: string }[];
  disabled: boolean;
  strategy: SortingStrategy;
  collisionDetection: CollisionDetection;
  onMove: (id: string, overId: string) => void;
  children: ReactNode;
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
  return (
    <DndContext
      id={id}
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragEnd={({ active, over }) => {
        if (over) onMove(String(active.id), String(over.id));
      }}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t('catalog.drag.help') },
      }}
    >
      <SortableContext items={items.map((c) => c.id)} strategy={strategy} disabled={disabled}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

/** One item of a list inside <SortableArea />, with its handle first. */
export function SortableItem({
  id,
  name,
  disabled,
  className,
  handleClassName,
  children,
}: {
  id: string;
  name: string;
  disabled: boolean;
  className?: string;
  handleClassName?: string;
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
  } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(className, isDragging && 'relative z-10 opacity-80')}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t('catalog.drag.handle', { name })}
        aria-disabled={disabled}
        // Touch on the handle drags; elsewhere it still scrolls the page.
        className={cn(
          'flex size-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted aria-disabled:opacity-40',
          handleClassName,
        )}
      >
        <GripVertical aria-hidden className="size-4" />
      </button>
      {children}
    </li>
  );
}
