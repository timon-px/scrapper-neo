export interface SettingsSectionInfo {
  id: string;
  label: string;
}

/** PART 9 §6.6 settings sections, in nav order. */
export const SETTINGS_SECTIONS: readonly SettingsSectionInfo[] = [
  { id: 'general', label: 'General' },
  { id: 'network', label: 'Network' },
  { id: 'filters', label: 'Filters' },
  { id: 'capture', label: 'Capture defaults' },
  { id: 'uniqueize', label: 'Uniqueize defaults' },
  { id: 'presets', label: 'Presets' },
  { id: 'experimental', label: 'Experimental' },
  { id: 'about', label: 'About' },
];

export const settingsLabel = (id: string) => SETTINGS_SECTIONS.find((s) => s.id === id)?.label;
