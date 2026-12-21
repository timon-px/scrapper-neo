import { IS_FULL } from './edition';

export interface SettingsSectionInfo {
  id: string;
  label: string;
  /** Hidden in the Uniqueizer edition (ED-1). */
  fullOnly?: boolean;
}

/** PART 9 §6.6 settings sections, in nav order. */
export const SETTINGS_SECTIONS: readonly SettingsSectionInfo[] = [
  { id: 'general', label: 'General' },
  { id: 'network', label: 'Network' },
  { id: 'filters', label: 'Filters', fullOnly: true },
  { id: 'capture', label: 'Capture defaults', fullOnly: true },
  { id: 'uniqueize', label: 'Uniqueize defaults' },
  { id: 'presets', label: 'Presets' },
  { id: 'experimental', label: 'Experimental' },
  { id: 'about', label: 'About' },
].filter((s) => IS_FULL || !s.fullOnly);

export const settingsLabel = (id: string) => SETTINGS_SECTIONS.find((s) => s.id === id)?.label;
