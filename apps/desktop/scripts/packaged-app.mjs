// Locates the unpacked packaged app of an edition for this platform and architecture
// (electron-builder `--dir` output). Returns { app, exe }: `app` is what @electron/fuses reads
// (the .app bundle on macOS), `exe` is what to launch.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function packagedApp(edition, arch = process.arch) {
  const full = edition === 'full';
  const root = resolve(import.meta.dirname, '..', 'release', edition);
  const product = full ? 'Scrapper' : 'Uniqueizer';
  const slug = full ? 'scrapper' : 'uniqueizer';
  const archDir = (base) => (arch === 'x64' ? base : `${base}-${arch}`);
  let app;
  let exe;
  if (process.platform === 'win32') {
    app = exe = join(root, archDir('win') + '-unpacked', `${slug}.exe`);
  } else if (process.platform === 'darwin') {
    app = join(root, arch === 'x64' ? 'mac' : `mac-${arch}`, `${product}.app`);
    exe = join(app, 'Contents', 'MacOS', product);
  } else {
    app = exe = join(root, archDir('linux') + '-unpacked', slug);
  }
  if (!existsSync(app))
    throw new Error(`No packaged ${edition} app at ${app}: run dist:dir first.`);
  return { app, exe };
}

/** A path argument, or an edition name resolved with packagedApp(). */
export function resolveTarget(arg, kind) {
  return arg === 'full' || arg === 'uniqueizer' ? packagedApp(arg)[kind] : arg;
}
