import { DEFAULT_UNIQUEIZE_OPTIONS, type JobDTO } from '@scrapper/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  partitionNew,
  rowStatus,
  splitPath,
  uniqueName,
  type FileRow,
} from '../../src/renderer/features/uniqueize/files';
import type { FakeApi } from './fake-api';
import { expectAxeClean, renderApp } from './render-app';

const MESSAGES: Record<string, string> = {
  extension: 'Only .html, .htm and .php files are supported',
  missing: 'File not found',
  'too-large': 'File is larger than 50 MB',
};

/** A `validate.htmlFiles` fake: `.txt` → extension, `gone` → missing, `huge` → too-large. */
function validator(api: FakeApi) {
  api.handlers['validate.htmlFiles'] = (input) => ({
    results: (input as { paths: string[] }).paths.map((path) => {
      const reason = path.endsWith('.txt')
        ? 'extension'
        : path.includes('gone')
          ? 'missing'
          : path.includes('huge')
            ? 'too-large'
            : null;
      return reason
        ? { path, ok: false, reason, error: MESSAGES[reason] }
        : { path, ok: true, size: 2048 };
    }),
  });
  api.handlers['jobs.createUniqueize'] = (input) => {
    const job = {
      id: 'U1',
      type: 'uniqueize',
      status: 'queued',
      title: 'files',
      input,
      options: {},
      createdAt: Date.now(),
    } as unknown as JobDTO;
    api.jobs.unshift(job);
    return { job };
  };
}

function drop(paths: string[]) {
  const files = paths.map((p) => Object.assign(new File(['x'], p.split('\\').pop()!), { path: p }));
  fireEvent.drop(screen.getByTestId('drop-zone'), { dataTransfer: { files, types: ['Files'] } });
}

async function ready() {
  await screen.findByRole('heading', { level: 1, name: 'Uniqueize' });
  await screen.findByRole('switch', { name: 'Salted class names' });
}

function createCall(api: FakeApi) {
  return api.calls.find((c) => c.channel === 'jobs.createUniqueize')?.input as
    | { files: string[]; outputDir: string; options: { transforms: Record<string, boolean> } }
    | undefined;
}

