import { useEffect, useState } from 'react';

export type ThemeSetting = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const query = '(prefers-color-scheme: dark)';

function systemTheme(): ResolvedTheme {
  return typeof window !== 'undefined' && window.matchMedia?.(query).matches ? 'dark' : 'light';
}

/** Resolves `system` through the OS preference and follows its changes without reload. */
export function useResolvedTheme(setting: ThemeSetting | undefined): ResolvedTheme {
  const [system, setSystem] = useState<ResolvedTheme>(systemTheme);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const onChange = () => setSystem(mq.matches ? 'dark' : 'light');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return !setting || setting === 'system' ? system : setting;
}

/** Applies the theme to <html data-theme>. */
export function useApplyTheme(theme: ResolvedTheme): void {
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
}
