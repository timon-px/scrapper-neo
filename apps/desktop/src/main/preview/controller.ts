import { basename } from 'node:path';
import { message } from '@scrapper/contracts';
import type { JobDTO, JobOutput, PreviewState } from '@scrapper/contracts';
import { fail } from '../errors';
import type { PreviewPage, PreviewWindowHandle, PreviewWindowOptions } from './window';

export interface PreviewControllerDeps {
  get(jobId: string): { job: JobDTO; outputs: JobOutput[] };
  exists(path: string): Promise<boolean>;
  createWindow(opts: PreviewWindowOptions): PreviewWindowHandle;
  openPath(path: string): Promise<void>;
  showItemInFolder(path: string): void;
  copyText(text: string): void;
  /** The start page (shallowest index.html) of a uniqueized copy, or null. */
  findIndex(root: string): Promise<string | null>;
  /** Unpacks a uniqueized archive into a temporary folder; returns that folder. */
  extractZip(zip: string): Promise<string>;
  /** Deletes a folder `extractZip` returned. */
  removeExtracted(dir: string): Promise<void>;
}

const isZip = (p: string) => /\.zip$/i.test(p);

/** PRV: one preview window per job; a second open focuses it and switches the page. */
export class PreviewController {
  private readonly windows = new Map<string, PreviewWindowHandle>();
  /** Archives unpacked for a job's open preview, deleted when it closes. */
  private readonly extracted = new Map<string, string[]>();

  constructor(private readonly deps: PreviewControllerDeps) {}

  async open(jobId: string, ordinal: number): Promise<void> {
    const { job, outputs } = this.deps.get(jobId);
    const pages: PreviewPage[] =
      job.type === 'scrape'
        ? outputs
            .filter((o) => o.kind === 'page' && o.status === 'ok')
            .map((o) => ({ ordinal: o.ordinal, path: o.path }))
        : this.sitePages(jobId, outputs);
    if (!job.outputDir || pages.length === 0) {
      fail(
        'NOT_FOUND',
        job.type === 'scrape'
          ? message('errors.noPagesToPreview')
          : message('errors.noCopiesToPreview'),
      );
    }
    const target = pages.find((p) => p.ordinal === ordinal) ?? pages[0]!;
    const open = this.windows.get(jobId);
    if (open) {
      await open.show(target.ordinal);
      open.focus();
      return;
    }
    // Problems with the first page are reported where Preview was clicked.
    if (target.resolve) {
      try {
        await target.resolve();
      } catch (e) {
        this.dropExtracted(jobId);
        throw e;
      }
    } else if (!(await this.deps.exists(target.path))) {
      fail('NOT_FOUND', 'The saved page was moved or deleted.');
    }
    const handle = this.deps.createWindow({
      jobId,
      title: job.title,
      jobDir: job.outputDir,
      pages,
      ordinal: target.ordinal,
      onClosed: () => {
        this.windows.delete(jobId);
        this.dropExtracted(jobId);
      },
    });
    this.windows.set(jobId, handle);
  }

  private dropExtracted(jobId: string): void {
    for (const dir of this.extracted.get(jobId) ?? []) void this.deps.removeExtracted(dir);
    this.extracted.delete(jobId);
  }

  /**
   * A page per saved copy, named after it. A folder opens on its index.html and may load only
   * from itself; an archive is unpacked into a temporary folder the first time it is shown.
   */
  private sitePages(jobId: string, outputs: JobOutput[]): PreviewPage[] {
    return outputs
      .filter((o) => o.kind === 'uniqueized' && o.status === 'ok')
      .map((o) => {
        let pending: Promise<{ path: string; dir: string }> | null = null;
        const load = async () => {
          if (!(await this.deps.exists(o.path))) {
            fail('NOT_FOUND', 'The unique copy was moved or deleted.');
          }
          const dir = isZip(o.path) ? await this.deps.extractZip(o.path) : o.path;
          if (dir !== o.path)
            this.extracted.set(jobId, [...(this.extracted.get(jobId) ?? []), dir]);
          const index = await this.deps.findIndex(dir);
          if (!index) fail('NOT_FOUND', 'The unique copy has no index.html to show.');
          return { path: index, dir };
        };
        return {
          ordinal: o.ordinal,
          path: o.path,
          name: basename(o.path),
          reveal: o.path,
          // Once per page; a failure can be tried again.
          resolve: () =>
            (pending ??= load().catch((e: unknown) => {
              pending = null;
              throw e;
            })),
        };
      });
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

  /** Shows the page's file, or the copy (folder or archive) a uniqueized page comes from. */
  reveal(webContentsId: number): void {
    this.deps.showItemInFolder(this.forToolbar(webContentsId).revealPath());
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
