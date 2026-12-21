import { join } from 'node:path';
import type { WindowBounds } from '@scrapper/contracts';
import { BrowserWindow, nativeTheme, screen } from 'electron';
import { hardenAppWebContents } from './security';

const BG_LIGHT = '#F7F7F9';
const BG_DARK = '#0C0C10';
const MIN_WIDTH = 900;
const MIN_HEIGHT = 600;

export interface MainWindowOptions {
  /** Remembered bounds (`ui.windowBounds`). */
  bounds?: WindowBounds | undefined;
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

export function createMainWindow(opts: MainWindowOptions = {}): BrowserWindow {
  const restored = visibleBounds(
    opts.bounds,
    screen.getAllDisplays().map((d) => d.workArea),
  );
  const win = new BrowserWindow({
    width: restored?.width ?? 1200,
    height: restored?.height ?? 780,
    ...(restored ? { x: restored.x, y: restored.y } : {}),
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? BG_DARK : BG_LIGHT,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: join(__dirname, '../preload/app.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });

  hardenAppWebContents(win.webContents);
  win.once('ready-to-show', () => {
    if (restored?.maximized) win.maximize();
    win.show();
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

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void win.loadURL(`${devUrl}/app/index.html`);
  } else {
    void win.loadFile(join(__dirname, '../renderer/app/index.html'));
  }
  return win;
}
