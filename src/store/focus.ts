'use client';

import { create } from 'zustand';

interface FocusStore {
  focusedId: string | null;
  enter: (id: string) => void;
  exit: () => void;
  toggle: (id: string) => void;
}

/**
 * Ephemeral UI state for document focus mode. Deliberately separate from the
 * canvas store so it is never written to disk or included in migrations.
 */
export const useFocus = create<FocusStore>((set) => ({
  focusedId: null,
  enter: (id) => set({ focusedId: id }),
  exit: () => set({ focusedId: null }),
  toggle: (id) => set((state) => ({ focusedId: state.focusedId === id ? null : id })),
}));

export function isFocusTarget(type: string): boolean {
  return type === 'pdf' || type === 'book' || type === 'card';
}
