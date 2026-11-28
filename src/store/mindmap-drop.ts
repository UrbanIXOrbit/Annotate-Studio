'use client';

import { create } from 'zustand';

interface MindmapDropStore {
  targetId: string | null;
  setTarget: (id: string | null) => void;
}

/** Ephemeral highlight for the node a mind-map card is currently dragged over. */
export const useMindmapDrop = create<MindmapDropStore>((set) => ({
  targetId: null,
  setTarget: (targetId) => set({ targetId }),
}));
