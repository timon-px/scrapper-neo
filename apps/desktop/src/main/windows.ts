import type { WindowBounds } from '@scrapper/contracts';
import {
  app,
  BrowserWindow,
  nativeTheme,
  screen,
  type BrowserWindowConstructorOptions,
} from 'electron';
import { handleAppKeys } from './menu';
import { hardenAppWebContents, rendererDevUrl } from './security';
import { fromMain } from './paths';

/** The window frame (title strip and sidebar) uses the surface-2 token; text tokens for the symbols. */
const FRAME = {
  light: { color: '#F1F1F4', symbolColor: '#16161D' },
  dark: { color: '#1B1B23', symbolColor: '#EDEDF2' },
};
/** Height of the title strip; matches `--titlebar-height` in the renderer. */
export const TITLEBAR_HEIGHT = 40;
const MIN_WIDTH = 900;
const MIN_HEIGHT = 600;

export interface MainWindowOptions {
  /** Remembered bounds (`ui.windowBounds`); may still be loading when the window is created. */
  bounds?: WindowBounds | undefined | Promise<WindowBounds | undefined>;
  /** Called (debounced) when the window moves or resizes, and on close. */
  onBoundsChange?: (bounds: WindowBounds) => void;
}

/** Restores bounds only when they are still visible on a connected display. */
export function visibleBounds(
  bounds: WindowBounds | undefined,
  displays: ReadonlyArray<{ x: number; y: number; width: number; height: number }>,
): WindowBounds | undefined {
  if (!bounds) return undefined;
  const fits = displays.some(
    (d) =>
      bounds.x + 64 > d.x &&
      bounds.y >= d.y - 8 &&
      bounds.x < d.x + d.width - 64 &&
      bounds.y < d.y + d.height - 32,
  );
  if (!fits) return undefined;
  return {
    ...bounds,
    width: Math.max(MIN_WIDTH, bounds.width),
    height: Math.max(MIN_HEIGHT, bounds.height),
  };
}

const frame = () => FRAME[nativeTheme.shouldUseDarkColors ? 'dark' : 'light'];
const backgroundColor = () => frame().color;

/**
 * The app draws its own title strip: macOS keeps inset traffic lights; Windows and Linux get
 * native window controls drawn over the strip in the frame colours.
 */
export function titleBarOptions(
  platform: NodeJS.Platform,
  dark: boolean,
): Pick<
  BrowserWindowConstructorOptions,
  'titleBarStyle' | 'titleBarOverlay' | 'trafficLightPosition'
> {
  if (platform === 'darwin') {
    return { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 13 } };
  }
  return {
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...FRAME[dark ? 'dark' : 'light'], height: TITLEBAR_HEIGHT },
  };
}

export function createMainWindow(opts: MainWindowOptions = {}): BrowserWindow {
  const win = new BrowserWindow({
    width: 1200,
    height: 780,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    backgroundColor: backgroundColor(),
    ...titleBarOptions(process.platform, nativeTheme.shouldUseDarkColors),
    webPreferences: {
      preload: fromMain('../preload/app.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  hardenAppWebContents(win.webContents);
  // The frame follows the theme setting.
  const onTheme = () => {
    if (win.isDestroyed()) return;
    win.setBackgroundColor(backgroundColor());
    if (process.platform !== 'darwin') {
      win.setTitleBarOverlay({ ...frame(), height: TITLEBAR_HEIGHT });
    }
  };
  nativeTheme.on('updated', onTheme);
  win.on('closed', () => nativeTheme.off('updated', onTheme));
  // Zoom (and dev tools in development) without a menu bar.
  handleAppKeys(win.webContents, process.platform, !app.isPackaged);
  win.once('ready-to-show', () => {
    void Promise.resolve(opts.bounds)
      .catch(() => undefined)
      .then((bounds) => {
        if (win.isDestroyed()) return;
        const restored = visibleBounds(
          bounds,
          screen.getAllDisplays().map((d) => d.workArea),
        );
        if (restored) {
          const { x, y, width, height } = restored;
          win.setBounds({ x, y, width, height });
        } else {
          win.center();
        }
        // The theme setting is known by now (the core sets nativeTheme.themeSource).
        win.setBackgroundColor(backgroundColor());
        if (restored?.maximized) win.maximize();
        win.show();
      });
  });

  if (opts.onBoundsChange) {
    const report = opts.onBoundsChange;
    const save = () => {
      if (win.isDestroyed() || win.isMinimized()) return;
      const b = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
      report({ ...b, maximized: win.isMaximized() });
    };
    let timer: NodeJS.Timeout | undefined;
    const debounced = () => {
      clearTimeout(timer);
      timer = setTimeout(save, 500);
    };
    for (const ev of ['resize', 'move', 'maximize', 'unmaximize'] as const)
      win.on(ev as 'resize', debounced);
    win.on('close', () => {
      clearTimeout(timer);
      save();
    });
  }

  const devUrl = rendererDevUrl();
  if (devUrl) {
    void win.loadURL(`${devUrl}/app/index.html`);
  } else {
    void win.loadFile(fromMain('../renderer/app/index.html'));
  }
  return win;
}
