import { useCallback, useMemo, useState } from 'react';
import type React from 'react';

const read = (key: string, defaults: string[]): string[] => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || '[]');
    if (!Array.isArray(saved)) return defaults;
    // Drop ids that no longer exist and append new ones so adding a panel never hides it.
    const known = saved.filter((id: unknown): id is string => typeof id === 'string' && defaults.includes(id));
    return [...known, ...defaults.filter((id) => !known.includes(id))];
  } catch {
    return defaults;
  }
};

/** Drag-to-reorder state for a set of panels; order persists per browser in localStorage. */
export const usePanelOrder = (storageKey: string, defaults: string[], groupOf: (id: string) => string = () => '') => {
  const [order, setOrder] = useState<string[]>(() => (typeof window === 'undefined' ? defaults : read(storageKey, defaults)));
  const [editing, setEditing] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  // Where the dragged panel would land: next to `id`, on its `before` or `after` side, laid out `h` (row) or `v` (stack).
  const [over, setOver] = useState<{ id: string; side: 'before' | 'after'; axis: 'h' | 'v' } | null>(null);

  const persist = useCallback(
    (next: string[]) => {
      setOrder(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* storage unavailable; order only lasts for this page view */
      }
    },
    [storageKey],
  );

  // Insert `from` right before or after `to`, exactly where the glowing line was shown.
  const move = useCallback(
    (from: string, to: string, side: 'before' | 'after') => {
      if (from === to) return;
      const next = order.filter((id) => id !== from);
      const at = next.indexOf(to);
      if (at < 0) return;
      next.splice(side === 'before' ? at : at + 1, 0, from);
      if (next.every((id, i) => id === order[i])) return;
      persist(next);
    },
    [order, persist],
  );

  // Side-by-side panels (narrower than their row) are ordered left/right; full-width ones top/bottom.
  // Dragging a panel of another kind (a wide panel over a small card, or the reverse) always stacks above/below: the line spans the target's top or bottom edge.
  const placement = (e: React.DragEvent, targetId: string) => {
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const parentWidth = el.parentElement?.getBoundingClientRect().width || rect.width;
    const mixed = !!dragging && groupOf(dragging) !== groupOf(targetId);
    const axis: 'h' | 'v' = !mixed && rect.width < parentWidth * 0.75 ? 'h' : 'v';
    const side: 'before' | 'after' = axis === 'h'
      ? (e.clientX < rect.left + rect.width / 2 ? 'before' : 'after')
      : (e.clientY < rect.top + rect.height / 2 ? 'before' : 'after');
    return { side, axis };
  };

  const reset = useCallback(() => {
    persist(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persist]);

  const panelProps = useCallback(
    (id: string) => ({
      draggable: editing,
      className: editing
        ? `panel-editing${over?.id === id && dragging !== id ? ` panel-drop-${over.side} panel-drop-${over.axis}` : ''}${dragging === id ? ' panel-dragging' : ''}`
        : undefined,
      onDragStart: (e: React.DragEvent) => {
        if (!editing) return;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', id);
        setDragging(id);
      },
      onDragOver: (e: React.DragEvent) => {
        if (!editing || !dragging) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragging === id) {
          setOver(null);
          return;
        }
        const next = { id, ...placement(e, id) };
        setOver((prev) => (prev && prev.id === next.id && prev.side === next.side && prev.axis === next.axis ? prev : next));
      },
      onDrop: (e: React.DragEvent) => {
        if (!editing || !dragging) return;
        e.preventDefault();
        const { side } = placement(e, id);
        move(dragging, id, side);
        setDragging(null);
        setOver(null);
      },
      onDragEnd: () => {
        setDragging(null);
        setOver(null);
      },
    }),
    [dragging, editing, groupOf, move, over], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const isDefault = useMemo(() => order.every((id, i) => id === defaults[i]), [order, defaults]);
  return { order, editing, setEditing, panelProps, reset, isDefault };
};
