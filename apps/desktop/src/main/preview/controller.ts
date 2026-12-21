import type { JobDTO, JobOutput, PreviewState } from '@scrapper/contracts';
import { fail } from '../errors';
import type { PreviewWindowHandle, PreviewWindowOptions } from './window';

export interface PreviewControllerDeps {
  get(jobId: string): { job: JobDTO; outputs: JobOutput[] };
  exists(path: string): Promise<boolean>;
  createWindow(opts: PreviewWindowOptions): PreviewWindowHandle;
  openPath(path: string): Promise<void>;
  showItemInFolder(path: string): void;
  copyText(text: string): void;
}

/** PRV: one preview window per job; a second open focuses it and switches the page. */
export class PreviewController {
  private readonly windows = new Map<string, PreviewWindowHandle>();

  constructor(private readonly deps: PreviewControllerDeps) {}

  async open(jobId: string, ordinal: number): Promise<void> {
    const { job, outputs } = this.deps.get(jobId);
    const pages = outputs
      .filter((o) => o.kind === 'page' && o.status === 'ok')
      .map((o) => ({ ordinal: o.ordinal, path: o.path }));
    if (job.type !== 'scrape' || !job.outputDir || pages.length === 0) {
      fail('NOT_FOUND', 'This capture has no saved pages to preview.');
    }
    const target = pages.find((p) => p.ordinal === ordinal) ?? pages[0]!;
    if (!(await this.deps.exists(target.path))) {
      fail('NOT_FOUND', 'The saved page was moved or deleted.');
    }
    const open = this.windows.get(jobId);
    if (open) {
      open.show(target.ordinal);
      open.focus();
      return;
    }
    const handle = this.deps.createWindow({
      jobId,
      title: job.title,
      jobDir: job.outputDir,
      pages,
      ordinal: target.ordinal,
      onClosed: () => this.windows.delete(jobId),
    });
    this.windows.set(jobId, handle);
  }

  isToolbar(webContentsId: number): boolean {
    return [...this.windows.values()].some((w) => w.toolbarId === webContentsId);
  }

  /** The preview window whose toolbar sent a request. */
  forToolbar(webContentsId: number): PreviewWindowHandle {
    const w = [...this.windows.values()].find((h) => h.toolbarId === webContentsId);
    if (!w) fail('NOT_FOUND', 'This preview is no longer open.');
    return w;
  }

  state(webContentsId: number): PreviewState {
    return this.forToolbar(webContentsId).state();
  }

  async openInBrowser(webContentsId: number): Promise<void> {
    await this.deps.openPath(this.state(webContentsId).path);
  }

  reveal(webContentsId: number): void {
    this.deps.showItemInFolder(this.state(webContentsId).path);
  }

  copyBlocked(webContentsId: number): void {
    this.deps.copyText(this.state(webContentsId).blocked.join('\n'));
  }

  /** Closes the previews of deleted jobs. */
  close(jobId: string): void {
    this.windows.get(jobId)?.destroy();
  }

  closeAll(): void {
    for (const w of this.windows.values()) w.destroy();
  }
}
