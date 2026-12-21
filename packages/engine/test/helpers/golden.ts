import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect } from 'vitest';

export const GOLDEN_DIR = join(import.meta.dirname, '../golden');
export const UPDATE_GOLDEN = process.env.UPDATE_GOLDEN === '1';

/** Compares text against `golden/<path>`; with UPDATE_GOLDEN=1 it (re)writes the golden file. */
export function expectGolden(path: string, actual: string | Buffer): void {
  const file = join(GOLDEN_DIR, path);
  if (UPDATE_GOLDEN || !existsSync(file)) {
    if (!UPDATE_GOLDEN) throw new Error(`Missing golden file ${path}; run pnpm test:update-golden`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, actual);
    return;
  }
  const expected = readFileSync(file);
  const got = typeof actual === 'string' ? Buffer.from(actual, 'utf8') : actual;
  if (!expected.equals(got)) {
    expect(got.toString('utf8'), `golden mismatch: ${path}`).toBe(expected.toString('utf8'));
  }
}
