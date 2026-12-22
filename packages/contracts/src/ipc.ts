import { z } from 'zod';
import { AssetStatus, AssetType, JobStatus, JobType } from './enums';
import type { CaptureState, PreviewState, SnapshotInfo } from './events';
import { FilterList, FilterValue, type FilterRule } from './filters';
import {
  ScrapeInput,
  UniqueizeInput,
  type JobAsset,
  type JobDTO,
  type JobLog,
  type JobOutput,
} from './jobs';
import { PresetName, PresetOptions, type Preset } from './presets';
import {
  MAX_SAVED_PROXIES,
  ProxyFields,
  ProxyInput,
  type ProxyLocation,
  type PublicProxy,
} from './proxy';
import { SecretKey, SettingsSection, type Settings } from './settings';

const Id = z.string().min(1).max(64);
const Empty = z.undefined().or(z.object({}).strict()).optional();

/** Input schemas for every IPC channel (renderer → main). */
export const IpcInputs = {
  'app.getInfo': Empty,
  'app.getStartupError': Empty,
  'app.openLogs': Empty,
  'app.restart': Empty,
  'app.resetDatabase': Empty,
  'app.openPath': z.object({ path: z.string().min(1) }),
  'app.showItemInFolder': z.object({ path: z.string().min(1) }),
  'app.openExternal': z.object({
    url: z.string().regex(/^https?:\/\//i, 'Must be an http(s) URL'),
  }),
  'dialog.pickDirectory': z
    .object({ title: z.string().optional(), defaultPath: z.string().optional() })
    .optional(),
  'dialog.pickHtmlFiles': z.object({ defaultPath: z.string().optional() }).optional(),
  'validate.url': z.object({ url: z.string() }),
  'validate.directory': z.object({ path: z.string() }),
  'validate.htmlFiles': z.object({ paths: z.array(z.string()).max(1000) }),
  'settings.get': Empty,
  'settings.update': z.object({
    section: SettingsSection,
    patch: z.record(z.string(), z.unknown()),
  }),
  'settings.setSecret': z.object({ key: SecretKey, value: z.string().max(4096).nullable() }),
  'settings.reset': z.object({ section: SettingsSection }),
  'settings.export': Empty,
  /** SET Experimental: posts two sample strings to the saved text-rewrite endpoint. */
  'settings.testTextRewrite': Empty,
  /**
   * SET import: without `path`, picks and validates a file and returns its counts (nothing
   * is applied); with the `path` just previewed, merges it.
   */
  'settings.import': z.object({ path: z.string().min(1).optional() }).optional(),
  'proxies.create': ProxyInput,
  /** Bulk import (a pasted list or CSV, parsed in the renderer): saves all of them or none. */
  'proxies.import': z.object({ proxies: z.array(ProxyInput).min(1).max(MAX_SAVED_PROXIES) }),
  /** `password`: a string replaces it, `null` removes it, absent keeps it. */
  'proxies.update': ProxyFields.partial().extend({
    id: Id,
    username: z.string().max(255).nullable().optional(),
    password: z.string().max(4096).nullable().optional(),
  }),
  'proxies.delete': z.object({ id: Id }),
  /** Deletes the selected proxies: all of them or, when one is not saved, none. */
  'proxies.deleteMany': z.object({ ids: z.array(Id).min(1).max(MAX_SAVED_PROXIES) }),
  /**
   * SET: GET https://example.com through a proxy (10 s, no retries): a saved one (`id`), or the
   * dialog's `draft`, which keeps the saved password of `id` when it has none of its own.
   */
  'proxies.test': z.object({ id: Id.optional(), draft: ProxyInput.optional() }),
  /**
   * Copies a proxy string to the clipboard from main, so a saved password never reaches the
   * renderer. Same inputs as `proxies.test`.
   */
  'proxies.copy': z.object({ id: Id.optional(), draft: ProxyInput.optional() }),
  'filters.list': z.object({ list: FilterList.optional() }).optional(),
  'filters.create': z.object({
    list: FilterList,
    value: FilterValue,
    note: z.string().max(500).optional(),
  }),
  'filters.update': z.object({
    id: Id,
    value: FilterValue.optional(),
    enabled: z.boolean().optional(),
    note: z.string().max(500).nullable().optional(),
  }),
  'filters.delete': z.object({ id: Id }),
  'filters.resetDefaults': z.object({ list: FilterList.optional() }).optional(),
  'presets.list': z.object({ type: JobType }),
  'presets.create': z.object({
    type: JobType,
    name: PresetName,
    options: PresetOptions,
    isStart: z.boolean().optional(),
  }),
  'presets.update': z.object({
    id: Id,
    name: PresetName.optional(),
    options: PresetOptions.optional(),
    /** True makes it the preset new jobs start with (the built-in one accepts only this). */
    isStart: z.boolean().optional(),
  }),
  'presets.delete': z.object({ id: Id }),
  'jobs.createScrape': ScrapeInput,
  'jobs.createUniqueize': UniqueizeInput,
  'jobs.cancel': z.object({ id: Id }),
  'jobs.get': z.object({ id: Id }),
  'jobs.list': z
    .object({
      type: JobType.optional(),
      status: z.array(JobStatus).optional(),
      q: z.string().max(500).optional(),
      from: z.number().int().optional(),
      to: z.number().int().optional(),
      cursor: z.string().optional(),
      limit: z.number().int().min(1).max(100).optional(),
    })
    .optional(),
  'jobs.assets': z.object({
    id: Id,
    status: z.array(AssetStatus).optional(),
    type: z.array(AssetType).optional(),
    q: z.string().max(500).optional(),
    cursor: z.string().optional(),
    limit: z.number().int().min(1).max(500).optional(),
  }),
  'jobs.logs': z.object({
    id: Id,
    afterId: z.number().int().optional(),
    limit: z.number().int().min(1).max(1000).optional(),
  }),
  'jobs.retryFailedAssets': z.object({ id: Id }),
  'jobs.rerun': z.object({ id: Id }),
  'jobs.uniqueizeOutput': z.object({ id: Id }),
  'jobs.delete': z.object({ ids: z.array(Id).min(1).max(1000), deleteFiles: z.boolean() }),
  'jobs.focusCapture': z.object({ id: Id }),
  /** The live capture-window state of an awaiting interactive job (job detail mirror). */
  'jobs.captureState': z.object({ id: Id }),
  'preview.open': z.object({ jobId: Id, ordinal: z.number().int().min(0) }),
  'updates.check': Empty,
  'updates.install': Empty,
} as const;

/** Preview-toolbar channels; accepted only from a preview toolbar webContents (PRV). */
export const PreviewIpcInputs = {
  'preview.getState': Empty,
  'preview.showPage': z.object({ ordinal: z.number().int().min(0) }),
  'preview.openInBrowser': Empty,
  'preview.reveal': Empty,
  'preview.copyBlocked': Empty,
  /** A popover is open: main stretches the toolbar view over the page (as in the capture window). */
  'preview.setOverlay': z.object({ open: z.boolean() }),
} as const;

export interface PreviewIpcOutputs {
  'preview.getState': PreviewState;
  'preview.showPage': void;
  'preview.openInBrowser': void;
  'preview.reveal': void;
  'preview.copyBlocked': void;
  'preview.setOverlay': void;
}

export type PreviewChannel = keyof typeof PreviewIpcInputs;
export type PreviewChannelInput<C extends PreviewChannel> = z.input<(typeof PreviewIpcInputs)[C]>;

/** Capture-toolbar channels; accepted only from the capture toolbar webContents. */
export const CaptureIpcInputs = {
  'capture.navigate': z.object({ url: z.string() }),
  'capture.back': Empty,
  'capture.forward': Empty,
  'capture.reload': Empty,
  'capture.stop': Empty,
  'capture.snapshot': Empty,
  'capture.removeSnapshot': z.object({ index: z.number().int().min(0) }),
  'capture.finish': Empty,
  'capture.discard': Empty,
  'capture.getState': Empty,
  /**
   * The toolbar has a popover, menu or dialog open: main stretches the toolbar view over the page
   * view while it is open (see docs/DECISIONS.md).
   */
  'capture.setOverlay': z.object({ open: z.boolean() }),
} as const;

export interface AppInfo {
  version: string;
  platform: string;
  arch: string;
  userDataDir: string;
  logsDir: string;
}

/** Set when the app started in the blocking error screen (PART 9 §6.9). */
export interface StartupError {
  kind: 'database' | 'engine';
  title: string;
  message: string;
  /** Technical details for Copy details (never shown in the UI). */
  details: string;
}

export interface AssetCounts {
  total: number;
  downloaded: number;
  failed: number;
  skipped: number;
  pending: number;
}

export interface CaptureSnapshotResult {
  snapshot: SnapshotInfo & { duplicateOf?: number };
}

/** Output types per channel. */
export interface IpcOutputs {
  'app.getInfo': AppInfo;
  'app.getStartupError': StartupError | null;
  'app.openLogs': void;
  'app.restart': void;
  /** Backs the database up as scrapper.db.bak-<ts> and restarts (database start-up error only). */
  'app.resetDatabase': void;
  'app.openPath': void;
  'app.showItemInFolder': void;
  'app.openExternal': void;
  'dialog.pickDirectory': { path: string } | null;
  'dialog.pickHtmlFiles': { paths: string[] };
  'validate.url': { normalized: string; host: string };
  /** `creatable`: missing, but the app creates it when a job starts. */
  'validate.directory': { exists: boolean; writable: boolean; creatable: boolean };
  'validate.htmlFiles': {
    results: Array<{
      path: string;
      ok: boolean;
      size?: number;
      /** missing | not-file | unreadable | extension | too-large | binary | duplicate */
      reason?: string;
      error?: string;
    }>;
  };
  'settings.get': Settings;
  'settings.update': Settings;
  'settings.setSecret': void;
  'settings.reset': Settings;
  'settings.export': { path: string } | null;
  'settings.testTextRewrite': { samples: string[]; texts: string[] };
  'settings.import': {
    path: string;
    presets: number;
    filters: number;
    /** Settings sections in the file. */
    sections: number;
    applied: boolean;
  } | null;
  'proxies.create': PublicProxy;
  'proxies.import': { created: PublicProxy[] };
  'proxies.update': PublicProxy;
  'proxies.delete': void;
  'proxies.deleteMany': { deleted: number };
  /**
   * `location`: where the proxy exits, when the lookup worked. A test of a saved proxy (`id`
   * without `draft`) also stores it on the proxy.
   */
  'proxies.test': { latencyMs: number; status: number; location?: ProxyLocation };
  /** `withPassword`: the copied string includes a password. */
  'proxies.copy': { withPassword: boolean };
  'filters.list': FilterRule[];
  'filters.create': FilterRule;
  'filters.update': FilterRule;
  'filters.delete': void;
  'filters.resetDefaults': FilterRule[];
  'presets.list': Preset[];
  'presets.create': Preset;
  'presets.update': Preset;
  'presets.delete': void;
  'jobs.createScrape': { job: JobDTO };
  'jobs.createUniqueize': { job: JobDTO };
  'jobs.cancel': { job: JobDTO };
  'jobs.get': { job: JobDTO; outputs: JobOutput[] };
  'jobs.list': { items: JobDTO[]; nextCursor?: string; total: number };
  'jobs.assets': { items: JobAsset[]; nextCursor?: string; counts: AssetCounts };
  'jobs.logs': { items: JobLog[] };
  'jobs.retryFailedAssets': { job: JobDTO };
  'jobs.rerun': { job: JobDTO };
  'jobs.uniqueizeOutput': { files: string[]; outputDir: string; title: string };
  'jobs.delete': { deleted: number; skipped: string[] };
  'jobs.focusCapture': void;
  'jobs.captureState': CaptureState | null;
  'preview.open': void;
  'updates.check': { available: boolean; version?: string };
  'updates.install': void;
}

export interface CaptureIpcOutputs {
  'capture.navigate': void;
  'capture.back': void;
  'capture.forward': void;
  'capture.reload': void;
  'capture.stop': void;
  'capture.snapshot': CaptureSnapshotResult;
  'capture.removeSnapshot': { snapshots: SnapshotInfo[] };
  'capture.finish': void;
  'capture.discard': void;
  'capture.getState': CaptureState;
  'capture.setOverlay': void;
}

export type Channel = keyof typeof IpcInputs;
export type CaptureChannel = keyof typeof CaptureIpcInputs;
export type ChannelInput<C extends Channel> = z.input<(typeof IpcInputs)[C]>;
export type CaptureChannelInput<C extends CaptureChannel> = z.input<(typeof CaptureIpcInputs)[C]>;
