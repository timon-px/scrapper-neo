import type { ParseKeys } from 'i18next';

export interface SettingsSectionInfo {
  id: string;
  /** A catalog key. */
  label: ParseKeys;
  /** The nav group it is listed under. */
  group: SettingsGroupName;
}

export const SETTINGS_GROUPS = ['App', 'Network', 'Jobs'] as const;
export type SettingsGroupName = (typeof SETTINGS_GROUPS)[number];

/** PART 9 §6.6 settings sections, in nav order and grouped by topic. */
export const SETTINGS_SECTIONS: readonly SettingsSectionInfo[] = [
  { id: 'general', label: 'settings.sections.general', group: 'App' },
  { id: 'about', label: 'settings.sections.about', group: 'App' },
  { id: 'network', label: 'settings.sections.network', group: 'Network' },
  { id: 'proxies', label: 'settings.sections.proxies', group: 'Network' },
  { id: 'capture', label: 'settings.sections.capture', group: 'Jobs' },
  { id: 'uniqueize', label: 'settings.sections.uniqueize', group: 'Jobs' },
  { id: 'filters', label: 'settings.sections.filters', group: 'Jobs' },
];

export const settingsLabel = (id: string) => SETTINGS_SECTIONS.find((s) => s.id === id)?.label;
