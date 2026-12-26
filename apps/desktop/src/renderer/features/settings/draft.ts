import type { Settings } from '@scrapper/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { notify } from '../../components/ui/toast';
import { ApiError, call } from '../../lib/api';
import { i18n } from '../../lib/i18n';
import { keys, useSettings } from '../../lib/queries';

/** PART 9 §6.6: edits auto-save this long after the last change. */
export const AUTOSAVE_MS = 400;

export type EditableSection = 'general' | 'network' | 'scrape' | 'uniqueize';

/** Shows the "Saved" check next to the section title. */
export const SavedContext = createContext<() => void>(() => undefined);

type Plain = Record<string, unknown>;

/** Returns a copy of `obj` with `path` (dot-separated) set to `value`. */
export function setIn<T>(obj: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split('.');
  const base = (obj ?? {}) as Plain;
  return {
    ...base,
    [head!]: rest.length ? setIn(base[head!], rest.join('.'), value) : value,
  } as T;
}

export function getIn(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Plain | undefined)?.[k], obj);
}

/** Keys saved outside the draft: secret flags, and the saved proxies and their default. */
const NOT_IN_PATCH = new Set(['hasPassword', 'proxies', 'defaultProxyId']);

/** The section as a patch, without the keys the draft does not own. */
export function toPatch(section: unknown): Plain {
  return JSON.parse(
    JSON.stringify(section, (k, v: unknown) => (NOT_IN_PATCH.has(k) ? undefined : v)),
  ) as Plain;
}

/**
 * A settings section being edited: field changes update a local draft and save it 400 ms later,
 * unless a field has an error (invalid values are shown inline and never saved).
 */
export function useSectionDraft<S extends EditableSection>(section: S) {
  const settings = useSettings();
  const qc = useQueryClient();
  const markSaved = useContext(SavedContext);
  const [draft, setDraft] = useState<Settings[S] | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const draftRef = useRef<Settings[S] | null>(null);
  const errorsRef = useRef<Record<string, string>>({});
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  if (draft === null && settings.data) setDraft(settings.data[section]);
  useEffect(() => {
    draftRef.current ??= draft;
  }, [draft]);

  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(timer.current);
    if (!dirty.current || !draftRef.current) return Object.keys(errorsRef.current).length === 0;
    if (Object.keys(errorsRef.current).length) return false;
    dirty.current = false;
    try {
      const next = await call('settings.update', { section, patch: toPatch(draftRef.current) });
      qc.setQueryData(keys.settings, next);
      markSaved();
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.issues.length) {
        const add: Record<string, string> = {};
        for (const i of e.issues) add[i.path.join('.')] = i.message;
        errorsRef.current = { ...errorsRef.current, ...add };
        setErrors(errorsRef.current);
      }
      notify.error(e instanceof ApiError ? e.message : i18n.t('common.settingNotSaved'));
      return false;
    }
  }, [qc, section, markSaved]);

  /** Sets a field. `error` (when given) replaces that field's inline error. */
  const set = useCallback(
    (path: string, value: unknown, opts: { error?: string | null; immediate?: boolean } = {}) => {
      if (opts.error !== undefined || errorsRef.current[path]) {
        const next = { ...errorsRef.current };
        if (opts.error) next[path] = opts.error;
        else delete next[path];
        errorsRef.current = next;
        setErrors(next);
      }
      // The draft always follows the input; flush() refuses to save while errors exist.
      draftRef.current = setIn(draftRef.current, path, value);
      setDraft(draftRef.current);
      dirty.current = true;
      clearTimeout(timer.current);
      if (opts.immediate) void flush();
      else timer.current = setTimeout(() => void flush(), AUTOSAVE_MS);
    },
    [flush],
  );

  /** Marks a field invalid without changing the draft (e.g. a folder that doesn't exist). */
  const setError = useCallback((path: string, error: string | null) => {
    const next = { ...errorsRef.current };
    if (error) next[path] = error;
    else delete next[path];
    errorsRef.current = next;
    setErrors(next);
  }, []);

  // Leaving the section saves what is pending.
  useEffect(() => () => void flush(), [flush]);

  return { draft, errors, set, setError, flush, settings: settings.data };
}
