'use client';

import { create } from 'zustand';

interface OutlinePanelStore {
  open: boolean;
  /** Root node of the single outline being edited; null shows the whole workspace. */
  rootId: string | null;
  openOutline: (rootId: string | null) => void;
  close: () => void;
}

/** Ephemeral visibility of the mind-map outline editor. */
export const useOutlinePanel = create<OutlinePanelStore>((set) => ({
  open: false,
  rootId: null,
  openOutline: (rootId) => set({ open: true, rootId }),
  close: () => set({ open: false, rootId: null }),
}));
