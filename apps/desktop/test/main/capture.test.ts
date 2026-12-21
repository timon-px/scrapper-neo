import {
  MAX_SNAPSHOTS,
  type CaptureNotice,
  type CaptureState,
  type DocInput,
  type JobDTO,
} from '@scrapper/contracts';
import { describe, expect, it, vi } from 'vitest';
import { CaptureController, type WindowHooks } from '../../src/main/capture/controller';
import { CaptureSession, type PageLike, type StoredSnapshot } from '../../src/main/capture/session';
import { errorPage, proxyConfig, type CaptureWindowHandle } from '../../src/main/capture/window';
import { AppFailure } from '../../src/main/errors';

/** A fake page view: `html` is what the snapshot script "sees". */
class FakePage implements PageLike {
  html = '<!DOCTYPE html>\n<html><body>one</body></html>';
  href = 'https://example.com/#/one';
  pageTitle = 'One';
  styles: string | null = null;
  unreadable: string[] = [];
  back = false;
  forward = false;
  scripts: string[] = [];
  fail: Error | null = null;
  thumbFails = false;

  url() {
    return this.href;
  }
  title() {
    return this.pageTitle;
  }
  canGoBack() {
    return this.back;
  }
  canGoForward() {
    return this.forward;
  }
  async run(script: string) {
    this.scripts.push(script);
    if (this.fail) throw this.fail;
    return {
      html: this.html,
      url: this.href,
      title: this.pageTitle,
      styles: this.styles,
      unreadable: this.unreadable,
    };
  }
  async thumbnail() {
    if (this.thumbFails) throw new Error('no image');
    return `data:image/jpeg;base64,${Buffer.from(this.html).toString('base64').slice(0, 8)}`;
  }
}

function setup(opts: { computedStyles?: boolean; maxDocumentBytes?: number } = {}) {
  const page = new FakePage();
  const states: CaptureState[] = [];
  const notices: CaptureNotice[] = [];
  const persisted = new Map<number, StoredSnapshot>();
  const removed: number[] = [];
  const session = new CaptureSession({
    jobId: 'JOB1',
    computedStyles: opts.computedStyles ?? false,
    maxDocumentBytes: opts.maxDocumentBytes ?? 1024 * 1024,
    page,
    onState: (s) => states.push(s),
    onNotice: (n) => notices.push(n),
    persist: async (seq, s) => void persisted.set(seq, s),
    unpersist: async (seq) => void removed.push(seq),
  });
  return { page, session, states, notices, persisted, removed };
}

const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof AppFailure) return e;
    throw e;
  }
  throw new Error('expected a failure');
};

