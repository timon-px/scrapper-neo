import { z } from 'zod';

export const JobType = z.enum(['scrape', 'uniqueize']);
export type JobType = z.infer<typeof JobType>;

export const ScrapeMode = z.enum(['static', 'interactive']);
export type ScrapeMode = z.infer<typeof ScrapeMode>;

export const JobStatus = z.enum([
  'queued',
  'awaiting_capture',
  'running',
  'succeeded',
  'partial',
  'failed',
  'cancelled',
]);
export type JobStatus = z.infer<typeof JobStatus>;

export const Stage = z.enum([
  'queued',
  'capturing',
  'fetching',
  'discovering',
  'downloading',
  'rewriting',
  'saving',
  'done',
]);
export type Stage = z.infer<typeof Stage>;

export const AssetType = z.enum([
  'stylesheet',
  'script',
  'image',
  'font',
  'video',
  'audio',
  'asset',
]);
export type AssetType = z.infer<typeof AssetType>;

export const AssetStatus = z.enum(['pending', 'downloaded', 'failed', 'skipped']);
export type AssetStatus = z.infer<typeof AssetStatus>;

export const OutputKind = z.enum(['page', 'uniqueized']);
export type OutputKind = z.infer<typeof OutputKind>;

export const OutputStatus = z.enum(['ok', 'failed', 'skipped']);
export type OutputStatus = z.infer<typeof OutputStatus>;

export const LogLevel = z.enum(['debug', 'info', 'warn', 'error']);
export type LogLevel = z.infer<typeof LogLevel>;

export const Edition = z.enum(['full', 'uniqueizer']);
export type Edition = z.infer<typeof Edition>;

/** Asset type → output folder (SCR-ASSET-2, parity). */
export const ASSET_FOLDERS: Record<AssetType, string> = {
  stylesheet: 'css',
  script: 'js',
  image: 'assets',
  asset: 'assets',
  font: 'fonts',
  video: 'videos',
  audio: 'audios',
};

export const TERMINAL_STATUSES: readonly JobStatus[] = [
  'succeeded',
  'partial',
  'failed',
  'cancelled',
];
