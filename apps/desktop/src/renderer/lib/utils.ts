import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

const merge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['display', 'title', 'body', 'small', 'caption', 'code'] }],
      shadow: [{ shadow: ['e1', 'e2', 'e3'] }],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}

export const isMac = () =>
  (typeof window !== 'undefined' && window.api?.platform === 'darwin') || false;

/** Platform-aware modifier label: ⌘ on macOS, Ctrl elsewhere. */
export const modLabel = () => (isMac() ? '⌘' : 'Ctrl');