describe('CaptureSession (CAP-3…CAP-9)', () => {
  it('adds a snapshot with a thumbnail, persists it and reports "captured"', async () => {
    const { session, page, states, notices, persisted } = setup();
    session.loadingChanged(false);
    expect(states.at(-1)?.status).toBe('ready');

    const r = await session.snapshot();
    expect(r.snapshot).toMatchObject({ index: 0, url: page.href, title: 'One' });
    expect(r.snapshot.thumbnailDataUrl).toMatch(/^data:image\/jpeg;base64,/);
    expect(notices.at(-1)).toEqual({
      jobId: 'JOB1',
      tone: 'success',
      message: 'Snapshot 1 captured',
      captured: true,
    });
    expect(states.at(-1)).toMatchObject({ status: 'captured', snapshots: [{ index: 0 }] });
    await vi.waitFor(() => expect(persisted.get(1)?.html).toBe(page.html));
    expect(persisted.get(1)?.hash).toMatch(/^[0-9a-f]{64}$/);
    // __WANT_STYLES__ follows computedStyles.
    expect(page.scripts[0]).toContain('if (false)');
  });

  it('CAP-4: an identical document is not added', async () => {
    const { session, notices } = setup();
    await session.snapshot();
    const dup = await session.snapshot();
    expect(dup.snapshot).toMatchObject({ index: 0, duplicateOf: 1 });
    expect(notices.at(-1)).toMatchObject({
      tone: 'info',
      message: 'Identical to snapshot 1 — not added',
    });
    expect(notices.at(-1)?.captured).toBeUndefined();
    expect(session.count).toBe(1);
  });

  it('CAP-7: loading → ready → captured → changed after a navigation', async () => {
    const { session, page, states } = setup();
    expect(session.state().status).toBe('loading');
    session.loadingChanged(false);
    await session.snapshot();
    expect(states.at(-1)?.status).toBe('captured');
    page.html = '<html><body>two</body></html>';
    page.href = 'https://example.com/#/two';
    session.navigated();
    expect(states.at(-1)?.status).toBe('changed');
    session.loadingChanged(true);
    expect(states.at(-1)?.status).toBe('loading');
    session.loadingChanged(false);
    expect(states.at(-1)?.status).toBe('changed');
    await session.snapshot();
    expect(states.at(-1)).toMatchObject({ status: 'captured', url: 'https://example.com/#/two' });
  });

  it('CAP-9: at most 50 snapshots', async () => {
    const { session, page, notices } = setup();
    for (let i = 0; i < MAX_SNAPSHOTS; i++) {
      page.html = `<html><body>${i}</body></html>`;
      await session.snapshot();
    }
    page.html = '<html><body>one more</body></html>';
    const e = await failure(session.snapshot());
    expect(e.code).toBe('LIMIT_EXCEEDED');
    expect(notices.at(-1)).toMatchObject({
      tone: 'error',
      message: "You've reached the limit of 50 snapshots for one capture.",
    });
    expect(session.count).toBe(MAX_SNAPSHOTS);
  });

  it('CAP-9: a document over maxDocumentBytes is rejected', async () => {
    const { session, page, notices } = setup({ maxDocumentBytes: 1024 * 1024 });
    page.html = `<html><body>${'x'.repeat(3 * 1024 * 1024)}</body></html>`;
    const e = await failure(session.snapshot());
    expect(e.code).toBe('LIMIT_EXCEEDED');
    expect(notices.at(-1)?.message).toBe(
      'This page is too large to capture (3 MB; the limit is 1 MB).',
    );
    expect(session.count).toBe(0);
  });

  it('a failing script gives "Couldn\'t capture this page: <message>"', async () => {
    const { session, page, notices } = setup();
    page.fail = new Error('Script failed to execute');
    const e = await failure(session.snapshot());
    expect(e.message).toBe("Couldn't capture this page: Script failed to execute");
    expect(notices.at(-1)).toMatchObject({ tone: 'error', message: e.message });
    expect(session.count).toBe(0);
  });

  it('a missing thumbnail does not block the capture', async () => {
    const { session, page } = setup();
    page.thumbFails = true;
    const r = await session.snapshot();
    expect(r.snapshot.thumbnailDataUrl).toBe('');
  });

  it('the built-in error page cannot be captured and shows the failed address', async () => {
    const { session, notices } = setup();
    session.loadFailed('https://nope.invalid/');
    expect(session.state()).toMatchObject({ url: 'https://nope.invalid/', title: '' });
    const e = await failure(session.snapshot());
    expect(e.message).toBe("Couldn't capture this page: it didn't load.");
    expect(notices.at(-1)?.tone).toBe('error');
    session.navigated();
    expect(session.state().url).toBe('https://example.com/#/one');
  });

  it('removes snapshots and re-numbers the rest', async () => {
    const { session, page, removed } = setup();
    for (const n of ['a', 'b', 'c']) {
      page.html = `<p>${n}</p>`;
      page.href = `https://example.com/${n}`;
      await session.snapshot();
    }
    expect(session.remove(1).map((s) => [s.index, s.url])).toEqual([
      [0, 'https://example.com/a'],
      [1, 'https://example.com/c'],
    ]);
    await vi.waitFor(() => expect(removed).toEqual([2]));
    expect((await failure(Promise.resolve().then(() => session.remove(5)))).code).toBe('NOT_FOUND');
  });

  it('CAP-5/CAP-8: documents in order with their own URLs; styles only with computedStyles', async () => {
    const plain = setup();
    plain.page.styles = '.x{}';
    await plain.session.snapshot();
    plain.page.html = '<p>2</p>';
    plain.page.href = 'https://example.com/two';
    await plain.session.snapshot();
    expect(plain.session.documents()).toEqual<DocInput[]>([
      {
        ordinal: 0,
        html: '<!DOCTYPE html>\n<html><body>one</body></html>',
        url: 'https://example.com/#/one',
      },
      { ordinal: 1, html: '<p>2</p>', url: 'https://example.com/two' },
    ]);

    const styled = setup({ computedStyles: true });
    styled.page.styles = '.css-in-js{color:red}';
    styled.page.unreadable = ['https://cdn.example/x.css'];
    await styled.session.snapshot();
    expect(styled.page.scripts[0]).toContain('if (true)');
    expect(styled.session.documents()[0]).toMatchObject({
      styles: '.css-in-js{color:red}',
      unreadableStylesheets: ['https://cdn.example/x.css'],
    });
  });

  it('runs snapshots one at a time, in order', async () => {
    const { session, page } = setup();
    const results = await Promise.all([session.snapshot(), session.snapshot()]);
    expect(results[1].snapshot.duplicateOf).toBe(1);
    expect(page.scripts).toHaveLength(2);
    await session.settled();
  });
});

