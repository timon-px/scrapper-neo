// Renders the app icons from build/icon.svg with Electron's Chromium:
// - build/icon.png (1024 px): electron-builder derives the .ico and .icns from it;
// - build/icons/<N>x<N>.png: the Linux icon set (hicolor sizes), so desktops find the icon at the
//   sizes their icon themes list and refresh it when the package updates.
// Run: pnpm --filter @scrapper/desktop icons
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';

const MAX = 1024;
// The artwork already has a small inset; the margin keeps the overall padding near 6 %.
const MARGIN_RATIO = 32 / 1024;
const LINUX_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
const build = join(import.meta.dirname, '../build');

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: MAX,
    height: MAX,
    show: false,
    transparent: true,
    frame: false,
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  const svg = readFileSync(join(build, 'icon.svg')).toString('base64');

  async function render(size) {
    const margin = Math.round(size * MARGIN_RATIO);
    const inner = size - 2 * margin;
    const html = `<html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${svg}" style="position:absolute;left:${margin}px;top:${margin}px;width:${inner}px;height:${inner}px"></body></html>`;
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((r) => setTimeout(r, 300));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    if (image.getSize().width !== size)
      throw new Error(`rendered ${image.getSize().width} px, expected ${size}`);
    return image.toPNG();
  }

  writeFileSync(join(build, 'icon.png'), await render(MAX));
  console.log(`icon.png ${MAX}×${MAX}`);
  mkdirSync(join(build, 'icons'), { recursive: true });
  for (const size of LINUX_SIZES) {
    writeFileSync(join(build, 'icons', `${size}x${size}.png`), await render(size));
    console.log(`icons/${size}x${size}.png`);
  }
  app.quit();
});
