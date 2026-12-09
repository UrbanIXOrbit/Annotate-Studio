'use client';

import { useWindowedRows } from '@/lib/use-windowed-rows';

/** Flex gap between rows in `.book-file-body` — part of every row's footprint */
const ROW_GAP = 6;

/**
 * Windowed rendering for the Books file list. The measurement and window math
 * live in the shared `useWindowedRows` hook, which uses a prefix-sum table so
 * scrolling stays O(visible rows) instead of O(all rows).
 */
export function useBooksVirtualRows(ids: string[], estimate = 62, overscan = 6) {
  return useWindowedRows(ids, { estimate, overscan, gap: ROW_GAP });
}
