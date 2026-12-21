import { createContext, useCallback, useContext, useEffect, useRef } from 'react';

/**
 * Reports open floating layers (tooltips, popovers, menus, dialogs). The capture toolbar uses it
 * to stretch its 48 px view over the page while something floats (see docs/DECISIONS.md); in the
 * main window there is no provider and this does nothing.
 */
export interface LayerHost {
  /** Called when a layer opens; the returned function is called when it closes. */
  acquire(): () => void;
}

export const LayerContext = createContext<LayerHost | null>(null);

/** Returns an `onOpenChange`-style reporter for one layer; released on unmount. */
export function useLayer(): (open: boolean) => void {
  const host = useContext(LayerContext);
  const release = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      release.current?.();
      release.current = null;
    },
    [],
  );
  return useCallback(
    (open: boolean) => {
      if (!host) return;
      if (open && !release.current) release.current = host.acquire();
      else if (!open && release.current) {
        release.current();
        release.current = null;
      }
    },
    [host],
  );
}

/** For controlled layers: reports `open` whenever it changes. */
export function useLayerState(open: boolean): void {
  const report = useLayer();
  useEffect(() => report(open), [open, report]);
}
