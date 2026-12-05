import { create } from 'zustand';

interface ReadingLinkDialogStore {
  open: boolean;
  sourceId: string | null;
  openDialog: (sourceId: string) => void;
  close: () => void;
}

/** Transient state for the choose-a-partner dialog used by linked reading. */
export const useReadingLinkDialog = create<ReadingLinkDialogStore>((set) => ({
  open: false,
  sourceId: null,
  openDialog: (sourceId) => set({ open: true, sourceId }),
  close: () => set({ open: false, sourceId: null }),
}));
