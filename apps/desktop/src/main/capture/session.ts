import { createHash } from 'node:crypto';
import {
  type CaptureNotice,
  type CaptureSnapshotResult,
  type CaptureState,
  type DocInput,
  MAX_SNAPSHOTS,
  message,
  type Message,
  type SnapshotInfo,
} from '@scrapper/contracts';
import { fail } from '../errors';
import { messageText } from '../i18n';
import { parseSnapshot, snapshotScript, type RawSnapshot } from './script';

/** The page view as the session sees it (Electron `webContents` in production). */
export interface PageLike {
  url(): string;
  title(): string;
  canGoBack(): boolean;
  canGoForward(): boolean;
  /** Runs a script in the page's main world. */
  run(script: string): Promise<unknown>;
  /** A 320 px wide JPEG of the visible page, as a data URL. */
  thumbnail(): Promise<string>;
}

/** What is written to `<userData>/tmp/<jobId>/snapshot-<n>.json`. */
export interface StoredSnapshot extends RawSnapshot {
  hash: string;
}

export interface SessionDeps {
  jobId: string;
  computedStyles: boolean;
  maxDocumentBytes: number;
  page: PageLike;
  onState: (state: CaptureState) => void;
  onNotice: (notice: CaptureNotice) => void;
  /** Mirrors a snapshot to disk; `seq` never repeats within a session. */
  persist?: (seq: number, snapshot: StoredSnapshot) => Promise<void>;
  /** Removes a mirrored snapshot. */
  unpersist?: (seq: number) => Promise<void>;
  onError?: (message: string, e: unknown) => void;
}

interface Entry {
  seq: number;
  raw: RawSnapshot;
  hash: string;
  thumbnailDataUrl: string;
}

const MiB = 1024 * 1024;

