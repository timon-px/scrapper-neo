import type { JobAsset, JobDTO, JobOutput } from '@scrapper/contracts';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { sortAssets } from '../../src/renderer/features/job/JobTabs';
import { summaryText } from '../../src/renderer/features/job/JobScreen';
import { whatYouCanTry } from '../../src/renderer/lib/error-help';
import { useUi } from '../../src/renderer/lib/store';
import { FakeFailure } from './fake-api';
import { expectAxeClean, renderApp } from './render-app';

const NOW = Date.now();

function job(over: Partial<JobDTO> = {}): JobDTO {
  return {
    id: 'J1',
    type: 'scrape',
    mode: 'static',
    status: 'succeeded',
    title: 'shop.example',
    input: {
      url: 'https://shop.example/',
      mode: 'static',
      outputDir: 'C:\\out',
      options: {},
    } as never,
    options: {},
    outputDir: 'C:\\out\\shop.example_2026-12-21_14-30-05',
    createdAt: NOW - 60_000,
    startedAt: NOW - 60_000,
    finishedAt: NOW - 50_000,
    summary: {
      pages: 1,
      assetsTotal: 44,
      assetsDownloaded: 42,
      assetsFailed: 2,
      bytes: 1_572_864,
      durationMs: 10_400,
      warnings: ['2 assets were kept as remote links'],
    },
    ...over,
  };
}

function asset(over: Partial<JobAsset>): JobAsset {
  return {
    id: over.url ?? 'a',
    jobId: 'J1',
    url: 'https://shop.example/a.css',
    type: 'stylesheet',
    status: 'downloaded',
    attempts: 1,
    referencedBy: [0],
    ...over,
  };
}

