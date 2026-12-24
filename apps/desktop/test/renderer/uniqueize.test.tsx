import { DEFAULT_UNIQUEIZE_OPTIONS, type JobDTO, type SiteCheck } from '@scrapper/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  advancedErrors,
  uniqueizeOptionsError,
} from '../../src/renderer/features/uniqueize/ChangeFields';
import {
  applyCheck,
  contentsText,
  partitionNew,
  planNames,
  rowStatus,
  splitPath,
  uniqueName,
  type SiteRow,
} from '../../src/renderer/features/uniqueize/sites';
import type { FakeApi } from './fake-api';
import { expectAxeClean, renderApp } from './render-app';

/**
 * A `validate.sites` fake: `.zip` → archive, `.txt` → unsupported, `.rar` → not-zip,
 * `empty` → no index.html, `gone` → missing; a path inside another listed one is nested.
 */
function validator(api: FakeApi) {
  api.handlers['validate.sites'] = (input) => {
    const paths = (input as { paths: string[] }).paths;
    return {
      results: paths.map((path): SiteCheck => {
        const kind = path.endsWith('.zip') ? 'zip' : 'folder';
        if (path.endsWith('.txt'))
          return {
            path,
            ok: false,
            reason: 'unsupported',
            error: 'Choose a folder or a .zip archive',
          };
        if (path.endsWith('.rar'))
          return { path, ok: false, reason: 'not-zip', error: 'Only .zip archives are supported' };
        if (path.includes('gone'))
          return { path, ok: false, reason: 'missing', error: "This folder or file doesn't exist" };
        if (path.includes('empty'))
          return {
            path,
            ok: false,
            kind,
            reason: 'no-index',
            error: 'No index.html inside',
            files: 3,
            pages: 0,
            size: 10,
          };
        if (paths.some((o) => o !== path && path.toLowerCase().startsWith(`${o.toLowerCase()}\\`)))
          return {
            path,
            ok: false,
            kind,
            reason: 'nested',
            error: 'Inside another site in the list',
          };
        return { path, ok: true, kind, files: 12, pages: 2, size: 4096 };
      }),
    };
  };
  api.handlers['jobs.createUniqueize'] = (input) => {
    const job = {
      id: 'U1',
      type: 'uniqueize',
      status: 'queued',
      title: 'sites',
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
  await screen.findByRole('switch', { name: 'Colour micro-shift' });
}

function createCall(api: FakeApi) {
  return api.calls.find((c) => c.channel === 'jobs.createUniqueize')?.input as
    | {
        sources: string[];
        outputDir: string;
        options: typeof DEFAULT_UNIQUEIZE_OPTIONS;
        parentJobId?: string;
        nextToSources?: boolean;
      }
    | undefined;
}

describe('Uniqueize screen', () => {
  it('explains what it takes and what every run does', async () => {
    renderApp('/uniqueize', {}, validator);
    await ready();
    expect(screen.getByText('Make distinct copies of whole sites')).toBeInTheDocument();
    expect(screen.getByText('Drop site folders or .zip archives here')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add folders' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add archives' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Uniqueize sites/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Replace it' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText('landing-unique')).toBeInTheDocument();
    expect(screen.getByText('offer-unique.zip')).toBeInTheDocument();
    expect(
      screen.getByText('The original folders and archives are never changed.'),
    ).toBeInTheDocument();
    const always = screen.getByRole('region', { name: 'Every run' });
    for (const t of ['Marks each page', 'Renames folders and media', 'Keeps the original']) {
      expect(within(always).getByText(t)).toBeInTheDocument();
    }
    expect(screen.getByRole('switch', { name: 'Colour micro-shift' })).toBeChecked();
    expect(screen.getByRole('switch', { name: /Look-alike characters/ })).not.toBeChecked();
    // Advanced starts collapsed, with the defaults.
    const toggle = screen.getByRole('button', { name: /Advanced/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('Defaults');
    expect(screen.queryByLabelText('Excluded folders')).not.toBeInTheDocument();
    await expectAxeClean();
  });

  it('checks dropped folders and archives, follows the first site and submits only ready ones', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/uniqueize', {}, validator);
    await ready();
    drop([
      'C:\\sites\\landing',
      'C:\\sites\\offer.zip',
      'C:\\sites\\notes.txt',
      'C:\\sites\\empty',
    ]);
    const table = await screen.findByRole('table', { name: 'Sites' });
    await screen.findByText('2 of 4 sites ready');
    const row = (name: string) => within(table).getByText(name).closest('tr')!;
    expect(within(row('landing')).getByText('Ready')).toBeInTheDocument();
    expect(within(row('landing')).getByText('2 pages · 12 files')).toBeInTheDocument();
    expect(within(row('offer.zip')).getByText(', archive')).toBeInTheDocument();
    expect(within(row('notes.txt')).getByText('Not a site')).toBeInTheDocument();
    expect(within(row('empty')).getByText('No index.html')).toBeInTheDocument();
    // The full reason is read out with the row and shown on the badge's tooltip.
    expect(within(row('empty')).getByText(/No index.html inside/)).toHaveClass('sr-only');
    // Nothing was chosen, so the field stays empty; the hint names the sites' folder.
    expect(screen.getByLabelText('Save to')).toHaveValue('');
    expect(screen.getByLabelText('Save to')).toHaveAccessibleDescription(
      'Each copy is saved next to its site, in C:\\sites',
    );
    // Each ready site shows the name its copy gets; invalid ones have none.
    expect(within(row('landing')).getByText('landing-unique')).toBeInTheDocument();
    expect(within(row('offer.zip')).getByText('offer-unique.zip')).toBeInTheDocument();
    expect(within(row('empty')).queryByRole('button', { name: /Rename/ })).toBeNull();

    await user.click(screen.getByRole('switch', { name: /Look-alike characters/ }));
    await user.click(screen.getByRole('radio', { name: 'Add a number' }));
    await user.click(screen.getByRole('button', { name: /^Uniqueize 2 sites/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/U1'));
    const sent = createCall(api)!;
    expect(sent.sources).toEqual(['C:\\sites\\landing', 'C:\\sites\\offer.zip']);
    expect(sent.outputDir).toBe('C:\\sites');
    expect(sent.options).toEqual({
      ...DEFAULT_UNIQUEIZE_OPTIONS,
      transforms: { colorJitter: true, homoglyphs: true },
      onCollision: 'suffix',
    });
    expect(sent).not.toHaveProperty('outputNames');
    expect(sent.nextToSources).toBe(true);
  });

  it('renames copies in place, checks the names and sends only the chosen ones', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/uniqueize', {}, validator);
    await ready();
    drop(['C:\\sites\\landing', 'C:\\other\\landing', 'C:\\sites\\offer.zip']);
    await screen.findByText('3 of 3 sites ready');
    const table = screen.getByRole('table', { name: 'Sites' });
    // Sites in two folders: each copy goes next to its own site, so both keep the plain name.
    expect(within(table).getAllByText('landing-unique')).toHaveLength(2);
    expect(screen.getByLabelText('Save to')).toHaveValue('');
    expect(
      screen.getByText('The sites are in 2 folders: each copy is saved next to its own site.'),
    ).toBeInTheDocument();
    // One chosen folder: the same default name twice gets a number, like the engine does.
    await user.click(screen.getByRole('button', { name: 'Browse' }));
    expect(await screen.findByText('landing-unique-2')).toBeInTheDocument();
    expect(
      screen.getByText('Every copy goes here. Clear the field to save each copy next to its site.'),
    ).toBeInTheDocument();

    // Enter saves; an archive keeps its .zip.
    await user.click(screen.getByRole('button', { name: /Rename the copy of offer\.zip/ }));
    const input = screen.getByRole('textbox', { name: 'Name of the copy of offer.zip' });
    expect(input).toHaveFocus();
    expect(input).toHaveValue('offer-unique');
    await user.clear(input);
    await user.type(input, 'promo{Enter}');
    expect(within(table).getByText('promo.zip')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Rename the copy of offer\.zip, now promo\.zip/ }),
    ).toHaveFocus();

    // Escape cancels.
    await user.click(screen.getByRole('button', { name: /now landing-unique-2/ }));
    await user.type(screen.getByRole('textbox', { name: /Name of the copy/ }), 'xyz{Escape}');
    expect(within(table).getByText('landing-unique-2')).toBeInTheDocument();

    // A name the system can't take is flagged as you type and blocks the run once saved.
    await user.click(screen.getByRole('button', { name: /now landing-unique$/ }));
    const first = screen.getByRole('textbox', { name: /Name of the copy/ });
    await user.clear(first);
    await user.type(first, 'a/b');
    expect(screen.getByText('A name can\'t contain < > : " / \\ | ? or *')).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.getByText('1 name to fix under Save as')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Uniqueize 3 sites/ })).toBeDisabled();

    // Clearing Save to puts copies next to their sites again, where taking the name of a listed
    // site is refused too; the reset button brings the default back.
    await user.clear(screen.getByLabelText('Save to'));
    await user.click(screen.getByRole('button', { name: /now a\/b/ }));
    const again = screen.getByRole('textbox', { name: /Name of the copy/ });
    await user.clear(again);
    await user.type(again, 'offer.zip{Enter}');
    expect(screen.getByText('A site in the list has this name')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Browse' }));
    await screen.findByText(/^Every copy goes here/);
    await user.click(screen.getByRole('button', { name: /now offer\.zip/ }));
    await user.clear(screen.getByRole('textbox', { name: /Name of the copy/ }));
    await user.type(screen.getByRole('textbox', { name: /Name of the copy/ }), 'spring{Enter}');
    await user.click(screen.getAllByRole('button', { name: /Use the default name/ })[0]!);
    expect(within(table).getAllByText(/^landing-unique/)).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /now landing-unique$/ }));
    await user.clear(screen.getByRole('textbox', { name: /Name of the copy/ }));
    await user.type(
      screen.getByRole('textbox', { name: /Name of the copy/ }),
      'spring sale{Enter}',
    );

    await user.click(screen.getByRole('button', { name: /^Uniqueize 3 sites/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/U1'));
    expect(createCall(api)).toMatchObject({
      outputDir: 'D:\\Out',
      outputNames: { 'C:\\sites\\landing': 'spring sale', 'C:\\sites\\offer.zip': 'promo' },
    });
    expect(createCall(api)).not.toHaveProperty('nextToSources');
  });

  it('warns when a chosen name exists and asks before replacing it', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/uniqueize', {}, validator);
    await ready();
    drop(['C:\\sites\\landing']);
    await screen.findByText('1 of 1 site ready');
    await user.click(screen.getByRole('button', { name: /Rename the copy of landing/ }));
    await user.clear(screen.getByRole('textbox', { name: /Name of the copy/ }));
    await user.type(screen.getByRole('textbox', { name: /Name of the copy/ }), 'taken{Enter}');
    expect(await screen.findByText('Exists — will be replaced')).toBeInTheDocument();

    // Starting asks first; Cancel (focused) keeps the folder and starts nothing.
    await user.click(screen.getByRole('button', { name: /^Uniqueize 1 site/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Replace an existing item?' });
    expect(within(dialog).getByText(/They are deleted, not moved/)).toBeInTheDocument();
    expect(within(dialog).getByRole('list', { name: 'Items to replace' })).toHaveTextContent(
      'taken',
    );
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.calls.some((c) => c.channel === 'jobs.createUniqueize')).toBe(false);

    // With "Add a number" nothing is replaced, so there's no question.
    await user.click(screen.getByRole('radio', { name: 'Add a number' }));
    expect(screen.getByText('Exists — a number is added')).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Replace it' }));

    await user.click(screen.getByRole('button', { name: /^Uniqueize 1 site/ }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace' }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/U1'));
    expect(createCall(api)).toMatchObject({ outputNames: { 'C:\\sites\\landing': 'taken' } });
  });

  it('flags a site inside another listed folder, and clears it when that folder goes', async () => {
    const user = userEvent.setup();
    renderApp('/uniqueize', {}, validator);
    await ready();
    drop(['C:\\sites\\all\\one']);
    await screen.findByText('1 of 1 site ready');
    drop(['C:\\sites\\all']);
    expect(await screen.findByText('Nested')).toBeInTheDocument();
    await screen.findByText('1 of 2 sites ready');
    await user.click(screen.getByRole('button', { name: 'Remove all' }));
    await screen.findByText('1 of 1 site ready');
    expect(screen.queryByText('Nested')).not.toBeInTheDocument();
  });

  it('tags a repeated site as Duplicate and drops it after 3 s', async () => {
    renderApp('/uniqueize', {}, validator);
    await ready();
    drop(['C:\\sites\\landing']);
    await screen.findByText('1 of 1 site ready');
    drop(['c:\\SITES\\Landing']);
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
    drop(['C:\\a', 'C:\\gone', 'C:\\x.rar', 'C:\\b.zip']);
    await screen.findByText('2 of 4 sites ready');
    expect(screen.getByText('Missing')).toBeInTheDocument();
    expect(screen.getByText('Not a .zip')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove invalid (2)' }));
    expect(await screen.findByText('2 of 2 sites ready')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove a' }));
    expect(await screen.findByText('1 of 1 site ready')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.queryByRole('table', { name: 'Sites' })).not.toBeInTheDocument();
  });

  it('adds folders and archives from the pickers; a chosen folder sticks; a bad one is flagged', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/uniqueize', {}, (a) => {
      validator(a);
      a.handlers['dialog.pickSites'] = (input) => ({
        paths:
          (input as { kind: string }).kind === 'folders'
            ? ['E:\\x\\one', 'E:\\x\\two']
            : ['E:\\x\\three.zip'],
      });
    });
    await ready();
    await user.click(screen.getByRole('button', { name: 'Add folders' }));
    await screen.findByText('2 of 2 sites ready');
    await user.click(screen.getByRole('button', { name: 'Add archives' }));
    await screen.findByText('3 of 3 sites ready');
    expect(api.calls.filter((c) => c.channel === 'dialog.pickSites').map((c) => c.input)).toEqual([
      { kind: 'folders' },
      { kind: 'archives', defaultPath: 'E:\\x' },
    ]);
    const dir = screen.getByLabelText('Save to');
    expect(dir).toHaveValue('');
    await user.clear(dir);
    await user.type(dir, 'D:\\readonly');
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(await screen.findByText("Scrapper can't write to this folder")).toBeInTheDocument();
    expect(dir).toHaveFocus();
    expect(createCall(api)).toBeUndefined();
  });

  it('edits the advanced settings and blocks the run while they are invalid', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/uniqueize', {}, validator);
    await ready();
    drop(['C:\\sites\\landing']);
    await screen.findByText('1 of 1 site ready');
    await user.click(screen.getByRole('button', { name: /Advanced/ }));
    const excluded = screen.getByLabelText('Excluded folders');
    expect(excluded).toHaveValue('send');
    await user.type(excluded, ', api/v1, ');
    const types = screen.getByLabelText('File types to rename');
    await user.type(types, ', css');
    expect(
      screen.getByText('Pages, styles and scripts are never renamed. Remove css.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Uniqueize 1 site/ })).toBeDisabled();
    await user.type(types, '{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}');
    const chance = screen.getByLabelText('Extra attribute chance');
    await user.clear(chance);
    await user.type(chance, '150');
    expect(screen.getByText('Enter a whole number from 0 to 100')).toBeInTheDocument();
    await user.clear(chance);
    await user.type(chance, '45');
    expect(screen.getByRole('button', { name: /Advanced/ })).toHaveTextContent('Changed');
    await user.click(screen.getByRole('button', { name: /^Uniqueize 1 site/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/U1'));
    expect(createCall(api)!.options.advanced).toEqual({
      ...DEFAULT_UNIQUEIZE_OPTIONS.advanced,
      excludedFolders: ['send', 'api/v1'],
      randomAttrProbability: 0.45,
    });
  });

  it('resets the advanced settings to their defaults', async () => {
    const user = userEvent.setup();
    renderApp('/uniqueize', {}, validator);
    await ready();
    await user.click(screen.getByRole('button', { name: /Advanced/ }));
    await user.clear(screen.getByLabelText('Never rename'));
    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(screen.getByLabelText('Never rename')).toHaveValue('favicon.ico');
    expect(screen.queryByRole('button', { name: 'Reset to defaults' })).not.toBeInTheDocument();
  });

  it('applies a preset and offers to save one', async () => {
    const user = userEvent.setup();
    renderApp('/uniqueize', {}, (api) => {
      validator(api);
      api.presets = [
        {
          id: 'P1',
          type: 'uniqueize',
          name: 'Plain',
          isStart: false,
          builtIn: false,
          createdAt: 0,
          updatedAt: 0,
          options: {
            ...DEFAULT_UNIQUEIZE_OPTIONS,
            transforms: { colorJitter: false, homoglyphs: true },
            onCollision: 'suffix',
            advanced: { ...DEFAULT_UNIQUEIZE_OPTIONS.advanced, excludedFolders: ['form'] },
          },
        },
      ];
    });
    await ready();
    await user.click(screen.getByRole('button', { name: /Preset: Default/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Plain' }));
    expect(screen.getByRole('switch', { name: 'Colour micro-shift' })).not.toBeChecked();
    expect(screen.getByRole('switch', { name: /Look-alike characters/ })).toBeChecked();
    // What happens to an earlier result is a setting: the preset's old value doesn't change it.
    expect(screen.getByRole('radio', { name: 'Replace it' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await user.click(screen.getByRole('radio', { name: 'Add a number' }));
    expect(screen.getByRole('button', { name: 'Preset: Plain' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Advanced/ }));
    expect(screen.getByLabelText('Excluded folders')).toHaveValue('form');
    await user.click(screen.getByRole('button', { name: /Preset: Plain/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Save as preset…' }));
    expect(await screen.findByRole('dialog', { name: 'Save as preset' })).toBeInTheDocument();
  });

  it('starts with the saved choice for an earlier result, whatever the start preset says', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/uniqueize', {}, (a) => {
      validator(a);
      a.settings.uniqueize.onCollision = 'suffix';
    });
    await ready();
    expect(screen.getByRole('radio', { name: 'Add a number' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Preset: Default' })).toBeInTheDocument();
    drop(['C:\\sites\\landing']);
    await screen.findByText('1 of 1 site ready');
    await user.click(screen.getByRole('button', { name: /^Uniqueize 1 site/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/U1'));
    // The job records it, and still counts as made with the Default preset.
    expect(createCall(api)).toMatchObject({ options: { onCollision: 'suffix' } });
    expect(api.calls.find((c) => c.channel === 'jobs.createUniqueize')?.input).toHaveProperty(
      'presetId',
    );
  });

  it('pre-fills a capture folder with a banner and saves next to it (HIS-5)', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/uniqueize?from=J1', {}, (a) => {
      validator(a);
      a.handlers['jobs.uniqueizeOutput'] = () => ({
        sources: ['C:\\out\\shop'],
        outputDir: 'C:\\out',
        title: 'shop.example',
      });
    });
    await ready();
    expect(await screen.findByRole('status')).toHaveTextContent('Site from capture shop.example');
    await screen.findByText('1 of 1 site ready');
    expect(screen.getByLabelText('Save to')).toHaveValue('C:\\out');
    await user.click(screen.getByRole('button', { name: /^Uniqueize 1 site/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/U1'));
    expect(createCall(api)).toMatchObject({ sources: ['C:\\out\\shop'], parentJobId: 'J1' });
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

  it('re-runs copies saved next to their sites and says which sites moved (HIS-3)', async () => {
    renderApp('/uniqueize?rerun=U8', {}, (api) => {
      validator(api);
      api.jobs = [
        {
          id: 'U8',
          type: 'uniqueize',
          status: 'succeeded',
          title: '2 sites',
          input: {
            sources: ['C:\\s\\landing', 'C:\\gone\\offer.zip'],
            outputDir: 'C:\\s',
            nextToSources: true,
            options: DEFAULT_UNIQUEIZE_OPTIONS,
          },
          options: DEFAULT_UNIQUEIZE_OPTIONS,
          outputDir: 'C:\\s',
          createdAt: 0,
          finishedAt: 1,
          summary: { durationMs: 1, warnings: [], files: 2, filesFailed: 0 },
        } as unknown as JobDTO,
      ];
    });
    await ready();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'A site of this job was moved or deleted. Remove it, or add it again from its new place.',
    );
    // No folder was chosen for that job, so there's nothing to say about one.
    expect(screen.getByLabelText('Save to')).toHaveValue('');
    expect(screen.queryByText(/original output folder/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Remove invalid/ }));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('lists each site of a uniqueize job with its copy', async () => {
    renderApp('/jobs/U9', {}, (api) => {
      api.jobs = [
        {
          id: 'U9',
          type: 'uniqueize',
          status: 'partial',
          title: '2 sites',
          input: {
            sources: ['C:\\s\\landing', 'C:\\s\\php-only'],
            outputDir: 'C:\\s',
            options: DEFAULT_UNIQUEIZE_OPTIONS,
          },
          options: DEFAULT_UNIQUEIZE_OPTIONS,
          outputDir: 'C:\\s',
          createdAt: 0,
          finishedAt: 1,
          summary: { durationMs: 1, warnings: [], files: 1, filesFailed: 1 },
        } as unknown as JobDTO,
      ];
      api.outputs = {
        U9: [
          {
            id: 'o1',
            jobId: 'U9',
            kind: 'uniqueized',
            ordinal: 0,
            path: 'C:\\s\\landing-unique',
            source: 'C:\\s\\landing',
            status: 'ok',
          },
          {
            id: 'o2',
            jobId: 'U9',
            kind: 'uniqueized',
            ordinal: 1,
            path: 'C:\\s\\php-only-unique',
            source: 'C:\\s\\php-only',
            status: 'failed',
            error: 'No index.html found, so nothing was changed',
          },
        ],
      };
    });
    const tab = await screen.findByRole('tab', { name: /Sites/ });
    expect(tab).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Unique copy' })).toBeInTheDocument();
    expect(screen.getByText('No index.html found, so nothing was changed')).toBeInTheDocument();
  });
});

describe('uniqueize site helpers', () => {
  it('splits paths and keeps roots', () => {
    expect(splitPath('C:\\a\\landing')).toEqual({ name: 'landing', folder: 'C:\\a' });
    expect(splitPath('C:\\a\\landing\\')).toEqual({ name: 'landing', folder: 'C:\\a' });
    expect(splitPath('C:\\b.zip')).toEqual({ name: 'b.zip', folder: 'C:\\' });
    expect(splitPath('/site')).toEqual({ name: 'site', folder: '/' });
    expect(splitPath('site')).toEqual({ name: 'site', folder: '' });
  });

  it('names copies like the engine', () => {
    expect(uniqueName('landing', 'folder')).toBe('landing-unique');
    expect(uniqueName('offer.ZIP', 'zip')).toBe('offer-unique.ZIP');
    // Never stripped: a result processed again can't take another result's name.
    expect(uniqueName('landing-unique-3', 'folder')).toBe('landing-unique-3-unique');
    expect(uniqueName('site.v2', 'folder')).toBe('site.v2-unique');
  });

  it('plans result names like the engine and flags unusable chosen ones', () => {
    const site = (id: string, over: Partial<SiteRow> = {}): SiteRow => ({
      id,
      path: id,
      ...splitPath(id),
      kind: id.endsWith('.zip') ? 'zip' : 'folder',
      state: 'ok',
      ...over,
    });
    const rows = [
      site('C:\\s\\a'),
      site('C:\\t\\a'),
      site('C:\\s\\b', { customName: 'A-UNIQUE' }),
      site('C:\\s\\c.zip', { customName: 'x' }),
      site('C:\\s\\d', { customName: 'x.zip' }),
      site('C:\\s\\e', { customName: 'a' }),
      site('C:\\s\\f', { customName: 'con' }),
      site('C:\\s\\gone', { state: 'invalid' }),
    ];
    const plan = planNames(rows, 'C:\\s', 'win32');
    expect(plan.get('C:\\s\\c.zip')?.path).toBe('C:\\s\\x.zip');
    expect(planNames([site('C:\\t\\a')], null, 'win32').get('C:\\t\\a')?.path).toBe(
      'C:\\t\\a-unique',
    );
    const names = Object.fromEntries([...plan].map(([id, { path: _path, ...rest }]) => [id, rest]));
    expect(names).toEqual({
      'C:\\s\\a': { name: 'a-unique-2' },
      'C:\\t\\a': { name: 'a-unique-3' },
      'C:\\s\\b': { name: 'A-UNIQUE' },
      'C:\\s\\c.zip': { name: 'x.zip', error: 'Another site is saved under this name' },
      'C:\\s\\d': { name: 'x.zip', error: 'Another site is saved under this name' },
      'C:\\s\\e': { name: 'a', error: 'A site in the list has this name' },
      'C:\\s\\f': { name: 'con', error: 'Windows reserves this name' },
    });
    // Case matters where the disk cares about it.
    expect(
      planNames([site('/s/a'), site('/s/b', { customName: 'A-unique' })], '/s', 'linux').get(
        '/s/a',
      ),
    ).toEqual({ name: 'a-unique', path: '/s/a-unique' });
  });

  it('partitions new and repeated paths per platform', () => {
    const rows: SiteRow[] = [
      { id: 'C:\\A', path: 'C:\\A', name: 'A', folder: 'C:\\', kind: 'folder', state: 'ok' },
    ];
    expect(partitionNew(rows, ['c:\\a', 'C:\\b', 'C:\\B'], 'win32')).toEqual({
      fresh: ['C:\\b'],
      duplicates: ['c:\\a', 'C:\\B'],
    });
    expect(partitionNew(rows, ['c:\\a'], 'linux').fresh).toEqual(['c:\\a']);
  });

  it('maps checks to rows and status pills', () => {
    const row: SiteRow = {
      id: 'x',
      path: 'x',
      name: 'x',
      folder: '',
      kind: 'folder',
      state: 'checking',
    };
    expect(rowStatus(row)).toBeNull();
    const ok = applyCheck(row, { path: 'x', ok: true, kind: 'zip', files: 1, pages: 1, size: 5 });
    expect(ok).toMatchObject({ state: 'ok', kind: 'zip', size: 5 });
    expect(contentsText(ok)).toBe('1 page · 1 file');
    expect(rowStatus(ok)).toEqual({ label: 'Ready', tone: 'success' });
    const bad = applyCheck(row, { path: 'x', ok: false, reason: 'damaged', error: 'Damaged!' });
    expect(rowStatus(bad)).toEqual({ label: 'Damaged', tone: 'danger' });
    expect(bad.error).toBe('Damaged!');
    expect(rowStatus(applyCheck(row, { path: 'x', ok: false, reason: 'link' }))).toEqual({
      label: 'Has links',
      tone: 'warning',
    });
    expect(applyCheck(row, { path: 'x', ok: false, reason: 'duplicate' }).state).toBe('duplicate');
  });

  it('validates the advanced lists like the server', () => {
    const a = DEFAULT_UNIQUEIZE_OPTIONS.advanced;
    expect(advancedErrors(a)).toEqual({});
    expect(advancedErrors({ ...a, renameFileExtensions: ['png', '.JS', 'html'] })).toEqual({
      renameFileExtensions: 'Pages, styles and scripts are never renamed. Remove js, html.',
    });
    expect(advancedErrors({ ...a, excludedFolders: Array(51).fill('x') }).excludedFolders).toBe(
      'Enter at most 50 items',
    );
    expect(
      uniqueizeOptionsError({
        ...DEFAULT_UNIQUEIZE_OPTIONS,
        advanced: { ...a, keepFilenames: ['x'.repeat(201)] },
      }),
    ).toBe('Each item can be 200 characters at most');
  });
});
