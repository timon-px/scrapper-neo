import { z } from 'zod';
import type { JobType } from './enums';
import { ScrapeOptions, UniqueizeOptions } from './jobs';

export const PresetName = z.string().trim().min(1).max(60);

export interface Preset {
  id: string;
  type: JobType;
  name: string;
  options: ScrapeOptions | UniqueizeOptions;
  isDefault: boolean;
  createdAt: number;
  updatedAt: number;
}

export const PresetOptions = z.union([ScrapeOptions, UniqueizeOptions]);
