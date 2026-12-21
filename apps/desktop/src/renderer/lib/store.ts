import type { JobProgress, UpdateState } from '@scrapper/contracts';
import { create } from 'zustand';

interface UiState {
  /** Latest progress per job (from `job.progress` events). */
  progress: Record<string, JobProgress>;
  update: UpdateState;
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  /** Sidebar expanded while the window is narrower than 1100 px (local, not persisted). */
  narrowExpanded: boolean;
  setProgress: (p: JobProgress) => void;
  clearProgress: (jobId: string) => void;
  setUpdate: (u: UpdateState) => void;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setNarrowExpanded: (open: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  progress: {},
  update: { status: 'idle' },
  paletteOpen: false,
  shortcutsOpen: false,
  narrowExpanded: false,
  setProgress: (p) =>
    set((s) => {
      // Progress never moves backwards in the UI.
      const prev = s.progress[p.jobId];
      const ratio = prev ? Math.max(prev.ratio, p.ratio) : p.ratio;
      return { progress: { ...s.progress, [p.jobId]: { ...p, ratio } } };
    }),
  clearProgress: (jobId) =>
    set((s) => {
      const { [jobId]: _gone, ...rest } = s.progress;
      return { progress: rest };
    }),
  setUpdate: (update) => set({ update }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  setNarrowExpanded: (narrowExpanded) => set({ narrowExpanded }),
}));
