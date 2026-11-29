import { create } from 'zustand';

/** A request to seek a media window to a captured moment. */
interface MediaSeekState {
  path: string | null;
  seconds: number;
  revision: number;
  request: (path: string, seconds: number) => void;
}

export const useMediaSeek = create<MediaSeekState>((set) => ({
  path: null,
  seconds: 0,
  revision: 0,
  request: (path, seconds) => set((state) => ({
    path,
    seconds: Math.max(0, seconds),
    revision: state.revision + 1,
  })),
}));
