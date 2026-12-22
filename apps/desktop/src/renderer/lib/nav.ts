export interface SettingsSectionInfo {
  id: string;
  label: string;
  /** The nav group it is listed under. */
  group: SettingsGroupName;
}

export const SETTINGS_GROUPS = ['App', 'Network', 'Jobs', 'Advanced'] as const;
export type SettingsGroupName = (typeof SETTINGS_GROUPS)[number];

/** PART 9 §6.6 settings sections, in nav order and grouped by topic. */
export const SETTINGS_SECTIONS: readonly SettingsSectionInfo[] = [
  { id: 'general', label: 'General', group: 'App' },
  { id: 'about', label: 'About', group: 'App' },
  { id: 'network', label: 'Connection', group: 'Network' },
  { id: 'proxies', label: 'Proxies', group: 'Network' },
  { id: 'capture', label: 'Capture defaults', group: 'Jobs' },
  { id: 'uniqueize', label: 'Uniqueize defaults', group: 'Jobs' },
  { id: 'presets', label: 'Presets', group: 'Jobs' },
  { id: 'filters', label: 'Filters', group: 'Jobs' },
  { id: 'experimental', label: 'Experimental', group: 'Advanced' },
];

export const settingsLabel = (id: string) => SETTINGS_SECTIONS.find((s) => s.id === id)?.label;