describe('capture window helpers', () => {
  it('builds Chromium proxy rules that also proxy loopback (like NET)', () => {
    expect(proxyConfig(null)).toEqual({ mode: 'direct' });
    expect(proxyConfig({ protocol: 'socks5', host: 'p.example', port: 1080 })).toEqual({
      mode: 'fixed_servers',
      proxyRules: 'socks5://p.example:1080',
      proxyBypassRules: '<-loopback>',
    });
  });

  it('escapes the address in the built-in error page and offers Retry only for http(s)', () => {
    const page = decodeURIComponent(
      errorPage('https://a.example/?q=<script>', 'ERR_NAME_NOT_RESOLVED', false).split(',')[1]!,
    );
    expect(page).toContain('https://a.example/?q=&lt;script&gt;');
    expect(page).not.toContain('<script>');
    expect(page).toContain('>Retry</a>');
    const other = decodeURIComponent(errorPage('ftp://x', 'nope', true).split(',')[1]!);
    expect(other).not.toContain('Retry');
  });
});

// ── controller ─────────────────────────────────────────────────────────────

class FakeWindow implements CaptureWindowHandle {
  focused = 0;
  destroyed = false;
  overlay: boolean[] = [];
  navigations: string[] = [];
  shortcut: () => void = () => undefined;
  constructor(
    readonly session: CaptureSession,
    readonly toolbarId: number,
    readonly hooks: WindowHooks,
  ) {}
  focus() {
    this.focused++;
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.hooks.onClosed();
  }
  navigate(url: string) {
    this.navigations.push(url);
  }
  back() {}
  forward() {}
  reload() {}
  stop() {}
  setOverlay(open: boolean) {
    this.overlay.push(open);
  }
  onSnapshotShortcut(handler: () => void) {
    this.shortcut = handler;
  }
}

const job = (id: string): JobDTO =>
  ({ id, type: 'scrape', mode: 'interactive', status: 'awaiting_capture', title: 'x' }) as JobDTO;