function sizeLabel(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / MiB))} MB`;
}

/**
 * CAP-3…CAP-9 for one capture window: snapshots (with duplicate detection and limits), the
 * status chip and the state mirrored to the toolbar and the job detail. Electron-free.
 */
export class CaptureSession {
  private readonly entries: Entry[] = [];
  private seq = 0;
  private loading = true;
  /** `fresh` right after a capture, `stale` after a navigation that followed one. */
  private captured: 'none' | 'fresh' | 'stale' = 'none';
  /** Set while the page view shows the built-in error page for this address. */
  private failedUrl: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: SessionDeps) {}

  get jobId(): string {
    return this.deps.jobId;
  }

  get count(): number {
    return this.entries.length;
  }

  // ── page events ──────────────────────────────────────────────────────────

  loadingChanged(loading: boolean): void {
    this.loading = loading;
    this.emit();
  }

  /** `did-navigate` / `did-navigate-in-page` (main frame). */
  navigated(): void {
    if (this.captured === 'fresh') this.captured = 'stale';
    this.failedUrl = null;
    this.emit();
  }

  /** The main frame failed to load `url`; the page view now shows the built-in error page. */
  loadFailed(url: string): void {
    this.failedUrl = url;
    this.emit();
  }

  /** The title changed, or anything else that only needs a refresh. */
  changed(): void {
    this.emit();
  }

  /** The address the toolbar shows (the failed address while the error page is up). */
  get address(): string {
    return this.failedUrl ?? this.deps.page.url();
  }

  // ── state ────────────────────────────────────────────────────────────────

  state(): CaptureState {
    const p = this.deps.page;
    return {
      jobId: this.deps.jobId,
      url: this.address,
      title: this.failedUrl ? '' : p.title(),
      canGoBack: p.canGoBack(),
      canGoForward: p.canGoForward(),
      loading: this.loading,
      snapshots: this.snapshots(),
      status: this.loading
        ? 'loading'
        : this.captured === 'fresh'
          ? 'captured'
          : this.captured === 'stale'
            ? 'changed'
            : 'ready',
    };
  }

  snapshots(): SnapshotInfo[] {
    return this.entries.map((e, index) => ({
      index,
      url: e.raw.url,
      title: e.raw.title,
      thumbnailDataUrl: e.thumbnailDataUrl,
    }));
  }

  private emit(): void {
    this.deps.onState(this.state());
  }

  /** A toolbar notice in the app's language (the toolbar shows it as it is). */
  private notice(tone: CaptureNotice['tone'], text: Message, captured?: boolean): void {
    this.deps.onNotice({
      jobId: this.deps.jobId,
      tone,
      message: messageText(text),
      ...(captured ? { captured } : {}),
    });
  }

  // ── commands ─────────────────────────────────────────────────────────────

  /** CAP-3/CAP-4/CAP-9. Snapshots run one at a time, in the order they were requested. */
  snapshot(): Promise<CaptureSnapshotResult> {
    const run = this.queue.then(() => this.takeSnapshot());
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async takeSnapshot(): Promise<CaptureSnapshotResult> {
    if (this.entries.length >= MAX_SNAPSHOTS) {
      const text = message('captureWindow.notices.limit', { max: MAX_SNAPSHOTS });
      this.notice('error', text);
      fail('LIMIT_EXCEEDED', text);
    }
    if (this.failedUrl) {
      const text = message('captureWindow.notices.notLoaded');
      this.notice('error', text);
      fail('CONFLICT', text);
    }

    let raw: RawSnapshot;
    try {
      raw = parseSnapshot(await this.deps.page.run(snapshotScript(this.deps.computedStyles)));
    } catch (e) {
      const text =
        e instanceof Error && e.message
          ? message('captureWindow.notices.failed', { reason: e.message })
          : message('captureWindow.notices.failedUnknown');
      this.deps.onError?.('Snapshot script failed', e);
      this.notice('error', text);
      fail('INTERNAL', text);
    }

    const bytes = Buffer.byteLength(raw.html) + Buffer.byteLength(raw.styles ?? '');
    if (bytes > this.deps.maxDocumentBytes) {
      const text = message('captureWindow.notices.tooLarge', {
        size: sizeLabel(bytes),
        limit: sizeLabel(this.deps.maxDocumentBytes),
      });
      this.notice('error', text);
      fail('LIMIT_EXCEEDED', text);
    }

    const hash = createHash('sha256').update(raw.html).digest('hex');
    const existing = this.entries.findIndex((e) => e.hash === hash);
    if (existing >= 0) {
      this.captured = 'fresh';
      this.notice('info', message('captureWindow.notices.identical', { number: existing + 1 }));
      this.emit();
      return { snapshot: { ...this.snapshots()[existing]!, duplicateOf: existing + 1 } };
    }

    let thumbnailDataUrl = '';
    try {
      thumbnailDataUrl = await this.deps.page.thumbnail();
    } catch (e) {
      // A missing thumbnail never blocks a capture.
      this.deps.onError?.('Thumbnail failed', e);
    }

    const entry: Entry = { seq: ++this.seq, raw, hash, thumbnailDataUrl };
    this.entries.push(entry);
    this.captured = 'fresh';
    void this.deps
      .persist?.(entry.seq, { ...raw, hash })
      .catch((e: unknown) => this.deps.onError?.('Saving the snapshot to disk failed', e));
    const index = this.entries.length - 1;
    this.notice('success', message('captureWindow.notices.captured', { number: index + 1 }), true);
    this.emit();
    return { snapshot: this.snapshots()[index]! };
  }

  remove(index: number): SnapshotInfo[] {
    const [entry] = this.entries.splice(index, 1);
    if (!entry) fail('NOT_FOUND', message('errors.snapshotGone'));
    void this.deps
      .unpersist?.(entry.seq)
      .catch((e: unknown) => this.deps.onError?.('Removing the snapshot file failed', e));
    this.emit();
    return this.snapshots();
  }

  /** CAP-8: the snapshots as engine document inputs, in order (ordinal 0…n−1), CAP-5 URLs. */
  documents(): DocInput[] {
    return this.entries.map((e, ordinal) => ({
      ordinal,
      html: e.raw.html,
      url: e.raw.url,
      ...(this.deps.computedStyles
        ? { styles: e.raw.styles, unreadableStylesheets: e.raw.unreadable }
        : {}),
    }));
  }

  /** Waits for a snapshot in progress (finish must not race a capture). */
  async settled(): Promise<void> {
    await this.queue;
  }
}
