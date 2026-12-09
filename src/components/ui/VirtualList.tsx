'use client';

import React, { useMemo, useRef, type RefObject } from 'react';
import { useWindowedRows } from '@/lib/use-windowed-rows';

interface VirtualListProps<T> {
  items: T[];
  keyOf: (item: T) => string;
  renderItem: (item: T, measureRef?: (el: HTMLElement | null) => void) => React.ReactNode;
  className?: string;
  scrollRef: RefObject<HTMLElement | null>;
  estimate?: number;
  gap?: number;
  overscan?: number;
}

/** Windowed flex-column list. Spacers preserve scroll height and offsets. */
export default function VirtualList<T>({
  items,
  keyOf,
  renderItem,
  className,
  scrollRef,
  estimate = 96,
  gap = 8,
  overscan = 4,
}: VirtualListProps<T>) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const keyRef = useRef(keyOf);
  keyRef.current = keyOf;
  const ids = useMemo(() => items.map((item) => keyRef.current(item)), [items]);
  const virtual = useWindowedRows(ids, { estimate, gap, overscan, scrollRef, originRef: rootRef });
  const { start, end } = virtual.range;

  return (
    <div ref={rootRef} className={className}>
      {virtual.padTop > 0 && <div aria-hidden="true" style={{ height: Math.max(0, virtual.padTop - gap) }} />}
      {items.slice(start, end).map((item, index) => (
        <React.Fragment key={keyRef.current(item)}>
          {renderItem(item, virtual.measureFor(ids[start + index]))}
        </React.Fragment>
      ))}
      {virtual.padBottom > 0 && <div aria-hidden="true" style={{ height: Math.max(0, virtual.padBottom - gap) }} />}
    </div>
  );
}
