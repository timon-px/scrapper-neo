// Locates the unpacked packaged app for this platform and architecture (electron-builder `--dir`
// output, or the unpacked folder next to the installers). Returns { app, exe }: `app` is what
// @electron/fuses reads (the .app bundle on macOS), `exe` is what to launch.
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function packagedApp(arch = process.arch) {
  const root = resolve(import.meta.dirname, '..', process.env.BUILD_OUTPUT || 'release');
  const archDir = (base) => (arch === 'x64' ? base : `${base}-${arch}`);
  let app;
  let exe;
  if (process.platform === 'win32') {
    app = exe = join(root, archDir('win') + '-unpacked', 'scrapper.exe');
  } else if (process.platform === 'darwin') {
    const dir = join(root, arch === 'x64' ? 'mac' : `mac-${arch}`);
    app = join(dir, 'Scrapper.app');
    exe = join(app, 'Contents', 'MacOS', 'Scrapper');
    // macOS file systems ignore case, so check the exact name: Finder shows the bundle's file name.
    if (existsSync(dir) && !readdirSync(dir).includes('Scrapper.app')) {
      throw new Error(`The app bundle in ${dir} is not named Scrapper.app: ${readdirSync(dir)}`);
    }
  } else {
    app = exe = join(root, archDir('linux') + '-unpacked', 'scrapper');
  }
  if (!existsSync(app)) throw new Error(`No packaged app at ${app}: run dist:dir first.`);
  return { app, exe };
}

/** A path argument, or the packaged app of this platform when there is none. */
export function resolveTarget(arg, kind) {
  return arg ? arg : packagedApp()[kind];
}
