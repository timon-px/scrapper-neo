import type { Language } from '@scrapper/i18n/languages';
import type { JobDTO, JobLog, JobProgress } from './jobs';
import type { Settings } from './settings';

export type CaptureStatus = 'loading' | 'ready' | 'captured' | 'changed';

export interface SnapshotInfo {
  index: number;
  url: string;
  title: string;
  thumbnailDataUrl: string;
}

export interface CaptureState {
  jobId: string;
  url: string;
  title: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  snapshots: SnapshotInfo[];
  status: CaptureStatus;
}

/** CAP-9: snapshots per job. */
export const MAX_SNAPSHOTS = 50;

/** A short message for the capture toolbar (snapshot added, duplicate, failure). */
export interface CaptureNotice {
  jobId: string;
  tone: 'success' | 'info' | 'error';
  message: string;
  /** A snapshot was added: the toolbar flashes the page view (CAP UI §4). */
  captured?: boolean;
}

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error';
  version?: string;
  progress?: number;
}

/** Main → renderer events (IPC §2.4). */
/** PRV: the preview window state (preview toolbar only). */
export interface PreviewState {
  jobId: string;
  /** The capture host. */
  title: string;
  pages: Array<{ ordinal: number; name: string }>;
  ordinal: number;
  /** The shown page's absolute path. */
  path: string;
  /** Distinct remote URLs the page tried to load (all were cancelled). */
  blocked: string[];
}

export interface AppEvents {
  'job.updated': JobDTO;
  'job.progress': JobProgress;
  /** Batched (≤ 4 per second per job). */
  'job.log': JobLog[];
  'capture.state': CaptureState;
  /** Capture toolbar only. */
  'capture.notice': CaptureNotice;
  /** Capture toolbar only: the OS close button was pressed (CAP-8). */
  'capture.closeRequested': { jobId: string; snapshots: number };
  /** Preview toolbar only. */
  'preview.state': PreviewState;
  'updates.state': UpdateState;
  'settings.changed': Settings;
  /** Ask the app window to show a job (OS notification click). */
  'app.openJob': { id: string };
  /** Capture and preview toolbars: the interface language changed. */
  'app.languageChanged': { language: Language };
}
export type AppEventName = keyof AppEvents;
