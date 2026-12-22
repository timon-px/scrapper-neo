import { z } from 'zod';
import type { JobType } from './enums';
import { ScrapeOptions, UniqueizeOptions } from './jobs';
import { TransformFlags } from './settings';

export const PresetName = z.string().trim().min(1).max(60);

export interface Preset {
  id: string;
  type: JobType;
  name: string;
  options: ScrapeOptions | UniqueizeOptions;
  /** The fixed "Default" preset of its type: always listed first, never changed or deleted. */
  builtIn: boolean;
  /** New jobs of this type start with it; exactly one preset per type (the built-in one unless another is chosen). */
  isStart: boolean;
  createdAt: number;
  updatedAt: number;
}

export const PresetOptions = z.union([ScrapeOptions, UniqueizeOptions]);

/** The built-in preset's name; custom presets can't use it. */
export const BUILTIN_PRESET_NAME = 'Default';

/** The id of the built-in preset of a type. */
export const builtinPresetId = (type: JobType): string => `default-${type}`;

/** The built-in presets' options: the app's factory defaults. */
export const DEFAULT_SCRAPE_OPTIONS: ScrapeOptions = {
  stripTrackers: true,
  replaceLinks: false,
  linkPlaceholder: '{offer}',
  computedStyles: false,
};
export const DEFAULT_UNIQUEIZE_OPTIONS: UniqueizeOptions = {
  transforms: TransformFlags.parse({}),
  linkPlaceholder: '{offer}',
  onCollision: 'overwrite',
};
export const defaultPresetOptions = (type: JobType): ScrapeOptions | UniqueizeOptions =>
  JSON.parse(
    JSON.stringify(type === 'scrape' ? DEFAULT_SCRAPE_OPTIONS : DEFAULT_UNIQUEIZE_OPTIONS),
  ) as ScrapeOptions | UniqueizeOptions;

/** Option sets compared by value (key order ignored), e.g. to show "modified". */
export function sameOptions(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return (
    ka.length === kb.length &&
    ka.every((k) =>
      sameOptions((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
    )
  );
}
