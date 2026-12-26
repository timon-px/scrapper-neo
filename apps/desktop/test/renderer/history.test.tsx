import type { JobDTO, JobStatus, JobType } from '@scrapper/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { dateFrom, resultText } from '../../src/renderer/features/history/HistoryScreen';
import type { FakeApi } from './fake-api';
import { expectAxeClean, renderApp } from './render-app';

function job(id: string, type: JobType, status: JobStatus, over: Partial<JobDTO> = {}): JobDTO {
  return {
    id,
    type,
    mode: type === 'scrape' ? 'static' : undefined,
    status,
    title: `${id.toLowerCase()}.example`,
    input:
      type === 'scrape'
        ? { url: `https://${id.toLowerCase()}.example/`, mode: 'static', outputDir: 'D:\\Out' }
        : { files: ['D:\\in\\a.html'], outputDir: 'D:\\Out' },
    options: {},
    createdAt: Date.now() - 60_000,
    outputDir: `D:\\Out\\${id}`,
    ...over,
  } as JobDTO;
}

/** jobs.list with search (q) and the same filters main applies. */
function listing(api: FakeApi) {
  api.handlers['jobs.list'] = (input) => {
    const f = input as { q?: string; status?: string[]; type?: string };
    const items = api.jobs.filter(
      (j) =>
        (!f.q || j.title.includes(f.q)) &&
        (!f.type || j.type === f.type) &&
        (!f.status || f.status.includes(j.status)),
    );
    return { items, total: items.length };
  };
}

const seed = (api: FakeApi) => {
  api.jobs = [
    job('A1', 'scrape', 'succeeded', {
      summary: { durationMs: 1200, pages: 1, assetsDownloaded: 10, assetsTotal: 10, warnings: [] },
    }),
    job('B2', 'scrape', 'partial', {
      summary: {
        durationMs: 900,
        pages: 1,
        assetsDownloaded: 8,
        assetsFailed: 2,
        assetsTotal: 10,
        warnings: [],
      },
    }),
    job('C3', 'uniqueize', 'failed'),
  ];
  listing(api);
};

describe('History (HIS)', () => {
  it('lists jobs and searches and filters through main', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/history', {}, seed);
    const table = await screen.findByRole('table', { name: 'Jobs' });
    expect(within(table).getAllByRole('row')).toHaveLength(4);
    expect(screen.getByText('3 jobs')).toBeInTheDocument();
    await expectAxeClean();

    await user.type(screen.getByRole('textbox', { name: 'Search' }), 'b2');
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2));
    expect(api.calls.filter((c) => c.channel === 'jobs.list').at(-1)!.input).toMatchObject({
      q: 'b2',
    });
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(4));

    // Type and date are single choices; status takes several.
    await user.click(screen.getByRole('button', { name: 'Type' }));
    expect(await screen.findByRole('menuitemradio', { name: 'All types' })).toBeChecked();
    expect(screen.getByRole('menuitemradio', { name: 'Uniqueize' })).not.toBeChecked();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Date' }));
    expect(await screen.findAllByRole('menuitemradio')).not.toHaveLength(0);
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Status' }));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Failed' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(2));
    expect(within(table).getByText('c3.example')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(within(table).getAllByRole('row')).toHaveLength(4));
  });

  it('shows the proxy of a capture that went through one, and nothing for a direct one', async () => {
    renderApp('/history', {}, (api) => {
      seed(api);
      api.jobs[0] = {
        ...api.jobs[0]!,
        proxy: { name: '', protocol: 'socks5', host: 'home.local', port: 1080 },
      };
    });
    const rows = await screen.findAllByRole('row', { name: /.example$/ });
    expect(within(rows[0]!).getAllByText('home.local:1080').length).toBeGreaterThan(0);
    expect(rows[0]!.querySelectorAll('[data-used-proxy]')[0]).toHaveTextContent(
      'Proxy: home.local:1080',
    );
    expect(rows[1]!.querySelector('[data-used-proxy]')).toBeNull();
  });

  it('shows a filtered empty state', async () => {
    const user = userEvent.setup();
    renderApp('/history', {}, seed);
    await screen.findByRole('table', { name: 'Jobs' });
    await user.type(screen.getByRole('textbox', { name: 'Search' }), 'zzz');
    expect(await screen.findByText('No jobs match these filters')).toBeInTheDocument();
  });

  it('shows the first-run empty state', async () => {
    renderApp('/history', {}, listing);
    expect(await screen.findByText('No jobs yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New capture' })).toBeInTheDocument();
  });

  it('opens a row with Enter and re-runs from the row actions', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/history', {}, (a) => {
      seed(a);
      a.handlers['jobs.rerun'] = () => ({ job: job('D4', 'scrape', 'queued') });
    });
    const row = await screen.findByRole('row', { name: 'a1.example' });
    row.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/A1'));
    router.history.back();
    await user.click(await screen.findByRole('button', { name: 'Re-run b2.example' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/D4'));
    expect(api.calls.find((c) => c.channel === 'jobs.rerun')!.input).toEqual({ id: 'B2' });
  });

  it('selects with Space and shift-click, then deletes with files to the trash', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/history', {}, (a) => {
      seed(a);
      a.handlers['jobs.delete'] = (input) => {
        const ids = (input as { ids: string[] }).ids;
        a.jobs = a.jobs.filter((j) => !ids.includes(j.id));
        return { deleted: ids.length, skipped: [] };
      };
    });
    const first = await screen.findByRole('row', { name: 'a1.example' });
    first.focus();
    await user.keyboard(' ');
    await user.keyboard('{Shift>}');
    await user.click(screen.getByRole('row', { name: 'c3.example' }));
    await user.keyboard('{/Shift}');
    expect(screen.getByText('3 selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete 3 jobs from history?' });
    await user.click(
      within(dialog).getByRole('switch', { name: 'Also move output files to the trash' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'jobs.delete')!.input).toEqual({
        ids: ['A1', 'B2', 'C3'],
        deleteFiles: true,
      }),
    );
    expect(await screen.findByText('No jobs yet')).toBeInTheDocument();
  });

  it('formats results and date filters', () => {
    expect(
      resultText(
        job('X', 'scrape', 'partial', {
          summary: {
            durationMs: 1,
            pages: 2,
            assetsDownloaded: 8,
            assetsFailed: 2,
            assetsTotal: 10,
            warnings: [],
          },
        }),
      ),
    ).toEqual({ made: '2 pages · 8 assets', failed: '2 failed' });
    expect(
      resultText(
        job('Y', 'uniqueize', 'succeeded', { summary: { durationMs: 1, files: 3, warnings: [] } }),
      ),
    ).toEqual({ made: '3 sites' });
    expect(resultText(job('Z', 'scrape', 'running'))).toEqual({ made: '—' });
    const now = new Date(2026, 11, 21, 15, 30);
    expect(dateFrom('any', now)).toBeUndefined();
    expect(dateFrom('today', now)).toBe(new Date(2026, 11, 21).getTime());
    expect(dateFrom('7d', now)).toBe(new Date(2026, 11, 15).getTime());
    expect(dateFrom('30d', now)).toBe(new Date(2026, 10, 22).getTime());
  });
});
