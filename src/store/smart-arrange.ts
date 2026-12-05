import { create } from 'zustand';
import type { Layout } from '@/lib/arrange';

interface SmartArrangeStore {
  open: boolean;
  seedId: string | null;
  layout: Layout;
  withGroup: boolean;
  openDialog: (seedId: string) => void;
  close: () => void;
  setLayout: (layout: Layout) => void;
  setWithGroup: (withGroup: boolean) => void;
}

/** Transient state for the Smart arrange dialog opened from a window's context menu. */
export const useSmartArrange = create<SmartArrangeStore>((set) => ({
  open: false,
  seedId: null,
  layout: 'column',
  withGroup: false,
  openDialog: (seedId) => set({ open: true, seedId, layout: 'column', withGroup: false }),
  close: () => set({ open: false, seedId: null }),
  setLayout: (layout) => set({ layout }),
  setWithGroup: (withGroup) => set({ withGroup }),
}));
