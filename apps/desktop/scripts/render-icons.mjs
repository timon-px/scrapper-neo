// Renders build/icon.png and build/uniqueizer/icon.png (1024 px) with Electron's Chromium.
// electron-builder derives the .ico and .icns from these. Run: pnpm --filter @scrapper/desktop icons
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, BrowserWindow } from 'electron';
import { EDITION_ICONS, iconSvg } from './icon-template.mjs';

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1024,
    height: 1024,
    show: false,
    transparent: true,
    frame: false,
    useContentSize: true,
    webPreferences: { offscreen: true },
  });
  for (const icon of Object.values(EDITION_ICONS)) {
    const svg = iconSvg(icon);
    writeFileSync(join(import.meta.dirname, '../build', `${icon.out}.svg`), svg);
    const html = `<html><body style="margin:0;background:transparent">${svg}</body></html>`;
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((r) => setTimeout(r, 300));
    const image = await win.webContents.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
    writeFileSync(join(import.meta.dirname, '../build', `${icon.out}.png`), image.toPNG());
    console.log(`${icon.out}.png ${image.getSize().width}×${image.getSize().height}`);
  }
  app.quit();
});