describe('Uniqueize screen', () => {
  it('shows the empty state with transforms from settings', async () => {
    renderApp('/uniqueize', {}, validator);
    await ready();
    expect(screen.getByText('Create distinct copies of HTML pages')).toBeInTheDocument();
    expect(screen.getByText(/Drop .html, .htm or .php files here or/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Uniqueize files/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Overwrite' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText('landing-unique.html')).toBeInTheDocument();
    for (const g of ['Structure', 'Assets', 'Style', 'Content', 'Links']) {
      expect(screen.getByRole('region', { name: g })).toBeInTheDocument();
    }
    expect(screen.queryByRole('region', { name: 'Experimental' })).not.toBeInTheDocument();
    await expectAxeClean();
  });

  it('validates dropped files, follows the first folder and submits only ready ones', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/uniqueize', {}, validator);
    await ready();
    drop(['C:\\site\\a.html', 'C:\\site\\b.php', 'C:\\site\\notes.txt']);
    const table = await screen.findByRole('table', { name: 'Files' });
    await screen.findByText('2 of 3 files ready');
    const bad = within(table).getByText('notes.txt').closest('tr')!;
    expect(within(bad).getByText('Not HTML')).toBeInTheDocument();
    expect(within(bad).getByText(MESSAGES.extension!)).toBeInTheDocument();
    expect(within(table).getAllByText('Ready')).toHaveLength(2);
    expect(screen.getByLabelText('Save to')).toHaveValue('C:\\site');
    expect(screen.getByText('a-unique.html')).toBeInTheDocument();

    await user.click(screen.getByRole('switch', { name: /Look-alike characters/ }));
    await user.click(screen.getByRole('button', { name: /Uniqueize 2 files/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/U1'));
    const sent = createCall(api)!;
    expect(sent.files).toEqual(['C:\\site\\a.html', 'C:\\site\\b.php']);
    expect(sent.outputDir).toBe('C:\\site');
    expect(sent.options.transforms.homoglyphs).toBe(true);
    expect(sent.options.transforms.textRewrite).toBe(false);
  });

  it('tags a repeated file as Duplicate and drops it after 3 s', async () => {
    renderApp('/uniqueize', {}, validator);
    await ready();
    drop(['C:\\site\\a.html']);
    await screen.findByText('1 of 1 file ready');
    drop(['c:\\SITE\\A.html']);
    expect(await screen.findByText('Duplicate')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Duplicate')).not.toBeInTheDocument(), {
      timeout: 4500,
    });
    expect(screen.getAllByRole('row')).toHaveLength(2);
  });

  it('removes invalid rows, single rows and everything', async () => {
    const user = userEvent.setup();
    renderApp('/uniqueize', {}, validator);
    await ready();
    drop(['C:\\a.html', 'C:\\gone.html', 'C:\\huge.html', 'C:\\b.html']);
    await screen.findByText('2 of 4 files ready');
    expect(screen.getByText('Missing')).toBeInTheDocument();
    expect(screen.getByText('Too large')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove invalid (2)' }));
    expect(await screen.findByText('2 of 2 files ready')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove a.html' }));
    expect(await screen.findByText('1 of 1 file ready')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.queryByRole('table', { name: 'Files' })).not.toBeInTheDocument();
  });

  it('browse picks files; a chosen folder sticks; a bad folder is flagged', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/uniqueize', {}, (a) => {
      validator(a);
      a.handlers['dialog.pickHtmlFiles'] = () => ({ paths: ['E:\\x\\one.htm'] });
    });
    await ready();
    await user.click(screen.getByRole('button', { name: 'browse' }));
    await screen.findByText('1 of 1 file ready');
    const dir = screen.getByLabelText('Save to');
    expect(dir).toHaveValue('E:\\x');
    await user.clear(dir);
    await user.type(dir, 'D:\\readonly');
    drop(['F:\\y\\two.html']);
    await screen.findByText('2 of 2 files ready');
    expect(dir).toHaveValue('D:\\readonly');
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByText("Scrapper can't write to this folder")).toBeInTheDocument();
    expect(dir).toHaveFocus();
    expect(createCall(api)).toBeUndefined();
  });

  it('shows the Experimental group only when text rewrite is enabled', async () => {
    renderApp('/uniqueize', {}, (api) => {
      validator(api);
      api.settings = {
        ...api.settings,
        experimental: {
          textRewrite: { ...api.settings.experimental.textRewrite, enabled: true },
        },
      };
    });
    await ready();
    expect(
      screen.getByRole('switch', { name: 'Rewrite text with external service' }),
    ).toBeInTheDocument();
  });

  it('applies a preset and offers to save one', async () => {
    const user = userEvent.setup();
    renderApp('/uniqueize', {}, (api) => {
      validator(api);
      api.presets = [
        {
          id: 'P1',
          type: 'uniqueize',
          name: 'Light',
          isStart: false,
          builtIn: false,
          createdAt: 0,
          updatedAt: 0,
          options: {
            transforms: {
              ...DEFAULT_UNIQUEIZE_OPTIONS.transforms,
              classSalt: false,
              replaceLinks: true,
            },
            linkPlaceholder: '#go',
            onCollision: 'suffix',
          },
        },
      ];
    });
    await ready();
    await user.click(screen.getByRole('button', { name: /Preset: Default/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Light' }));
    expect(screen.getByRole('switch', { name: 'Salted class names' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Add number' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByDisplayValue('#go')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Preset: Light/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Save as preset…' }));
    expect(await screen.findByRole('dialog', { name: 'Save as preset' })).toBeInTheDocument();
  });

  it('pre-fills from a capture with a banner (HIS-5)', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/uniqueize?from=J1', {}, (a) => {
      validator(a);
      a.handlers['jobs.uniqueizeOutput'] = () => ({
        files: ['C:\\out\\shop\\index.html'],
        outputDir: 'C:\\out\\shop',
        title: 'shop.example',
      });
    });
    await ready();
    expect(await screen.findByRole('status')).toHaveTextContent('Files from capture shop.example');
    await screen.findByText('1 of 1 file ready');
    expect(screen.getByLabelText('Save to')).toHaveValue('C:\\out\\shop');
    await user.click(screen.getByRole('button', { name: /Uniqueize 1 file/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/U1'));
    expect(createCall(api)).toMatchObject({ parentJobId: 'J1' });
  });

  it('job detail offers "Uniqueize output" for finished captures', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [
        {
          id: 'J1',
          type: 'scrape',
          mode: 'static',
          status: 'partial',
          title: 'shop.example',
          input: {} as never,
          options: {},
          outputDir: 'C:\\out\\shop',
          createdAt: 0,
          finishedAt: 1,
          summary: { durationMs: 1, warnings: [] },
        } as unknown as JobDTO,
      ];
    });
    await user.click(await screen.findByRole('button', { name: 'Uniqueize output' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/uniqueize'));
    expect(router.state.location.search).toEqual({ from: 'J1' });
    await act(async () => {});
  });
});

describe('uniqueize file helpers', () => {
  it('splits paths and keeps roots', () => {
    expect(splitPath('C:\\a\\b.html')).toEqual({ name: 'b.html', folder: 'C:\\a' });
    expect(splitPath('C:\\b.html')).toEqual({ name: 'b.html', folder: 'C:\\' });
    expect(splitPath('/b.html')).toEqual({ name: 'b.html', folder: '/' });
    expect(splitPath('b.html')).toEqual({ name: 'b.html', folder: '' });
  });

  it('names outputs like the engine', () => {
    expect(uniqueName('landing.HTML')).toBe('landing-unique.HTML');
    expect(uniqueName('a.b.php')).toBe('a.b-unique.php');
    expect(uniqueName('README')).toBe('README-unique');
  });

  it('partitions new and repeated paths per platform', () => {
    const rows: FileRow[] = [
      { id: 'C:\\A.html', path: 'C:\\A.html', name: 'A.html', folder: 'C:\\', state: 'ok' },
    ];
    expect(partitionNew(rows, ['c:\\a.html', 'C:\\b.html', 'C:\\B.html'], 'win32')).toEqual({
      fresh: ['C:\\b.html'],
      duplicates: ['c:\\a.html', 'C:\\B.html'],
    });
    expect(partitionNew(rows, ['c:\\a.html'], 'linux').fresh).toEqual(['c:\\a.html']);
  });

  it('maps reasons to status pills', () => {
    const row = (over: Partial<FileRow>): FileRow => ({
      id: 'x',
      path: 'x',
      name: 'x',
      folder: '',
      state: 'invalid',
      ...over,
    });
    expect(rowStatus(row({ state: 'checking' }))).toBeNull();
    expect(rowStatus(row({ state: 'ok' }))?.label).toBe('Ready');
    expect(rowStatus(row({ reason: 'binary' }))?.label).toBe('Not HTML');
    expect(rowStatus(row({ reason: 'missing' }))).toEqual({ label: 'Missing', tone: 'danger' });
  });
});