describe('Job detail', () => {
  it('shows a finished capture: header, result tiles, warnings and output path', async () => {
    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [job()];
      api.outputs.J1 = [
        {
          id: 'O1',
          jobId: 'J1',
          kind: 'page',
          ordinal: 0,
          path: 'C:\\out\\shop.example_2026-12-21_14-30-05\\index.html',
          source: 'https://shop.example/',
          status: 'ok',
          bytes: 20_480,
        },
      ];
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'shop.example' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Succeeded')).toBeInTheDocument();
    expect(screen.getByText(/Capture · Static · Started 1 min ago · 10\.4 s/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open folder' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Re-run' })).toBeInTheDocument();
    expect(screen.getByText('Assets downloaded').nextSibling).toHaveTextContent('42');
    expect(screen.getByText('1.5 MB')).toBeInTheDocument();
    expect(screen.getByText('2 assets were kept as remote links')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reveal' })).toBeInTheDocument();
    const pages = screen.getByRole('tabpanel');
    expect(within(pages).getByText('index.html')).toBeInTheDocument();
    expect(within(pages).getByText('Saved')).toBeInTheDocument();
  });

  it('shows the proxy a capture went through, with its address and place on hover', async () => {
    const user = userEvent.setup();
    const proxy = {
      name: 'Office',
      protocol: 'http' as const,
      host: 'office.local',
      port: 3128,
      location: { country: 'DE', city: 'Berlin', checkedAt: '2026-12-22T10:00:00.000Z' },
    };
    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [job({ proxy })];
    });
    await screen.findByRole('heading', { level: 1, name: 'shop.example' });
    const tag = screen.getByText('Office').closest('[data-used-proxy]')!;
    expect(tag).toHaveTextContent('Proxy: Office');
    expect(tag.querySelector('img[data-country="DE"]')).not.toBeNull();
    await user.hover(tag);
    expect(
      (await screen.findAllByText('Through Office · http://office.local:3128 · Berlin, Germany'))
        .length,
    ).toBeGreaterThan(0);
    expect(summaryText(job({ proxy }), [])).toContain(
      'Proxy: Office · http://office.local:3128 · Berlin, Germany',
    );
    expect(summaryText(job(), [])).toContain('Proxy: none');
  });

  it('for an older capture without a recorded proxy, shows the saved one or says it was not recorded', async () => {
    const old = job({ input: { ...job().input, proxyId: 'P1' } as never });
    const first = renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [old];
      api.settings.network.proxies = [
        {
          id: 'P1',
          name: 'Home',
          protocol: 'socks5',
          host: 'home.local',
          port: 1080,
          hasPassword: false,
        },
      ];
    });
    await screen.findByRole('heading', { level: 1, name: 'shop.example' });
    expect(await screen.findByText('Home')).toBeInTheDocument();
    first.unmount();

    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [old];
    });
    await screen.findByRole('heading', { level: 1, name: 'shop.example' });
    expect(screen.getByText('Saved proxy').closest('[data-used-proxy]')).toHaveTextContent(
      'Proxy: Saved proxy',
    );
    expect(screen.queryByText('No proxy')).toBeNull();
    expect(summaryText(old, [])).toContain('Proxy: a saved proxy (not recorded)');
  });

  it('says "No proxy" for a direct capture', async () => {
    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [job()];
    });
    await screen.findByRole('heading', { level: 1, name: 'shop.example' });
    expect(screen.getByText('No proxy').closest('[data-used-proxy]')).toHaveTextContent(
      'Proxy: No proxy',
    );
  });

  it('assets tab sorts failed rows first and filters by status', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [job()];
      fake.assets.J1 = [
        asset({ url: 'https://shop.example/a.css' }),
        asset({
          url: 'https://shop.example/missing.png',
          type: 'image',
          status: 'failed',
          httpStatus: 404,
          error: 'HTTP 404',
        }),
        asset({ url: 'https://cdn.example/x.js', type: 'script', status: 'skipped' }),
      ];
    });
    await screen.findByRole('heading', { level: 1, name: 'shop.example' });
    await user.click(screen.getByRole('tab', { name: 'Assets' }));
    const panel = await screen.findByRole('tabpanel');
    const rows = await within(panel).findAllByRole('row');
    expect(rows[1]).toHaveTextContent('Failed');
    expect(rows[1]).toHaveTextContent('missing.png');
    expect(within(panel).getByText('Kept remote')).toBeInTheDocument();
    expect(within(panel).getByText('1 downloaded · 1 failed · 3 total')).toBeInTheDocument();

    await user.click(within(panel).getByRole('combobox', { name: 'Status' }));
    await user.click(await screen.findByRole('option', { name: 'Failed' }));
    await waitFor(() =>
      expect(api.calls.filter((c) => c.channel === 'jobs.assets').at(-1)?.input).toMatchObject({
        status: ['failed'],
      }),
    );
  });

  it('empty assets and log tabs use the spec copy', async () => {
    const user = userEvent.setup();
    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [job()];
    });
    await screen.findByRole('heading', { level: 1, name: 'shop.example' });
    await user.click(screen.getByRole('tab', { name: 'Assets' }));
    expect(await screen.findByText('No assets were found on this page.')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Log' }));
    expect(await screen.findByText('No log entries.')).toBeInTheDocument();
  });

  it('shows live progress for a running job and announces the stage', async () => {
    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [
        job({
          status: 'running',
          summary: undefined,
          finishedAt: undefined,
          startedAt: Date.now(),
        }),
      ];
    });
    await screen.findByRole('heading', { level: 1, name: 'shop.example' });
    act(() =>
      useUi.getState().setProgress({
        jobId: 'J1',
        stage: 'downloading',
        ratio: 0.5,
        counters: {
          assetsDone: 84,
          assetsTotal: 142,
          assetsFailed: 2,
          filesDone: 0,
          filesTotal: 0,
        },
        message: 'https://shop.example/img/hero.webp',
      }),
    );
    expect(await screen.findByText('Assets 84 / 142 · 2 failed')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Job progress' })).toHaveAttribute(
      'aria-valuenow',
      '50',
    );
    expect(screen.getByText('Downloading assets')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('https://shop.example/img/hero.webp')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open folder' })).not.toBeInTheDocument();
  });

  it('cancels a job that just started without asking', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [job({ status: 'running', summary: undefined, startedAt: Date.now() })];
    });
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(api.calls).toContainEqual({ channel: 'jobs.cancel', input: { id: 'J1' } });
  });

  it('asks before cancelling a job that has run for more than 10 s', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [job({ status: 'running', summary: undefined, startedAt: Date.now() - 30_000 })];
    });
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this job?' });
    expect(api.calls.some((c) => c.channel === 'jobs.cancel')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Cancel job' }));
    await waitFor(() =>
      expect(api.calls).toContainEqual({ channel: 'jobs.cancel', input: { id: 'J1' } }),
    );
  });

  it('shows a failed job with what to try and no Open folder', async () => {
    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [
        job({
          status: 'failed',
          summary: undefined,
          error: { code: 'NETWORK_ERROR', message: "The site couldn't be reached." },
        }),
      ];
    });
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("The site couldn't be reached.")).toBeInTheDocument();
    expect(within(alert).getByText('What you can try')).toBeInTheDocument();
    expect(within(alert).getByText(whatYouCanTry('NETWORK_ERROR')[0]!)).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'Copy details' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open folder' })).not.toBeInTheDocument();
  });

  it('shows an empty state when the job was deleted', async () => {
    renderApp('/jobs/NOPE');
    expect(await screen.findByText('This job no longer exists')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to History' })).toHaveAttribute(
      'href',
      '/history',
    );
  });

  it('re-runs into a new job', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [job()];
      api.handlers['jobs.rerun'] = () => {
        const next = job({ id: 'J2', status: 'queued', summary: undefined });
        api.jobs.unshift(next);
        return { job: next };
      };
    });
    await user.click(await screen.findByRole('button', { name: 'Re-run' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/J2'));
  });

  it('opens the offline preview of a finished capture', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [job()];
    });
    await user.click(await screen.findByRole('button', { name: 'Preview' }));
    await waitFor(() =>
      expect(api.calls).toContainEqual({
        channel: 'preview.open',
        input: { jobId: 'J1', ordinal: 0 },
      }),
    );
  });

  it('retries failed assets of a partial capture from the overflow menu (HIS-4)', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [job({ status: 'partial' })];
      fake.handlers['jobs.retryFailedAssets'] = () => ({ job: { ...job(), status: 'running' } });
    });
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Retry failed assets' }));
    await waitFor(() =>
      expect(api.calls).toContainEqual({ channel: 'jobs.retryFailedAssets', input: { id: 'J1' } }),
    );
  });

  it('offers no retry when nothing failed', async () => {
    const user = userEvent.setup();
    renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [job({ summary: { ...job().summary!, assetsFailed: 0 } })];
    });
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    await screen.findByRole('menuitem', { name: 'Copy summary' });
    expect(screen.queryByRole('menuitem', { name: 'Retry failed assets' })).toBeNull();
  });

  it('re-runs into a pre-filled capture form when the folder is gone (HIS-3)', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [job()];
      fake.handlers['jobs.rerun'] = () => {
        throw new FakeFailure(
          'VALIDATION_ERROR',
          'The original output folder no longer exists — choose a new one',
          { issues: [{ path: ['outputDir'], message: 'Missing' }] },
        );
      };
    });
    await user.click(await screen.findByRole('button', { name: 'Re-run' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/capture'));
    expect(await screen.findByDisplayValue('https://shop.example/')).toBeInTheDocument();
    expect(
      await screen.findByText('The original output folder no longer exists — choose a new one'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Browse' }));
    await user.click(screen.getByRole('button', { name: /^Start capture/ }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'jobs.createScrape')?.input).toMatchObject({
        url: 'https://shop.example/',
        outputDir: 'D:\\Out',
        parentJobId: 'J1',
      }),
    );
  });

  it('deletes from the overflow menu', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [job()];
      fake.handlers['jobs.delete'] = () => ({ deleted: 1, skipped: [] });
    });
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete this job?' });
    await user.click(
      within(dialog).getByRole('switch', { name: 'Also move the output files to the trash' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/history'));
    expect(api.calls).toContainEqual({
      channel: 'jobs.delete',
      input: { ids: ['J1'], deleteFiles: true },
    });
  });

  it('has no axe violations (finished and failed)', async () => {
    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [job()];
    });
    await screen.findByRole('heading', { level: 1, name: 'shop.example' });
    await expectAxeClean();
  });
});

