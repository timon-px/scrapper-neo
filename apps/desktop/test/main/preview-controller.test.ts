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
        show: vi.fn(),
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

  it('refuses jobs without saved pages or with moved files', async () => {
    await expect(setup({ type: 'uniqueize' }).c.open('J', 0)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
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
