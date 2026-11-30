import { create } from 'zustand';

interface SectionsPanelStore {
  open: boolean;
  toggle: () => void;
  close: () => void;
}

/** Ephemeral visibility of the canvas sections table of contents. */
export const useSectionsPanel = create<SectionsPanelStore>((set) => ({
  open: false,
  toggle: () => set((state) => ({ open: !state.open })),
  close: () => set({ open: false }),
}));
