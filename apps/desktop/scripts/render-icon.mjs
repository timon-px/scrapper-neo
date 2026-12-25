// Renders the app icons from build/icon.svg with Electron's Chromium:
// - build/icon.png (1024 px): electron-builder derives the Windows .ico from it;
// - build/icon-mac.png (1024 px): the logo on a white tile; electron-builder makes the .icns from it;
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
// Apple's icon grid on the 1024 px canvas: an 824 px rounded tile, centred, with a soft shadow.
const MAC_TILE = 824;
const MAC_RADIUS = 185;
const MAC_LOGO = 640;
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
  const logo = (left, size) =>
    `<img src="data:image/svg+xml;base64,${svg}" style="position:absolute;left:${left}px;top:${left}px;width:${size}px;height:${size}px">`;

  async function capture(body, size) {
    const html = `<html><body style="margin:0;background:transparent">${body}</body></html>`;
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((r) => setTimeout(r, 300));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    if (image.getSize().width !== size)
      throw new Error(`rendered ${image.getSize().width} px, expected ${size}`);
    return image.toPNG();
  }

  // The logo alone, on a transparent background (Windows, Linux).
  function render(size) {
    const margin = Math.round(size * MARGIN_RATIO);
    return capture(logo(margin, size - 2 * margin), size);
  }

  // macOS: the logo on a white rounded tile. macOS 26 puts icons without a full tile on a grey one.
  function renderMac() {
    const offset = (MAX - MAC_TILE) / 2;
    const tile = `<div style="position:absolute;left:${offset}px;top:${offset}px;width:${MAC_TILE}px;height:${MAC_TILE}px;border-radius:${MAC_RADIUS}px;background:#fff;box-shadow:0 10px 24px rgba(0,0,0,.28)"></div>`;
    return capture(tile + logo((MAX - MAC_LOGO) / 2, MAC_LOGO), MAX);
  }

  writeFileSync(join(build, 'icon.png'), await render(MAX));
  console.log(`icon.png ${MAX}×${MAX}`);
  writeFileSync(join(build, 'icon-mac.png'), await renderMac());
  console.log(`icon-mac.png ${MAX}×${MAX}`);
  mkdirSync(join(build, 'icons'), { recursive: true });
  for (const size of LINUX_SIZES) {
    writeFileSync(join(build, 'icons', `${size}x${size}.png`), await render(size));
    console.log(`icons/${size}x${size}.png`);
  }
  app.quit();
});