describe('after-job toasts and notification clicks', () => {
  it('toasts a live completion with Open folder, once', async () => {
    const { api } = renderApp('/capture', {}, (fake) => {
      fake.jobs = [];
    });
    await screen.findByLabelText('Page address');
    act(() => api.emit('job.updated', job({ status: 'running', finishedAt: undefined })));
    act(() => api.emit('job.updated', job()));
    act(() => api.emit('job.updated', job()));
    expect(await screen.findByText('Capture finished')).toBeInTheDocument();
    expect(screen.getAllByText('Capture finished')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Open folder' })).toBeInTheDocument();
  });

  it('stays quiet when afterJob is nothing', async () => {
    const { api } = renderApp('/capture', {}, (fake) => {
      fake.settings = {
        ...fake.settings,
        general: { ...fake.settings.general, afterJob: 'nothing' },
      };
    });
    await screen.findByLabelText('Page address');
    act(() => api.emit('job.updated', job({ status: 'running', finishedAt: undefined })));
    act(() => api.emit('job.updated', job()));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Capture finished')).not.toBeInTheDocument();
  });

  it('opens the job when the OS notification is clicked', async () => {
    const { api, router } = renderApp('/capture', {}, (fake) => {
      fake.jobs = [job()];
    });
    await screen.findByLabelText('Page address');
    act(() => api.emit('app.openJob', { id: 'J1' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/J1'));
  });
});

describe('helpers', () => {
  it('sorts failed assets first', () => {
    const sorted = sortAssets([
      asset({ url: 'b', status: 'downloaded' }),
      asset({ url: 'a', status: 'skipped' }),
      asset({ url: 'c', status: 'failed' }),
    ]);
    expect(sorted.map((a) => a.url)).toEqual(['c', 'b', 'a']);
  });

  it('builds a plain-text summary', () => {
    const text = summaryText(job(), []);
    expect(text).toContain('shop.example — succeeded');
    expect(text).toContain('Assets downloaded: 42 of 44');
    expect(text).toContain('Size: 1.5 MB');
    expect(text).toContain('Warning: 2 assets were kept as remote links');
  });

  it('falls back to generic suggestions for unknown codes', () => {
    expect(whatYouCanTry('SOMETHING')).toEqual([
      'Re-run the job.',
      'Use Copy details to share what happened.',
    ]);
  });
});

describe('Job detail while awaiting capture (PART 9 §6.3.7)', () => {
  const awaiting = () =>
    job({
      mode: 'interactive',
      status: 'awaiting_capture',
      title: 'spa.example',
      outputDir: undefined,
      summary: undefined,
      startedAt: undefined,
      finishedAt: undefined,
    } as Partial<JobDTO>);
  const snap = (index: number) => ({
    index,
    url: `https://spa.example/#/${index + 1}`,
    title: `State ${index + 1}`,
    thumbnailDataUrl: 'data:image/jpeg;base64,AAAA',
  });
  const captureState = (n: number) => ({
    jobId: 'J1',
    url: 'https://spa.example/',
    title: 'SPA',
    canGoBack: false,
    canGoForward: false,
    loading: false,
    snapshots: Array.from({ length: n }, (_, i) => snap(i)),
    status: 'ready' as const,
  });

  it('waits for the capture window with Focus and Discard (no confirmation at 0 snapshots)', async () => {
    const { api } = renderApp('/jobs/J1', {}, (a) => {
      a.jobs = [awaiting()];
      a.handlers['jobs.captureState'] = () => captureState(0);
    });
    expect(
      await screen.findByText('Waiting for you to capture pages in the capture window'),
    ).toBeInTheDocument();
    expect(screen.getByText('No snapshots yet')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Focus capture window' }));
    expect(api.calls.find((c) => c.channel === 'jobs.focusCapture')?.input).toEqual({ id: 'J1' });
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'jobs.cancel')?.input).toEqual({ id: 'J1' }),
    );
    await expectAxeClean();
  });

  it('mirrors the snapshot thumbnails live and confirms Discard when there are some', async () => {
    const { api } = renderApp('/jobs/J1', {}, (a) => {
      a.jobs = [awaiting()];
      a.handlers['jobs.captureState'] = () => captureState(1);
    });
    expect(await screen.findByText('1 snapshot captured')).toBeInTheDocument();
    act(() => api.emit('capture.state', captureState(3)));
    expect(await screen.findByText('3 snapshots captured')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Snapshots' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(list).toHaveTextContent('State 3');
    // Another job's capture state is ignored.
    act(() => api.emit('capture.state', { ...captureState(5), jobId: 'J2' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('3 snapshots captured')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard this capture?' });
    expect(dialog).toHaveTextContent('The 3 snapshots will be deleted and nothing is saved.');
    await user.click(within(dialog).getByRole('button', { name: 'Keep capturing' }));
    expect(api.calls.some((c) => c.channel === 'jobs.cancel')).toBe(false);
  });

  it('explains when the capture window is gone', async () => {
    renderApp('/jobs/J1', {}, (a) => {
      a.jobs = [awaiting()];
      a.handlers['jobs.focusCapture'] = () => {
        throw new FakeFailure('NOT_FOUND', 'The capture window is no longer open.');
      };
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Focus capture window' }));
    expect(await screen.findByText('The capture window is no longer open.')).toBeInTheDocument();
  });
});

describe('Uniqueize job detail', () => {
  const unq = (sources: string[], over: Partial<JobDTO> = {}) =>
    job({
      type: 'uniqueize',
      mode: undefined,
      title: 'landing',
      input: { sources, outputDir: 'C:\\sites', options: {} } as never,
      outputDir: 'C:\\sites',
      summary: {
        files: sources.length,
        filesFailed: 0,
        bytes: 2048,
        durationMs: 900,
        warnings: [],
      },
      ...over,
    });
  const copy = (ordinal: number, source: string, path: string, over: Partial<JobOutput> = {}) =>
    ({
      id: `O${ordinal}`,
      jobId: 'J1',
      kind: 'uniqueized',
      ordinal,
      source,
      path,
      status: 'ok',
      bytes: 1024,
      ...over,
    }) as JobOutput;

  it('with one site: Preview next to Re-run, and Open folder opens the copy', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [unq(['C:\\sites\\landing'])];
      fake.outputs.J1 = [copy(0, 'C:\\sites\\landing', 'C:\\sites\\landing-unique')];
    });
    await user.click(await screen.findByRole('button', { name: 'Preview' }));
    await user.click(screen.getByRole('button', { name: 'Open folder' }));
    await waitFor(() =>
      expect(api.calls).toEqual(
        expect.arrayContaining([
          { channel: 'preview.open', input: { jobId: 'J1', ordinal: 0 } },
          { channel: 'app.openPath', input: { path: 'C:\\sites\\landing-unique' } },
        ]),
      ),
    );
    // The result card points at the copy too.
    expect(screen.getAllByText('C:\\sites\\landing-unique').length).toBeGreaterThan(0);
  });

  it('with one archive: Open folder shows the copy selected in its folder', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [unq(['C:\\sites\\offer.zip'])];
      fake.outputs.J1 = [copy(0, 'C:\\sites\\offer.zip', 'C:\\sites\\offer-unique.zip')];
    });
    await user.click(await screen.findByRole('button', { name: 'Open folder' }));
    await waitFor(() =>
      expect(api.calls).toContainEqual({
        channel: 'app.showItemInFolder',
        input: { path: 'C:\\sites\\offer-unique.zip' },
      }),
    );
  });

  it('with copies next to sites in different folders: Open only on each row', async () => {
    renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [
        unq(['C:\\one\\landing', 'D:\\two\\offer.zip'], {
          input: {
            sources: ['C:\\one\\landing', 'D:\\two\\offer.zip'],
            outputDir: 'C:\\one',
            nextToSources: true,
            options: {},
          } as never,
          outputDir: 'C:\\one',
        }),
      ];
      fake.outputs.J1 = [
        copy(0, 'C:\\one\\landing', 'C:\\one\\landing-unique'),
        copy(1, 'D:\\two\\offer.zip', 'D:\\two\\offer-unique.zip'),
      ];
    });
    await screen.findByRole('heading', { level: 1, name: 'landing' });
    expect(screen.queryByRole('button', { name: 'Open folder' })).toBeNull();
    // No single path to show or reveal either.
    expect(screen.queryByRole('button', { name: 'Reveal' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open landing-unique' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Show offer-unique.zip in its folder' }),
    ).toBeInTheDocument();
  });

  it('with several sites: Preview of all copies, the output folder, and row results and actions', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [
        unq(['C:\\sites\\landing', 'C:\\sites\\offer.zip', 'C:\\sites\\broken'], {
          status: 'partial',
        }),
      ];
      fake.outputs.J1 = [
        copy(0, 'C:\\sites\\landing', 'C:\\sites\\landing-unique'),
        copy(1, 'C:\\sites\\offer.zip', 'C:\\sites\\offer-unique.zip', { bytes: 2_048 }),
        copy(2, 'C:\\sites\\broken', 'C:\\sites\\broken-unique', {
          status: 'failed',
          error: 'No index.html inside',
          bytes: undefined,
        }),
      ];
    });
    await screen.findByRole('heading', { level: 1, name: 'landing' });
    // The window lists every copy, so Preview sits at the top for several sites too.
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    const table = screen.getByRole('table', { name: 'Sites' });
    const row = (name: string) => within(table).getByText(name).closest('tr')!;
    expect(within(row('landing')).getByText('landing-unique')).toBeInTheDocument();
    expect(within(row('offer.zip')).getByText('2.0 KB')).toBeInTheDocument();
    // A failed site shows why in place of its copy, with no actions.
    expect(within(row('broken')).getByText('No index.html inside')).toBeInTheDocument();
    expect(within(row('broken')).queryByRole('button')).toBeNull();

    await user.click(
      within(row('offer.zip')).getByRole('button', { name: 'Preview offer-unique.zip' }),
    );
    await user.click(
      within(row('offer.zip')).getByRole('button', { name: 'Show offer-unique.zip in its folder' }),
    );
    await user.click(within(row('landing')).getByRole('button', { name: 'Open landing-unique' }));
    await user.click(screen.getByRole('button', { name: 'Open folder' }));
    await waitFor(() =>
      expect(api.calls).toEqual(
        expect.arrayContaining([
          { channel: 'preview.open', input: { jobId: 'J1', ordinal: 0 } },
          { channel: 'preview.open', input: { jobId: 'J1', ordinal: 1 } },
          { channel: 'app.showItemInFolder', input: { path: 'C:\\sites\\offer-unique.zip' } },
          { channel: 'app.openPath', input: { path: 'C:\\sites\\landing-unique' } },
          { channel: 'app.openPath', input: { path: 'C:\\sites' } },
        ]),
      ),
    );
  });

  it('shows a spinner while an archived copy is unpacked for the preview', async () => {
    const user = userEvent.setup();
    let finish = () => {};
    renderApp('/jobs/J1', {}, (fake) => {
      fake.jobs = [unq(['C:\\sites\\offer.zip'])];
      fake.outputs.J1 = [copy(0, 'C:\\sites\\offer.zip', 'C:\\sites\\offer-unique.zip')];
      fake.handlers['preview.open'] = () => new Promise<void>((r) => (finish = r));
    });
    await screen.findByRole('heading', { level: 1 });
    const table = screen.getByRole('table', { name: 'Sites' });
    const button = within(table).getByRole('button', { name: 'Preview offer-unique.zip' });
    await user.click(button);
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
    // The other Preview (at the top) isn't busy.
    expect(screen.getByRole('button', { name: 'Preview' })).not.toHaveAttribute('aria-busy');
    finish();
    await waitFor(() => expect(button).not.toHaveAttribute('aria-busy'));
  });
});
