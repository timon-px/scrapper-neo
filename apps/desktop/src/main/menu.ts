import { Menu, type MenuItemConstructorOptions, type WebContents } from 'electron';

/**
 * macOS keeps its menu in the system menu bar, outside the window: the app menu (About, Hide,
 * Quit), Edit (its roles make Cmd+C/V/X/Z/A work in text fields) and Window.
 */
export const MAC_MENU: MenuItemConstructorOptions[] = [
  { role: 'appMenu' },
  { role: 'editMenu' },
  { role: 'windowMenu' },
];

/** Windows and Linux: no menu bar in the windows (Electron's File/Edit/View/Window/Help). */
export function installAppMenu(platform: NodeJS.Platform = process.platform): void {
  Menu.setApplicationMenu(platform === 'darwin' ? Menu.buildFromTemplate(MAC_MENU) : null);
}

export type KeyAction = 'zoomIn' | 'zoomOut' | 'zoomReset' | 'devTools' | null;

interface Keys {
  type: string;
  key: string;
  control: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
}

/**
 * The View-menu shortcuts that stay without a menu: zoom (Ctrl/Cmd + = − 0) everywhere, and the
 * developer tools (F12, Ctrl/Cmd+Shift+I) in development builds only.
 */
export function keyAction(input: Keys, platform: NodeJS.Platform, dev: boolean): KeyAction {
  if (input.type !== 'keyDown') return null;
  const mod = platform === 'darwin' ? input.meta : input.control;
  if (dev && (input.key === 'F12' || (mod && input.shift && input.key.toLowerCase() === 'i'))) {
    return 'devTools';
  }
  if (!mod || input.alt) return null;
  if (input.key === '=' || input.key === '+') return 'zoomIn';
  if (input.key === '-' || input.key === '_') return 'zoomOut';
  if (input.key === '0' && !input.shift) return 'zoomReset';
  return null;
}

const ZOOM_STEP = 0.5;
const ZOOM_MIN = -3;
const ZOOM_MAX = 3;

export function handleAppKeys(wc: WebContents, platform: NodeJS.Platform, dev: boolean): void {
  wc.on('before-input-event', (event, input) => {
    const action = keyAction(input, platform, dev);
    if (!action) return;
    event.preventDefault();
    if (action === 'devTools') return wc.toggleDevTools();
    const level =
      action === 'zoomReset'
        ? 0
        : wc.getZoomLevel() + (action === 'zoomIn' ? ZOOM_STEP : -ZOOM_STEP);
    wc.setZoomLevel(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, level)));
  });
}
