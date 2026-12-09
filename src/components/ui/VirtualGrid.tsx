'use client';

import React, { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useWindowedRows } from '@/lib/use-windowed-rows';

interface VirtualGridProps<T> {
  items: T[];
  keyOf: (item: T) => string;
  renderItem: (item: T, measureRef?: (el: HTMLElement | null) => void) => React.ReactNode;
  className?: string;
  scrollRef: RefObject<HTMLElement | null>;
  estimate?: number;
  gap?: number;
  overscan?: number;
}

interface Row<T> {
  key: string;
  items: T[];
}

/** Windowed CSS grid. Tracks are still auto-filled by CSS; only off-screen
 * rows are replaced with spacers, so columns and styling stay untouched. */
export default function VirtualGrid<T>({
  items,
  keyOf,
  renderItem,
  className,
  scrollRef,
  estimate = 120,
  gap = 12,
  overscan = 3,
}: VirtualGridProps<T>) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [columns, setColumns] = useState(1);
  const keyRef = useRef(keyOf);
  keyRef.current = keyOf;

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;
    const update = () => {
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
      setColumns(Math.max(1, tracks));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  const rows = useMemo<Row<T>[]>(() => {
    const result: Row<T>[] = [];
    for (let index = 0; index < items.length; index += columns) {
      const slice = items.slice(index, index + columns);
      result.push({ key: slice.map((item) => keyRef.current(item)).join('|'), items: slice });
    }
    return result;
  }, [items, columns]);

  const rowIds = useMemo(() => rows.map((row) => row.key), [rows]);
  const virtual = useWindowedRows(rowIds, { estimate, gap, overscan, scrollRef, originRef: gridRef });

  return (
    <div ref={gridRef} className={className} data-virtual-range={`${virtual.range.start}:${virtual.range.end}:${Math.round(virtual.padTop)}`}>
      {virtual.padTop > 0 && (
        <div aria-hidden="true" style={{ gridColumn: '1 / -1', height: Math.max(0, virtual.padTop - gap) }} />
      )}
      {rows.slice(virtual.range.start, virtual.range.end).map((row) => (
        <React.Fragment key={row.key}>
          {row.items.map((item, index) => (
            <React.Fragment key={keyRef.current(item)}>
              {renderItem(item, index === 0 ? virtual.measureFor(row.key) : undefined)}
            </React.Fragment>
          ))}
        </React.Fragment>
      ))}
      {virtual.padBottom > 0 && (
        <div aria-hidden="true" style={{ gridColumn: '1 / -1', height: Math.max(0, virtual.padBottom - gap) }} />
      )}
    </div>
  );
}
