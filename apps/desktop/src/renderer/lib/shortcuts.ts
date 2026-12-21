import { useEffect, useLayoutEffect, useRef } from 'react';
import { isMac } from './utils';

export interface Shortcut {
  /** `Mod+K`, `Mod+Shift+U`, `Mod+\\`, `?` … (`Mod` = ⌘ on macOS, Ctrl elsewhere). */
  keys: string;
  label: string;
  run: () => void;
  /** Also fire while typing in a text field (defaults to true for Mod shortcuts). */
  inInputs?: boolean;
}

/** The global shortcut list (PART 9 §5) for the shortcut sheet and the palette. */
export const SHORTCUTS = {
  palette: 'Mod+K',
  newCapture: 'Mod+N',
  newUniqueize: 'Mod+Shift+U',
  openLastFolder: 'Mod+O',
  settings: 'Mod+,',
  capture: 'Mod+1',
  uniqueize: 'Mod+2',
  history: 'Mod+3',
  toggleSidebar: 'Mod+\\',
  shortcuts: '?',
} as const;

function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag !== 'INPUT') return false;
  const type = (target as HTMLInputElement).type;
  return !['checkbox', 'radio', 'button', 'submit', 'range'].includes(type);
}

/** True when the keyboard event matches a shortcut string. */
export function matches(e: KeyboardEvent, keys: string, mac = isMac()): boolean {
  const parts = keys.split('+');
  const key = parts.pop()!;
  const want = new Set(parts);
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (want.has('Mod') !== mod) return false;
  if (!mac && e.metaKey) return false;
  if (mac && e.ctrlKey) return false;
  if (want.has('Alt') !== e.altKey) return false;
  // `?` is typed with Shift on most layouts; only enforce Shift for letter/digit keys.
  const shiftMatters = /^[a-z0-9]$/i.test(key) || key === '\\' || key === ',';
  if (shiftMatters && want.has('Shift') !== e.shiftKey) return false;
  if (key.length === 1 && /[a-z]/i.test(key)) return e.key.toLowerCase() === key.toLowerCase();
  if (key === '\\') return e.key === '\\' || e.code === 'Backslash';
  if (/^\d$/.test(key)) return e.key === key || e.code === `Digit${key}`;
  return e.key === key;
}

/** Registers window-level shortcuts; disabled while `enabled` is false (e.g. the first-run notice). */
export function useShortcuts(shortcuts: readonly Shortcut[], enabled = true): void {
  const ref = useRef(shortcuts);
  useLayoutEffect(() => {
    ref.current = shortcuts;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      for (const s of ref.current) {
        if (!matches(e, s.keys)) continue;
        const inInputs = s.inInputs ?? s.keys.startsWith('Mod');
        if (!inInputs && isTextTarget(e.target)) continue;
        e.preventDefault();
        s.run();
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
