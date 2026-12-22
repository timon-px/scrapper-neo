import { call } from './api';

export const DIR_MISSING = "This folder doesn't exist";
export const DIR_READONLY = "Scrapper can't write to this folder";

/**
 * Checks an output folder; returns the inline error or null. A missing folder is accepted when
 * it can be created (its nearest existing parent is writable): the main process creates it when
 * the job starts.
 */
export async function folderError(path: string): Promise<string | null> {
  if (!path.trim()) return DIR_MISSING;
  const r = await call('validate.directory', { path });
  if (!r.exists) return r.creatable ? null : DIR_MISSING;
  return r.writable ? null : DIR_READONLY;
}
