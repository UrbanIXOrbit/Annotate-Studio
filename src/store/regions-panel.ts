import { create } from 'zustand';

interface RegionsPanelStore {
  open: boolean;
  toggle: () => void;
  openPanel: () => void;
  close: () => void;
}

/** Ephemeral visibility of the mapped regions panel. */
export const useRegionsPanel = create<RegionsPanelStore>((set) => ({
  open: false,
  toggle: () => set((state) => ({ open: !state.open })),
  openPanel: () => set({ open: true }),
  close: () => set({ open: false }),
}));