function controllerSetup() {
  const windows: FakeWindow[] = [];
  const pages: FakePage[] = [];
  const submitted: Array<{ id: string; docs: DocInput[] }> = [];
  const cancelled: string[] = [];
  const broadcasts: CaptureState[] = [];
  const finished: string[] = [];
  let toolbarId = 100;
  let gate: Promise<void> = Promise.resolve();
  const controller: CaptureController = new CaptureController({
    createWindow: async (j, hooks) => {
      await gate;
      const page = new FakePage();
      pages.push(page);
      const session = new CaptureSession({
        jobId: j.id,
        computedStyles: false,
        maxDocumentBytes: 1024 * 1024,
        page,
        onState: hooks.onState,
        onNotice: () => undefined,
      });
      const w = new FakeWindow(session, ++toolbarId, hooks);
      windows.push(w);
      return w;
    },
    submit: (id, docs) => void submitted.push({ id, docs }),
    cancel: (id) => {
      cancelled.push(id);
      controller.close(id); // JobService.cancel closes the window
    },
    broadcast: (s) => void broadcasts.push(s),
    onFinished: (id) => void finished.push(id),
  });
  return {
    controller,
    windows,
    pages,
    submitted,
    cancelled,
    broadcasts,
    finished,
    hold: () => {
      let release!: () => void;
      gate = new Promise((r) => (release = r));
      return release;
    },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('CaptureController (CAP-1, CAP-8, CAP-10)', () => {
  it('opens one window per job and focuses it on a second open', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    c.controller.open(job('A')); // still opening: ignored
    await flush();
    c.controller.open(job('A'));
    expect(c.windows).toHaveLength(1);
    expect(c.windows[0]!.focused).toBe(1);
    c.controller.open(job('B'));
    await flush();
    expect(c.controller.openJobIds.sort()).toEqual(['A', 'B']);
  });

  it('routes toolbar calls by webContents id and rejects anything else', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    await flush();
    const id = c.windows[0]!.toolbarId;
    expect(c.controller.isToolbar(id)).toBe(true);
    expect(c.controller.isToolbar(999)).toBe(false);
    expect(c.controller.forToolbar(id).session.jobId).toBe('A');
    expect(() => c.controller.forToolbar(999)).toThrow(AppFailure);
  });

  it('focus and state for the job detail', async () => {
    const c = controllerSetup();
    expect(c.controller.state('A')).toBeNull();
    expect(() => c.controller.focus('A')).toThrow('The capture window is no longer open.');
    c.controller.open(job('A'));
    await flush();
    c.controller.focus('A');
    expect(c.windows[0]!.focused).toBe(1);
    expect(c.controller.state('A')).toMatchObject({ jobId: 'A', snapshots: [] });
  });

  it('mirrors state changes to the app windows', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    await flush();
    c.windows[0]!.session.loadingChanged(false);
    expect(c.broadcasts.at(-1)).toMatchObject({ jobId: 'A', status: 'ready' });
  });

  it('the Ctrl/Cmd+B shortcut takes a snapshot', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    await flush();
    c.windows[0]!.shortcut();
    await vi.waitFor(() => expect(c.windows[0]!.session.count).toBe(1));
  });

  it('Finish submits the snapshots in order, closes the window and shows the job', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    await flush();
    const w = c.windows[0]!;
    await w.session.snapshot();
    c.pages[0]!.html = '<p>2</p>';
    await w.session.snapshot();
    await c.controller.finish('A');
    expect(c.submitted).toEqual([{ id: 'A', docs: w.session.documents() }]);
    expect(c.submitted[0]!.docs.map((d) => d.ordinal)).toEqual([0, 1]);
    expect(w.destroyed).toBe(true);
    expect(c.finished).toEqual(['A']);
    expect(c.controller.openJobIds).toEqual([]);
  });

  it('Finish with 0 snapshots captures the current page first ("Capture & process")', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    await flush();
    await c.controller.finish('A');
    expect(c.submitted[0]!.docs).toHaveLength(1);
  });

  it('a failed fallback capture keeps the window open', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    await flush();
    c.pages[0]!.fail = new Error('boom');
    await expect(c.controller.finish('A')).rejects.toThrow("Couldn't capture this page: boom");
    expect(c.submitted).toEqual([]);
    expect(c.windows[0]!.destroyed).toBe(false);
  });

  it('Discard cancels the job and closes the window', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    await flush();
    c.controller.discard('A');
    expect(c.cancelled).toEqual(['A']);
    expect(c.windows[0]!.destroyed).toBe(true);
  });

  it('a job closed while its window is opening never shows a window', async () => {
    const c = controllerSetup();
    const release = c.hold();
    c.controller.open(job('A'));
    c.controller.close('A');
    release();
    await flush();
    expect(c.windows[0]!.destroyed).toBe(true);
    expect(c.controller.openJobIds).toEqual([]);
  });

  it('cancels the job when the window cannot be created', async () => {
    const cancelled: string[] = [];
    const controller = new CaptureController({
      createWindow: () => Promise.reject(new Error('no display')),
      submit: () => undefined,
      cancel: (id) => void cancelled.push(id),
      broadcast: () => undefined,
      log: () => undefined,
    });
    controller.open(job('A'));
    await flush();
    expect(cancelled).toEqual(['A']);
  });

  it('closeAll (quit) closes every window without asking and opens no new ones', async () => {
    const c = controllerSetup();
    c.controller.open(job('A'));
    c.controller.open(job('B'));
    await flush();
    c.controller.closeAll();
    expect(c.windows.every((w) => w.destroyed)).toBe(true);
    c.controller.open(job('C'));
    await flush();
    expect(c.windows).toHaveLength(2);
  });
});
