// Renders build/icon.png (1024 px) from build/icon.svg with Electron's Chromium.
// electron-builder derives the .ico and .icns from the PNG. Run: pnpm --filter @scrapper/desktop icons
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';

const SIZE = 1024;
// The artwork already has a small inset; the margin keeps the overall padding near 6 %.
const MARGIN = 32;
const build = join(import.meta.dirname, '../build');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: SIZE,
    height: SIZE,
    show: false,
    transparent: true,
    frame: false,
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  const svg = readFileSync(join(build, 'icon.svg')).toString('base64');
  const inner = SIZE - 2 * MARGIN;
  const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${svg}" style="position:absolute;left:${MARGIN}px;top:${MARGIN}px;width:${inner}px;height:${inner}px"></body></html>`;
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  await new Promise((r) => setTimeout(r, 300));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width: SIZE, height: SIZE });
  writeFileSync(join(build, 'icon.png'), image.toPNG());
  console.log(`icon.png ${image.getSize().width}×${image.getSize().height}`);
  app.quit();
});
