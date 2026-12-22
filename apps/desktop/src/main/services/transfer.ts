import { FilterList, JobType, SETTINGS_SECTIONS, type SettingsSection } from '@scrapper/contracts';
import { z } from 'zod';
import { fail, zodIssues } from '../errors';
import type { FilterService } from './filters';
import type { PresetService } from './presets';
import type { SettingsService } from './settings';

export const EXPORT_SCHEMA_VERSION = 1;

const ExportFile = z.object({
  schemaVersion: z.number().int().min(1).max(EXPORT_SCHEMA_VERSION),
  settings: z.record(z.string(), z.unknown()).default({}),
  filters: z
    .object({
      custom: z
        .array(
          z.object({
            list: FilterList,
            value: z.string().trim().min(1).max(500),
            enabled: z.boolean().default(true),
            note: z.string().max(500).optional(),
          }),
        )
        .default([]),
      disabledBuiltins: z
        .array(z.object({ list: FilterList, value: z.string().min(1).max(500) }))
        .default([]),
    })
    .default({ custom: [], disabledBuiltins: [] }),
  presets: z
    .array(
      z.object({
        type: JobType,
        name: z.string(),
        options: z.unknown(),
        isDefault: z.boolean().optional(),
      }),
    )
    .default([]),
});
export type ExportFile = z.infer<typeof ExportFile>;

/** SET export: `{schemaVersion, settings (without secrets), filters, presets}`. */
export function buildExport(
  settings: SettingsService,
  filters: FilterService,
  presets: PresetService,
) {
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    settings: settings.exportable(),
    filters: filters.exportable(),
    presets: (['scrape', 'uniqueize'] as const).flatMap((type) =>
      presets
        .listCustom(type)
        .map((p) => ({ type, name: p.name, options: p.options, isDefault: p.isStart })),
    ),
  };
}

/** Validates an import file. */
export function parseImport(text: string): {
  settings: Partial<Record<SettingsSection, unknown>>;
  filters: {
    custom: Array<{ list: FilterList; value: string; enabled: boolean; note?: string }>;
    disabledBuiltins: Array<{ list: FilterList; value: string }>;
  };
  presets: ExportFile['presets'];
} {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    fail('VALIDATION_ERROR', "This file isn't a Scrapper settings export.");
  }
  const parsed = ExportFile.safeParse(json);
  if (!parsed.success) {
    fail('VALIDATION_ERROR', "This file isn't a Scrapper settings export.", {
      issues: zodIssues(parsed.error.issues),
    });
  }
  const settings: Partial<Record<SettingsSection, unknown>> = {};
  for (const section of SETTINGS_SECTIONS) {
    if (parsed.data.settings[section] !== undefined)
      settings[section] = parsed.data.settings[section];
  }
  return {
    settings,
    filters: {
      custom: parsed.data.filters.custom.map((r) => ({
        list: r.list,
        value: r.value,
        enabled: r.enabled,
        ...(r.note !== undefined ? { note: r.note } : {}),
      })),
      disabledBuiltins: parsed.data.filters.disabledBuiltins,
    },
    presets: parsed.data.presets,
  };
}
