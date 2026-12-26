import { call } from './api';
import { i18n } from './i18n';

/**
 * Checks an output folder; returns the inline error or null. A missing folder is accepted when
 * it can be created (its nearest existing parent is writable): the main process creates it when
 * the job starts.
 */
export async function folderError(path: string): Promise<string | null> {
  if (!path.trim()) return i18n.t('errors.folderDoesntExist');
  const r = await call('validate.directory', { path });
  if (!r.exists) return r.creatable ? null : i18n.t('errors.folderDoesntExist');
  return r.writable ? null : i18n.t('errors.cantWriteFolder');
}
