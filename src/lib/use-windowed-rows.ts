'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { computeWindow, prefixSums, type WindowRange } from '@/lib/virtual-window';

/**
 * Windowed rendering backed by measured row heights.
 *
 * Heights are cached per row id, and a prefix-sum table is rebuilt only when
 * the id list or a measured height changes — never on a scroll frame. Finding
 * the visible window is then a binary search plus a short walk over the rows
 * actually on screen.
 */
type WindowedRange = WindowRange;

const EMPTY_RANGE: WindowedRange = { start: 0, end: 0, padTop: 0, padBottom: 0 };

export interface WindowedRowsOptions {
  estimate?: number;
  overscan?: number;
  /** Footprint added to every measured row (grid/flex row gap). */
  gap?: number;
  /** Scroll container. Defaults to a ref the caller attaches. */
  scrollRef?: RefObject<HTMLElement | null>;
  /** First row's ancestor inside the scroll container, for offset correction. */
  originRef?: RefObject<HTMLElement | null>;
}

export function useWindowedRows(
  ids: string[],
  { estimate = 62, overscan = 6, gap = 0, scrollRef: externalRef, originRef }: WindowedRowsOptions = {},
) {
  const ownScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = externalRef ?? ownScrollRef;
  const idsRef = useRef(ids);
  idsRef.current = ids;

  const heightsRef = useRef(new Map<string, number>());
  const heightsVersion = useRef(0);
  const rowElsRef = useRef(new Map<string, HTMLElement>());
  const measureRefs = useRef(new Map<string, (el: HTMLElement | null) => void>());
  const observerRef = useRef<ResizeObserver | null>(null);
  const frameRef = useRef<number | null>(null);
  const pendingFocusRef = useRef<string | null>(null);

  const prefixRef = useRef<{ ids: string[]; version: number; values: Float64Array } | null>(null);
  const rangeRef = useRef<WindowedRange>(EMPTY_RANGE);
  const [range, setRange] = useState<WindowedRange>(EMPTY_RANGE);

  const heightOf = useCallback((id: string) => (heightsRef.current.get(id) ?? estimate) + gap, [estimate, gap]);

  const prefix = useCallback(() => {
    const list = idsRef.current;
    const cached = prefixRef.current;
    if (cached && cached.ids === list && cached.version === heightsVersion.current) return cached.values;
    const values = prefixSums(list.map(heightOf));
    prefixRef.current = { ids: list, version: heightsVersion.current, values };
    return values;
  }, [heightOf]);

  const recompute = useCallback(() => {
    const scrollEl = scrollRef.current;
    const list = idsRef.current;
    if (!scrollEl || list.length === 0) {
      if (rangeRef.current !== EMPTY_RANGE) {
        rangeRef.current = EMPTY_RANGE;
        setRange(EMPTY_RANGE);
      }
      return;
    }

    // Rows below other page content need their own top, not the page's 0.
    const origin = originRef?.current;
    const box = scrollEl.getBoundingClientRect();
    // The list's own scroll position is its viewport-relative offset; adding
    // scrollTop here would double-count it and freeze the window.
    const top = origin ? box.top - origin.getBoundingClientRect().top : scrollEl.scrollTop;
    const values = prefix();
    const viewport = scrollEl.clientHeight;

    const next = computeWindow(values, top, viewport, overscan);
    const prev = rangeRef.current;
    if (
      prev.start !== next.start ||
      prev.end !== next.end ||
      prev.padTop !== next.padTop ||
      prev.padBottom !== next.padBottom
    ) {
      rangeRef.current = next;
      setRange(next);
    }
  }, [originRef, overscan, prefix, scrollRef]);

  const scheduleRecompute = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      recompute();
    });
  }, [recompute]);

  /** Callback ref that registers a mounted row for measurement. */
  const measure = useCallback(
    (id: string, el: HTMLElement | null) => {
      if (!el) {
        const prev = rowElsRef.current.get(id);
        if (prev) observerRef.current?.unobserve(prev);
        rowElsRef.current.delete(id);
        return;
      }
      rowElsRef.current.set(id, el);
      if (!observerRef.current) {
        observerRef.current = new ResizeObserver(() => {
          let changed = false;
          for (const [rowId, element] of rowElsRef.current) {
            const height = element.offsetHeight;
            if (heightsRef.current.get(rowId) !== height) {
              heightsRef.current.set(rowId, height);
              changed = true;
            }
          }
          if (changed) {
            heightsVersion.current += 1;
            scheduleRecompute();
          }
        });
      }
      observerRef.current.observe(el);
      const height = el.offsetHeight;
      if (heightsRef.current.get(id) !== height) {
        heightsRef.current.set(id, height);
        heightsVersion.current += 1;
        scheduleRecompute();
      }
    },
    [scheduleRecompute],
  );

  /** Stable callback per row so React does not detach/re-observe every render. */
  const measureFor = useCallback(
    (id: string) => {
      let callback = measureRefs.current.get(id);
      if (!callback) {
        callback = (el: HTMLElement | null) => measure(id, el);
        measureRefs.current.set(id, callback);
      }
      return callback;
    },
    [measure],
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) {
      recompute();
      return;
    }
    const onScroll = () => scheduleRecompute();
    el.addEventListener('scroll', onScroll, { passive: true });
    // Scroll events do not bubble; capture at the window so a remounted view
    // container still drives the window even if the saved ref went stale.
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    window.addEventListener('resize', onScroll);
    const resize = new ResizeObserver(() => scheduleRecompute());
    resize.observe(el);
    recompute();
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      resize.disconnect();
    };
  }, [recompute, scheduleRecompute, scrollRef]);

  // Recompute before paint whenever the row set changes (filter, sort, folder).
  // Compare contents instead of building `ids.join('|')` on every render.
  const previousIdsRef = useRef<string[] | null>(null);
  const idsVersion = useRef(0);
  const previous = previousIdsRef.current;
  let changed = !previous || previous.length !== ids.length;
  if (!changed) {
    for (let index = 0; index < ids.length; index++) {
      if (previous![index] !== ids[index]) { changed = true; break; }
    }
  }
  if (changed) {
    idsVersion.current += 1;
    previousIdsRef.current = ids;
  }
  useLayoutEffect(() => {
    recompute();
  }, [idsVersion.current, recompute]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    const el = rowElsRef.current.get(pending);
    if (el) {
      pendingFocusRef.current = null;
      el.focus({ preventScroll: false });
    }
  }, [range]);

  const scrollToId = useCallback(
    (id: string) => {
      const list = idsRef.current;
      const index = list.indexOf(id);
      if (index === -1) return;
      const el = rowElsRef.current.get(id);
      if (el && index >= rangeRef.current.start && index < rangeRef.current.end) {
        el.focus({ preventScroll: false });
        return;
      }
      const scrollEl = scrollRef.current;
      if (!scrollEl) return;
      const values = prefix();
      const origin = originRef?.current;
      const box = scrollEl.getBoundingClientRect();
      const listTop = origin ? scrollEl.scrollTop + origin.getBoundingClientRect().top - box.top : scrollEl.scrollTop;
      scrollEl.scrollTop = Math.max(0, listTop + values[index] - gap - scrollEl.clientHeight / 3);
      pendingFocusRef.current = id;
      recompute();
    },
    [gap, originRef, prefix, recompute, scrollRef],
  );

  useEffect(
    () => () => {
      observerRef.current?.disconnect();
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  return { scrollRef, measure, measureFor, range, padTop: range.padTop, padBottom: range.padBottom, scrollToId };
}

/** Finds the nearest `.view-scroll` ancestor from a sentinel inside a study tab. */
export function useStudyScrollRef() {
  const anchorRef = useRef<HTMLDivElement | null>(null);
  // Resolve on access: the `.view-scroll` element is remounted on view changes.
  const scrollRef = useMemo(() => ({
    get current(): HTMLElement | null {
      return (anchorRef.current?.closest('.view-scroll') as HTMLElement | null) ?? null;
    },
  }), []);
  return { anchorRef, scrollRef };
}
