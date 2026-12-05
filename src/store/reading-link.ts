import { create } from 'zustand';

interface ReadingLinkStore {
  /** Symmetric pairs of PDF/book resource ids whose scroll positions follow each other. */
  links: Record<string, string>;
  /** True when the driving window reached its end and stopped sending scroll updates. */
  paused: Record<string, boolean>;
  link: (a: string, b: string) => void;
  unlink: (id: string) => void;
  partner: (id: string) => string | null;
  setPaused: (id: string, paused: boolean) => void;
  isPaused: (id: string) => boolean;
}

/** Transient scroll-link state for side-by-side reading; not saved to disk. */
export const useReadingLink = create<ReadingLinkStore>((set, get) => ({
  links: {},
  paused: {},
  link: (a, b) => set((state) => {
    const paused = { ...state.paused };
    delete paused[a];
    delete paused[b];
    return { links: { ...state.links, [a]: b, [b]: a }, paused };
  }),
  unlink: (id) => set((state) => {
    const partner = state.links[id];
    const links = { ...state.links };
    const paused = { ...state.paused };
    delete links[id];
    delete paused[id];
    if (partner) {
      delete links[partner];
      delete paused[partner];
    }
    return { links, paused };
  }),
  partner: (id) => get().links[id] ?? null,
  setPaused: (id, paused) => set((state) => (state.paused[id] === paused ? state : {
    paused: { ...state.paused, [id]: paused },
  })),
  isPaused: (id) => {
    const partner = get().links[id];
    return !!(get().paused[id] || (partner && get().paused[partner]));
  },
}));
