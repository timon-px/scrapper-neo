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

export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error';
  version?: string;
  progress?: number;
}

/** Main → renderer events (IPC §2.4). */
export interface AppEvents {
  'job.updated': JobDTO;
  'job.progress': JobProgress;
  /** Batched (≤ 4 per second per job). */
  'job.log': JobLog[];
  'capture.state': CaptureState;
  'updates.state': UpdateState;
  'settings.changed': Settings;
  /** Ask the app window to show a job (OS notification click). */
  'app.openJob': { id: string };
}
export type AppEventName = keyof AppEvents;
