import { existsSync, renameSync, rmSync } from 'node:fs';
import { extname } from 'node:path';

export const LOG_MAX_BYTES = 5 * 1024 * 1024;
export const LOG_FILES_KEPT = 5;

/** `main.log` → `main.1.log` … `main.<keep>.log`; the oldest is removed. Synchronous (electron-log). */
export function rotateLogFile(file: string, keep = LOG_FILES_KEPT): void {
  const ext = extname(file);
  const base = file.slice(0, file.length - ext.length);
  const nth = (n: number) => `${base}.${n}${ext}`;
  try {
    rmSync(nth(keep), { force: true });
    for (let n = keep - 1; n >= 1; n--) {
      if (existsSync(nth(n))) renameSync(nth(n), nth(n + 1));
    }
    renameSync(file, nth(1));
  } catch {
    /* rotation is best effort */
  }
}
