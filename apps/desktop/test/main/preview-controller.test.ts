import type { JobDTO, JobOutput, PreviewState } from '@scrapper/contracts';
import { describe, expect, it, vi } from 'vitest';
import { PreviewController, type PreviewControllerDeps } from '../../src/main/preview/controller';
import type { PreviewWindowHandle } from '../../src/main/preview/window';

const page = (ordinal: number, status: 'ok' | 'failed' = 'ok'): JobOutput =>
  ({ kind: 'page', ordinal, status, path: `/jobs/x/index_${ordinal}.html` }) as JobOutput;

function setup(job: Partial<JobDTO> = {}, outputs = [page(0), page(1), page(2, 'failed')]) {
  const handles: Array<PreviewWindowHandle & { closed: () => void }> = [];
  const deps: PreviewControllerDeps = {
    get: () => ({
      job: { id: 'J', type: 'scrape', title: 'x', outputDir: '/jobs/x', ...job } as JobDTO,
      outputs,
    }),
    exists: vi.fn(() => Promise.resolve(true)),
    createWindow: vi.fn((opts) => {
      const h = {
        toolbarId: 100 + handles.length,
        state: (): PreviewState =>
          ({ path: opts.pages[0]!.path, blocked: ['https://a/', 'https://b/'] }) as PreviewState,
        show: vi.fn(() => Promise.resolve()),
        revealPath: () => opts.pages[0]!.reveal ?? opts.pages[0]!.path,
        focus: vi.fn(),
        setOverlay: vi.fn(),
        destroy: vi.fn(() => opts.onClosed()),
        closed: opts.onClosed,
      };
      handles.push(h);
      return h;
    }),
    openPath: vi.fn(() => Promise.resolve()),
    showItemInFolder: vi.fn(),
    copyText: vi.fn(),
    findIndex: vi.fn((root: string) => Promise.resolve(`${root}/index.html`)),
    extractZip: vi.fn((zip: string) => Promise.resolve(`/tmp/p-${zip.split('/').pop()}/site`)),
    removeExtracted: vi.fn(() => Promise.resolve()),
  };
  return { c: new PreviewController(deps), deps, handles };
}

describe('PreviewController (PRV)', () => {
  it('opens one window per job and reuses it', async () => {
    const { c, deps, handles } = setup();
    await c.open('J', 1);
    expect(deps.createWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        ordinal: 1,
        pages: [
          { ordinal: 0, path: '/jobs/x/index_0.html' },
          { ordinal: 1, path: '/jobs/x/index_1.html' },
        ],
      }),
    );
    // A missing ordinal falls back to the first page; the open window is reused.
    await c.open('J', 9);
    expect(deps.createWindow).toHaveBeenCalledTimes(1);
    expect(handles[0]!.show).toHaveBeenCalledWith(0);
    expect(handles[0]!.focus).toHaveBeenCalled();
    expect(c.isToolbar(100)).toBe(true);
    expect(c.isToolbar(5)).toBe(false);
  });

  it('acts on the window whose toolbar asked', async () => {
    const { c, deps } = setup();
    await c.open('J', 0);
    await c.openInBrowser(100);
    c.reveal(100);
    c.copyBlocked(100);
    expect(deps.openPath).toHaveBeenCalledWith('/jobs/x/index_0.html');
    expect(deps.showItemInFolder).toHaveBeenCalledWith('/jobs/x/index_0.html');
    expect(deps.copyText).toHaveBeenCalledWith('https://a/\nhttps://b/');
    expect(() => c.state(999)).toThrow('This preview is no longer open.');
  });

  it('previews each uniqueized copy from itself, unpacking archives and cleaning up', async () => {
    const copy = (ordinal: number, path: string, status: 'ok' | 'failed' = 'ok') =>
      ({ kind: 'uniqueized', ordinal, status, path }) as JobOutput;
    const { c, deps, handles } = setup({ type: 'uniqueize', outputDir: '/out' }, [
      copy(0, '/out/landing-unique'),
      copy(1, '/out/offer-unique.zip'),
      copy(2, '/out/bad-unique', 'failed'),
    ]);
    await c.open('J', 1);
    const opts = vi.mocked(deps.createWindow).mock.calls[0]![0];
    expect(opts.pages.map((p) => [p.ordinal, p.name, p.reveal])).toEqual([
      [0, 'landing-unique', '/out/landing-unique'],
      [1, 'offer-unique.zip', '/out/offer-unique.zip'],
    ]);
    // The archive was unpacked before the window opened, once.
    expect(deps.extractZip).toHaveBeenCalledWith('/out/offer-unique.zip');
    await expect(opts.pages[1]!.resolve!()).resolves.toEqual({
      path: '/tmp/p-offer-unique.zip/site/index.html',
      dir: '/tmp/p-offer-unique.zip/site',
    });
    expect(deps.extractZip).toHaveBeenCalledTimes(1);
    // A folder loads from itself.
    await expect(opts.pages[0]!.resolve!()).resolves.toEqual({
      path: '/out/landing-unique/index.html',
      dir: '/out/landing-unique',
    });
    c.reveal(100);
    expect(deps.showItemInFolder).toHaveBeenCalledWith('/out/landing-unique');
    handles[0]!.closed();
    expect(deps.removeExtracted).toHaveBeenCalledWith('/tmp/p-offer-unique.zip/site');
  });

  it('reports a uniqueized copy that is gone or has no start page, and cleans up', async () => {
    const copy = { kind: 'uniqueized', ordinal: 0, status: 'ok', path: '/out/x.zip' } as JobOutput;
    const gone = setup({ type: 'uniqueize', outputDir: '/out' }, [copy]);
    vi.mocked(gone.deps.exists).mockResolvedValue(false);
    await expect(gone.c.open('J', 0)).rejects.toThrow('The unique copy was moved or deleted.');
    const empty = setup({ type: 'uniqueize', outputDir: '/out' }, [copy]);
    vi.mocked(empty.deps.findIndex).mockResolvedValue(null);
    await expect(empty.c.open('J', 0)).rejects.toThrow(
      'The unique copy has no index.html to show.',
    );
    expect(empty.deps.removeExtracted).toHaveBeenCalledWith('/tmp/p-x.zip/site');
    expect(empty.deps.createWindow).not.toHaveBeenCalled();
    await expect(setup({ type: 'uniqueize' }, []).c.open('J', 0)).rejects.toThrow(
      'This job has no unique copies to preview.',
    );
  });

  it('refuses jobs without saved pages or with moved files', async () => {
    await expect(setup({}, [page(0, 'failed')]).c.open('J', 0)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const moved = setup();
    vi.mocked(moved.deps.exists).mockResolvedValue(false);
    await expect(moved.c.open('J', 0)).rejects.toThrow('The saved page was moved or deleted.');
  });

  it('closes windows for deleted jobs and on quit', async () => {
    const { c, deps, handles } = setup();
    await c.open('J', 0);
    c.close('J');
    expect(handles[0]!.destroy).toHaveBeenCalled();
    expect(c.isToolbar(100)).toBe(false);
    await c.open('J', 0);
    expect(deps.createWindow).toHaveBeenCalledTimes(2);
    c.closeAll();
    expect(handles[1]!.destroy).toHaveBeenCalled();
    c.close('unknown');
  });
});
