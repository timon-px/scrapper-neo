import { join } from 'node:path';

/**
 * The folder of the bundled main entry (`out/main`). Code split into `out/main/chunks` cannot use
 * its own `__dirname` for the preload, renderer and engine-host files, so the entry sets this.
 */
let mainDir = __dirname;

export function setMainDir(dir: string): void {
  mainDir = dir;
}

/** A path relative to the main entry's folder, e.g. `fromMain('../preload/app.cjs')`. */
export function fromMain(...parts: string[]): string {
  return join(mainDir, ...parts);
}
