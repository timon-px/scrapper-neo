import {
  DEFAULT_SCRAPE_OPTIONS,
  DEFAULT_UNIQUEIZE_OPTIONS,
  type FilterRule,
  type Preset,
} from '@scrapper/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { setIn, toPatch } from '../../src/renderer/features/settings/draft';
import { endpointError } from '../../src/renderer/features/settings/sections/Experimental';
import { FakeFailure, type FakeApi } from './fake-api';
import { expectAxeClean, renderApp } from './render-app';

const updates = (api: FakeApi) =>
  api.calls.filter((c) => c.channel === 'settings.update').map((c) => c.input);

async function section(name: string) {
  return screen.findByRole('heading', { level: 2, name });
}

describe('Settings (SET)', () => {
  it('auto-saves a valid change once and shows Saved; invalid values stay unsaved', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/general');
    await section('General');
    const jobs = await screen.findByRole('textbox', { name: 'Jobs at the same time' });
    await user.clear(jobs);
    await user.type(jobs, '9');
    expect(await screen.findByText('Enter a whole number from 1 to 4')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 500));
    expect(updates(api)).toEqual([]);
    await user.clear(jobs);
    await user.type(jobs, '3');
    await waitFor(() => expect(updates(api)).toHaveLength(1));
    expect(updates(api)[0]).toMatchObject({ section: 'general', patch: { maxConcurrentJobs: 3 } });
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    await expectAxeClean();
  });

  it('flags a missing default folder without saving it', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/general');
    const folder = await screen.findByRole('textbox', { name: 'Default output folder' });
    await user.clear(folder);
    await user.type(folder, 'D:\\missing');
    expect(await screen.findByText("This folder doesn't exist")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 500));
    expect(updates(api)).toEqual([]);
  });

  it('saves a default folder that does not exist yet but can be created', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/general');
    const folder = await screen.findByRole('textbox', { name: 'Default output folder' });
    await user.clear(folder);
    await user.type(folder, 'D:\\new-folder');
    await waitFor(() =>
      expect(updates(api).at(-1)).toMatchObject({
        section: 'general',
        patch: { defaultOutputDir: 'D:\\new-folder' },
      }),
    );
    expect(screen.queryByText("This folder doesn't exist")).not.toBeInTheDocument();
  });

  it('navigates between sections with the side nav', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/settings/general');
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
    await user.click(within(nav).getByRole('link', { name: 'Connection' }));
    await section('Connection');
    expect(router.state.location.pathname).toBe('/settings/network');
    expect(within(nav).getByRole('link', { name: 'Connection' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('adds a proxy from a proxy string; the password is sent once and never shown', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/proxies');
    await section('Proxies');
    expect(
      screen.getByText(
        'No proxies yet, so captures go direct. Add one, or import a list or a CSV export.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add proxy' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add proxy' });
    const source = within(dialog).getByRole('textbox', { name: 'Proxy string' });
    // An unrecognised string is reported when the field is left.
    await user.type(source, 'not a proxy');
    await user.tab();
    expect(within(dialog).getByText('A proxy string has no spaces')).toBeInTheDocument();
    await user.clear(source);
    await user.click(source);
    await user.paste('socks5://alice:s3cret@proxy.local:1080');
    expect(within(dialog).queryByText('A proxy string has no spaces')).toBeNull();
    expect(within(dialog).getByRole('textbox', { name: 'Host' })).toHaveValue('proxy.local');
    expect(within(dialog).getByRole('textbox', { name: 'Port' })).toHaveValue('1080');
    expect(within(dialog).getByRole('textbox', { name: 'Username' })).toHaveValue('alice');
    expect(within(dialog).getByRole('combobox', { name: 'Protocol' })).toHaveTextContent('SOCKS5');
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Office');
    await expectAxeClean();
    await user.click(within(dialog).getByRole('button', { name: 'Add proxy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.calls.find((c) => c.channel === 'proxies.create')!.input).toEqual({
      name: 'Office',
      protocol: 'socks5',
      host: 'proxy.local',
      port: 1080,
      username: 'alice',
      password: 's3cret',
    });
    const list = await screen.findByRole('list', { name: 'Saved proxies' });
    expect(within(list).getByText('Office')).toBeInTheDocument();
    expect(within(list).getByText('socks5://proxy.local:1080 · alice')).toBeInTheDocument();
    expect(within(list).getByText('Default')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Default proxy' })).toHaveTextContent('Office');
    expect(screen.queryByDisplayValue('s3cret')).toBeNull();
    await expectAxeClean();
  });

  it('validates the host and port before saving', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/proxies');
    await section('Proxies');
    await user.click(screen.getByRole('button', { name: 'Add proxy' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add proxy' });
    expect(within(dialog).getByRole('button', { name: 'Test connection' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Add proxy' }));
    expect(within(dialog).getByText('Enter the proxy host')).toBeInTheDocument();
    expect(within(dialog).getByText('Enter a whole number from 1 to 65535')).toBeInTheDocument();
    expect(api.calls.some((c) => c.channel === 'proxies.create')).toBe(false);
    await user.type(within(dialog).getByRole('textbox', { name: 'Host' }), 'proxy.local');
    await user.type(within(dialog).getByRole('textbox', { name: 'Port' }), '3128');
    await user.click(within(dialog).getByRole('button', { name: 'Add proxy' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'proxies.create')?.input).toEqual({
        name: '',
        protocol: 'http',
        host: 'proxy.local',
        port: 3128,
      }),
    );
    const list = await screen.findByRole('list', { name: 'Saved proxies' });
    expect(within(list).getByText('proxy.local:3128')).toBeInTheDocument();
  });

  it('edits a proxy: an empty password keeps the saved one, Remove clears it', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = [
        {
          id: 'p1',
          name: 'Office',
          protocol: 'http',
          host: 'proxy.local',
          port: 3128,
          username: 'alice',
          hasPassword: true,
        },
      ];
    });
    await section('Proxies');
    await user.click(screen.getByRole('button', { name: 'Edit Office' }));
    let dialog = await screen.findByRole('dialog', { name: 'Edit proxy' });
    const port = within(dialog).getByRole('textbox', { name: 'Port' });
    await user.clear(port);
    await user.type(port, '8080');
    await user.click(within(dialog).getByRole('button', { name: 'Save proxy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.calls.filter((c) => c.channel === 'proxies.update').at(-1)!.input).toEqual({
      id: 'p1',
      name: 'Office',
      protocol: 'http',
      host: 'proxy.local',
      port: 8080,
      username: 'alice',
    });

    await user.click(screen.getByRole('button', { name: 'Edit Office' }));
    dialog = await screen.findByRole('dialog', { name: 'Edit proxy' });
    await user.click(within(dialog).getByRole('button', { name: 'remove it' }));
    expect(within(dialog).getByText(/The saved password is removed/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save proxy' }));
    await waitFor(() =>
      expect(api.calls.filter((c) => c.channel === 'proxies.update').at(-1)!.input).toMatchObject({
        id: 'p1',
        password: null,
      }),
    );
  });

  it('tests saved proxies and unsaved fields, and shows the result', async () => {
    const user = userEvent.setup();
    let answer: () => unknown = () => ({ latencyMs: 42, status: 200 });
    const { api } = renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = [
        {
          id: 'p1',
          name: '',
          protocol: 'http',
          host: 'proxy.local',
          port: 3128,
          hasPassword: true,
        },
      ];
      a.handlers['proxies.test'] = () => answer();
    });
    await section('Proxies');
    await user.click(screen.getByRole('button', { name: 'Test proxy.local:3128' }));
    // Only an icon and the latency; the sentence is on hover and copied on click.
    const ok = await screen.findByRole('button', {
      name: 'Connected through the proxy in 42 ms. Copy the test result',
    });
    expect(ok).toHaveTextContent(/^42 ms$/);
    expect(api.calls.find((c) => c.channel === 'proxies.test')!.input).toEqual({ id: 'p1' });
    answer = () => {
      throw new FakeFailure('NETWORK_ERROR', 'The proxy rejected the username or password.');
    };
    await user.click(screen.getByRole('button', { name: 'Test proxy.local:3128' }));
    const failed = await screen.findByRole('button', {
      name: 'The test failed: The proxy rejected the username or password. Copy the test result',
    });
    expect(failed).toHaveTextContent(/^$/);
    expect(
      screen.getByText('Where it exits is unknown: the last check failed.'),
    ).toBeInTheDocument();
    await user.click(failed);
    expect(await navigator.clipboard.readText()).toBe(
      'proxy.local:3128: The test failed: The proxy rejected the username or password.',
    );
    expect(await screen.findByText('Test result copied')).toBeInTheDocument();

    // In the dialog the test uses the fields as typed, with the saved password of the proxy.
    answer = () => ({ latencyMs: 7, status: 200 });
    await user.click(screen.getByRole('button', { name: 'Edit proxy.local:3128' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit proxy' });
    const port = within(dialog).getByRole('textbox', { name: 'Port' });
    await user.clear(port);
    await user.type(port, '9000');
    await user.click(within(dialog).getByRole('button', { name: 'Test connection' }));
    expect(
      await within(dialog).findByRole('button', {
        name: 'Connected through the proxy in 7 ms. Copy the test result',
      }),
    ).toBeInTheDocument();
    expect(api.calls.filter((c) => c.channel === 'proxies.test').at(-1)!.input).toEqual({
      id: 'p1',
      draft: { name: '', protocol: 'http', host: 'proxy.local', port: 9000 },
    });
  });

  it('changes the default proxy and deletes a proxy after confirming', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = [
        { id: 'p1', name: 'One', protocol: 'http', host: 'a.local', port: 1, hasPassword: false },
        { id: 'p2', name: 'Two', protocol: 'http', host: 'b.local', port: 2, hasPassword: false },
      ];
      a.settings.network.defaultProxyId = 'p1';
    });
    await section('Proxies');
    await user.click(screen.getByRole('button', { name: 'More actions for Two' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Set as default' }));
    await waitFor(() =>
      expect(updates(api).at(-1)).toEqual({
        section: 'network',
        patch: { defaultProxyId: 'p2' },
      }),
    );
    expect(screen.getByRole('combobox', { name: 'Default proxy' })).toHaveTextContent('Two');

    await user.click(screen.getByRole('button', { name: 'More actions for Two' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this proxy?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'proxies.delete')?.input).toEqual({ id: 'p2' }),
    );
    const list = screen.getByRole('list', { name: 'Saved proxies' });
    await waitFor(() => expect(within(list).queryByText('Two')).toBeNull());
    expect(screen.getByRole('combobox', { name: 'Default proxy' })).toHaveTextContent('No proxy');
  });

  it('imports an Octo Browser CSV file with a preview; change-IP links are ignored', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = [
        { id: 'p1', name: '', protocol: 'http', host: 'old.local', port: 1, hasPassword: false },
      ];
    });
    await section('Proxies');
    await user.click(screen.getByRole('button', { name: 'Import list…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import proxies' });
    const csv = [
      'name,proxy_url,change_ip_url',
      'US 1,socks5://alice:pw1@1.2.3.4:1080,https://rotate.example/x',
      'Again,http://old.local:1,',
      'Bad,ftp://x:21,',
    ].join('\n');
    await user.upload(
      within(dialog).getByLabelText('Proxy list file'),
      new File([csv], 'octo.csv', { type: 'text/csv' }),
    );
    const preview = await within(dialog).findByRole('region', { name: 'Import preview' });
    expect(preview).toHaveTextContent(
      'Recognised: Table with a proxy column (CSV, e.g. Octo Browser). Ignored columns: change_ip_url.',
    );
    expect(within(preview).getByRole('status')).toHaveTextContent(
      '1 proxy found · 1 duplicate left out · 1 line skipped',
    );
    const list = within(preview).getByRole('list', { name: 'Proxies to import' });
    expect(list).toHaveTextContent('Line 2US 1 · socks5://1.2.3.4:1080 · alice');
    expect(within(list).getByLabelText('With password')).toBeInTheDocument();
    expect(preview).not.toHaveTextContent('pw1');
    await expectAxeClean();
    await user.click(within(dialog).getByRole('button', { name: 'Import 1 proxy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.calls.find((c) => c.channel === 'proxies.import')!.input).toEqual({
      proxies: [
        {
          name: 'US 1',
          protocol: 'socks5',
          host: '1.2.3.4',
          port: 1080,
          username: 'alice',
          password: 'pw1',
        },
      ],
    });
    expect(await screen.findByRole('list', { name: 'Saved proxies' })).toHaveTextContent('US 1');
  });

  it('imports a pasted list or the clipboard, and drops the text when closed', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/proxies');
    await section('Proxies');
    await user.click(screen.getByRole('button', { name: 'Import list…' }));
    let dialog = await screen.findByRole('dialog', { name: 'Import proxies' });
    const box = within(dialog).getByRole('textbox', { name: 'Proxies' });
    expect(within(dialog).getByRole('button', { name: 'Import' })).toBeDisabled();
    await user.click(box);
    await user.paste('a.local:1\nb.local:2:u:p\nnope');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      '2 proxies found · 1 line skipped',
    );
    await user.click(within(dialog).getByText('Skipped lines'));
    expect(
      within(dialog).getByText('Line 3: Add the port after the host, like host:8080'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(api.calls.some((c) => c.channel === 'proxies.import')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Import list…' }));
    dialog = await screen.findByRole('dialog', { name: 'Import proxies' });
    expect(within(dialog).getByRole('textbox', { name: 'Proxies' })).toHaveValue('');
    await navigator.clipboard.writeText('socks5://c.local:3');
    await user.click(within(dialog).getByRole('button', { name: 'Paste from clipboard' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('textbox', { name: 'Proxies' })).toHaveValue(
        'socks5://c.local:3',
      ),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Import 1 proxy' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'proxies.import')?.input).toEqual({
        proxies: [{ name: '', protocol: 'socks5', host: 'c.local', port: 3 }],
      }),
    );
  });

  it('refuses an import that would pass 200 proxies', async () => {
    const user = userEvent.setup();
    renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = Array.from({ length: 199 }, (_, i) => ({
        id: `p${i}`,
        name: '',
        protocol: 'http' as const,
        host: `h${i}.local`,
        port: 1,
        hasPassword: false,
      }));
    });
    await section('Proxies');
    await user.click(screen.getByRole('button', { name: 'Import list…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import proxies' });
    await user.click(within(dialog).getByRole('textbox', { name: 'Proxies' }));
    await user.paste('x.local:1\ny.local:2');
    expect(
      within(dialog).getByText('Only 1 more proxy fit (up to 200). Remove some lines.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Import 2 proxies' })).toBeDisabled();
  });

  it('shows the saved proxy as a string when editing; Copy goes through main', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = [
        {
          id: 'p1',
          name: 'Office',
          protocol: 'socks5',
          host: 'proxy.local',
          port: 1080,
          username: 'al ice',
          hasPassword: true,
        },
      ];
      a.handlers['proxies.copy'] = () => ({ withPassword: true });
    });
    await section('Proxies');
    await user.click(screen.getByRole('button', { name: 'Edit Office' }));
    const dialog = await screen.findByRole('dialog', { name: 'Edit proxy' });
    const source = within(dialog).getByRole('textbox', { name: 'Proxy string' });
    // The saved password is never in the renderer, so the string has none.
    expect(source).toHaveValue('socks5://al%20ice@proxy.local:1080');
    await user.click(within(dialog).getByRole('button', { name: 'Copy proxy string' }));
    expect(await screen.findByText('Proxy string copied')).toBeInTheDocument();
    expect(screen.getByText('It includes the password.')).toBeInTheDocument();
    expect(api.calls.find((c) => c.channel === 'proxies.copy')!.input).toEqual({
      id: 'p1',
      draft: {
        name: 'Office',
        protocol: 'socks5',
        host: 'proxy.local',
        port: 1080,
        username: 'al ice',
      },
    });
    // Editing the address fields rewrites the string; the password hint stays in place.
    const port = within(dialog).getByRole('textbox', { name: 'Port' });
    await user.clear(port);
    expect(source).toHaveValue('');
    expect(within(dialog).getByRole('button', { name: 'Copy proxy string' })).toBeDisabled();
    await user.type(port, '1081');
    expect(source).toHaveValue('socks5://al%20ice@proxy.local:1081');
    const username = within(dialog).getByRole('textbox', { name: 'Username' });
    await user.clear(username);
    expect(source).toHaveValue('socks5://proxy.local:1081');
    expect(
      within(dialog).getByText('Without a username, the saved password is removed when you save.'),
    ).toBeInTheDocument();
    await user.type(username, 'bob');
    expect(within(dialog).getByText(/Saved. Leave empty to keep it/)).toBeInTheDocument();
  });

  it('Settings → Capture: the built-in Default is read-only; duplicating it makes a preset to start with', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/capture');
    await section('Capture');
    expect(screen.getByRole('radiogroup', { name: 'Mode' })).toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Capture presets' });
    expect(within(list).getByText('Built-in')).toBeInTheDocument();
    expect(within(list).getByText('New captures')).toBeInTheDocument();
    expect(within(list).getByText('Strips trackers · Keeps links')).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: 'Edit Default' })).toBeNull();

    // View: every option is shown, none can be changed.
    await user.click(within(list).getByRole('button', { name: 'View Default' }));
    let drawer = await screen.findByRole('dialog', { name: '“Default” preset' });
    expect(
      within(drawer).getByRole('switch', { name: 'Strip trackers and SEO meta' }),
    ).toBeDisabled();
    expect(within(drawer).queryByRole('textbox', { name: 'Name' })).toBeNull();
    // Focus starts on the drawer, not its Close button (whose tooltip would eat the first Esc).
    expect(drawer).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(within(list).getByRole('button', { name: 'View Default' }));
    drawer = await screen.findByRole('dialog', { name: '“Default” preset' });
    await user.click(within(drawer).getByRole('button', { name: 'Duplicate' }));

    drawer = await screen.findByRole('dialog', { name: 'New preset' });
    const name = within(drawer).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('My preset');
    await user.click(within(drawer).getByRole('switch', { name: 'Strip trackers and SEO meta' }));
    // A hidden placeholder field never blocks saving: turning it off resets a bad value.
    const replace = within(drawer).getByRole('switch', { name: 'Replace links with placeholder' });
    await user.click(replace);
    await user.clear(within(drawer).getByRole('textbox', { name: 'Link placeholder' }));
    expect(
      within(drawer).getByText('Enter a placeholder of 1 to 200 characters'),
    ).toBeInTheDocument();
    await user.click(replace);
    expect(within(drawer).queryByRole('textbox', { name: 'Link placeholder' })).toBeNull();
    // The built-in name is taken.
    await user.clear(name);
    await user.type(name, 'Default');
    await user.click(within(drawer).getByRole('button', { name: 'Create preset' }));
    expect(
      await within(drawer).findByText('A preset with this name already exists'),
    ).toBeInTheDocument();
    await user.clear(name);
    await user.type(name, 'Landing');
    await user.click(within(drawer).getByRole('button', { name: 'Create preset' }));
    expect(await within(list).findByText('Landing')).toBeInTheDocument();
    expect(within(list).getByText('Keeps trackers · Keeps links')).toBeInTheDocument();
    expect(api.calls.filter((c) => c.channel === 'presets.create').at(-1)!.input).toEqual({
      type: 'scrape',
      name: 'Landing',
      options: { ...DEFAULT_SCRAPE_OPTIONS, stripTrackers: false },
    });

    // New captures start with it, until Default is chosen again.
    await user.click(screen.getByRole('combobox', { name: 'Preset' }));
    await user.click(await screen.findByRole('option', { name: 'Landing' }));
    await waitFor(() =>
      expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent('New captures'),
    );
    expect(api.calls.filter((c) => c.channel === 'presets.update').at(-1)!.input).toEqual({
      id: 'P1',
      isStart: true,
    });
    await user.click(within(list).getByRole('button', { name: 'More actions for Default' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Use for new captures' }));
    await waitFor(() =>
      expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('New captures'),
    );
    expect(await screen.findByRole('combobox', { name: 'Preset' })).toHaveTextContent('Default');
  });
  it('shows where each proxy exits, and checks a proxy after it is added or edited', async () => {
    const user = userEvent.setup();
    let fail = false;
    const { api } = renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = [
        {
          id: 'p1',
          name: 'Office',
          protocol: 'http',
          host: 'proxy.local',
          port: 3128,
          hasPassword: false,
          location: {
            country: 'DE',
            region: 'Hesse',
            city: 'Frankfurt am Main',
            ip: '203.0.113.7',
            checkedAt: '2026-12-22T10:00:00.000Z',
          },
        },
      ];
      a.handlers['proxies.test'] = (raw: unknown) => {
        if (fail) throw new FakeFailure('NETWORK_ERROR', "Couldn't connect to the proxy.");
        const input = raw as { id?: string };
        const p = a.settings.network.proxies.find((x) => x.id === input.id);
        if (p) p.location = { country: 'US', checkedAt: '2026-12-22T11:00:00.000Z' };
        return { latencyMs: 12, status: 200, location: p?.location };
      };
    });
    await section('Proxies');
    const list = screen.getByRole('list', { name: 'Saved proxies' });
    // Only the country code; the full place is on hover (and read to screen readers).
    expect(within(list).getByText('DE')).toBeInTheDocument();
    expect(within(list).getByText(/^Frankfurt am Main, Hesse, Germany/)).toHaveClass('sr-only');
    expect(within(list).queryByText('Hesse, Germany')).toBeNull();
    expect(list.querySelector('img[data-country="DE"]')).not.toBeNull();
    expect(within(list).getByText(/exit IP 203.0.113.7/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add proxy' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add proxy' });
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Proxy string' }),
      'h.example:8080',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Add proxy' }));
    await waitFor(() => expect(within(list).getByText('US')).toBeInTheDocument());
    expect(api.calls.filter((c) => c.channel === 'proxies.test').at(-1)!.input).toEqual({
      id: 'proxy-2',
    });
    const rows = within(list).getAllByRole('listitem');
    expect(
      within(rows[1]!).getByRole('button', {
        name: 'Connected through the proxy in 12 ms. Copy the test result',
      }),
    ).toBeInTheDocument();

    // An edit that breaks the proxy: the check after saving shows the failure, not "not checked".
    fail = true;
    await user.click(screen.getByRole('button', { name: 'Edit Office' }));
    const edit = await screen.findByRole('dialog', { name: 'Edit proxy' });
    const port = within(edit).getByRole('textbox', { name: 'Port' });
    await user.clear(port);
    await user.type(port, '9');
    await user.click(within(edit).getByRole('button', { name: 'Save proxy' }));
    expect(
      await within(rows[0]!).findByRole('button', {
        name: "The test failed: Couldn't connect to the proxy. Copy the test result",
      }),
    ).toBeInTheDocument();
    expect(within(rows[0]!).queryByText(/Not checked/)).toBeNull();
  });

  it('pages the saved proxies: size, clamping after a delete, and the new proxy’s page', async () => {
    const user = userEvent.setup();
    renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = Array.from({ length: 23 }, (_, i) => ({
        id: `p${i + 1}`,
        name: `Proxy ${i + 1}`,
        protocol: 'http' as const,
        host: `h${i + 1}.example`,
        port: 8000 + i,
        hasPassword: false,
      }));
    });
    await section('Proxies');
    const list = screen.getByRole('list', { name: 'Saved proxies' });
    const pages = screen.getByRole('navigation', { name: 'Saved proxies pages' });
    const names = () =>
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.querySelector('.font-medium')!.textContent);
    expect(names()).toHaveLength(10);
    expect(names()[0]).toBe('Proxy 1');
    expect(pages).toHaveTextContent('1–10 of 23');
    expect(within(pages).getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(within(pages).getByRole('button', { name: 'Page 1' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(within(pages).getByRole('button', { name: 'Page 3' }));
    expect(names()).toEqual(['Proxy 21', 'Proxy 22', 'Proxy 23']);
    expect(pages).toHaveTextContent('21–23 of 23');
    expect(within(pages).getByRole('button', { name: 'Next page' })).toBeDisabled();

    // Deleting every row of the last page moves back to the page before it.
    for (const n of [23, 22, 21]) {
      await user.click(within(list).getByRole('button', { name: `More actions for Proxy ${n}` }));
      await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
      const confirm = await screen.findByRole('dialog', { name: 'Delete this proxy?' });
      await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
      await waitFor(() => expect(within(list).queryByText(`Proxy ${n}`)).toBeNull());
    }
    await waitFor(() => expect(names()[0]).toBe('Proxy 11'));
    expect(pages).toHaveTextContent('11–20 of 20');

    // A bigger page keeps the first visible row on screen.
    await user.click(within(pages).getByRole('combobox', { name: 'Proxies per page' }));
    await user.click(await screen.findByRole('option', { name: '25 per page' }));
    expect(names()).toHaveLength(20);
    expect(pages).toHaveTextContent('1–20 of 20');
    await user.click(within(pages).getByRole('combobox', { name: 'Proxies per page' }));
    await user.click(await screen.findByRole('option', { name: '10 per page' }));

    // A new proxy is added at the end, and its page is shown.
    await user.click(within(pages).getByRole('button', { name: 'Page 1' }));
    await user.click(screen.getByRole('button', { name: 'Add proxy' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add proxy' });
    await user.type(
      within(dialog).getByRole('textbox', { name: 'Proxy string' }),
      'new.example:9000',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Add proxy' }));
    await waitFor(() => expect(names()).toEqual(['new.example:9000']));
    expect(screen.getByRole('navigation', { name: 'Saved proxies pages' })).toHaveTextContent(
      '21–21 of 21',
    );
  });

  it('searches the saved proxies and deletes the selected ones, or all of them, at once', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/proxies', {}, (a) => {
      a.settings.network.proxies = Array.from({ length: 23 }, (_, i) => ({
        id: `p${i + 1}`,
        name: `Proxy ${i + 1}`,
        protocol: 'http' as const,
        host: `h${i + 1}.example`,
        port: 8000 + i,
        hasPassword: false,
        ...(i === 4
          ? { location: { country: 'FR', region: 'Normandy', checkedAt: '2026-12-22T10:00:00Z' } }
          : {}),
      }));
      a.settings.network.defaultProxyId = 'p1';
    });
    await section('Proxies');
    const searchBox = screen.getByRole('textbox', { name: 'Search saved proxies' });
    // The list leaves the page while a search matches nothing, so it is looked up each time.
    const rows = () =>
      within(screen.getByRole('list', { name: 'Saved proxies' })).getAllByRole('listitem');

    // The same matching as the pickers: a region finds the proxy that exits there.
    await user.type(searchBox, 'normandy');
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent('Proxy 5');
    expect(screen.getByText('1 proxy of 23 match')).toBeInTheDocument();
    await user.clear(searchBox);
    await user.type(searchBox, 'zzz');
    expect(screen.getByText('No proxies match “zzz”.')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Clear search' }).at(-1)!);
    expect(searchBox).toHaveValue('');

    // Select what a search found, then delete it in one go.
    await user.type(searchBox, 'h2');
    expect(rows().map((r) => r.querySelector('.font-medium')!.textContent)).toEqual([
      'Proxy 2',
      'Proxy 20',
      'Proxy 21',
      'Proxy 22',
      'Proxy 23',
    ]);
    await user.click(screen.getByRole('checkbox', { name: 'Select all proxies on this page' }));
    expect(screen.getByText('5 proxies selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Select all \d+/ })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Select Proxy 21' }));
    expect(
      screen.getByRole('checkbox', { name: 'Select all proxies on this page' }),
    ).toHaveAttribute('data-state', 'indeterminate');
    await user.click(screen.getByRole('button', { name: 'Delete 4 proxies…' }));
    let confirm = await screen.findByRole('dialog', { name: 'Delete 4 proxies?' });
    expect(confirm).toHaveTextContent('4 proxies of 23 will be deleted.');
    await user.click(within(confirm).getByRole('button', { name: 'Delete 4 proxies' }));
    expect(await screen.findByText('4 proxies deleted')).toBeInTheDocument();
    expect(api.calls.find((c) => c.channel === 'proxies.deleteMany')!.input).toEqual({
      ids: ['p2', 'p20', 'p22', 'p23'],
    });
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toHaveTextContent('Proxy 21');

    // Everything: select the page, then all of them across pages.
    await user.click(screen.getAllByRole('button', { name: 'Clear search' })[0]!);
    await user.click(screen.getByRole('checkbox', { name: 'Select all proxies on this page' }));
    expect(screen.getByText('10 proxies selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Select all 19' }));
    expect(screen.getByText('19 proxies selected')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete 19 proxies…' }));
    confirm = await screen.findByRole('dialog', { name: 'Delete 19 proxies?' });
    expect(confirm).toHaveTextContent(
      'Every saved proxy will be deleted. The default proxy is among them, so new captures will go direct.',
    );
    await user.click(within(confirm).getByRole('button', { name: 'Delete 19 proxies' }));
    expect(await screen.findByText(/No proxies yet, so captures go direct/)).toBeInTheDocument();
    expect(api.settings.network.defaultProxyId).toBeUndefined();
  });

  it('groups the settings sections under labels', async () => {
    renderApp('/settings/general');
    const nav = await screen.findByRole('navigation', { name: 'Settings sections' });
    const groups = within(nav).getAllByRole('list');
    expect(groups.map((g) => g.getAttribute('aria-labelledby'))).toHaveLength(4);
    expect(
      groups.map((g) => [
        document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent,
        within(g)
          .getAllByRole('link')
          .map((l) => l.textContent),
      ]),
    ).toEqual([
      ['App', ['General', 'About']],
      ['Network', ['Connection', 'Proxies']],
      ['Jobs', ['Capture', 'Uniqueize', 'Filters']],
      ['Advanced', ['Experimental']],
    ]);
    await expectAxeClean();
  });

  it('never saves the proxy list or default through the draft', () => {
    expect(
      toPatch({ retries: 1, proxies: [{ id: 'p' }], defaultProxyId: 'p', hasPassword: true }),
    ).toEqual({ retries: 1 });
  });

  it('edits filter rules: live selector validation, toggle, add and reset', async () => {
    const user = userEvent.setup();
    let rules: FilterRule[] = [
      {
        id: 'r1',
        list: 'element_selector',
        value: '#cookie-banner',
        enabled: true,
        builtin: true,
        note: 'Cookie banners',
        createdAt: 0,
      },
    ];
    const { api } = renderApp('/settings/filters', {}, (a) => {
      a.handlers['filters.list'] = (input) =>
        rules.filter((r) => r.list === (input as { list: string }).list);
      a.handlers['filters.update'] = (input) => {
        const i = input as { id: string; enabled?: boolean };
        rules = rules.map((r) => (r.id === i.id ? { ...r, ...i } : r));
        return rules.find((r) => r.id === i.id);
      };
      a.handlers['filters.create'] = (input) => {
        const r = {
          id: 'r2',
          enabled: true,
          builtin: false,
          createdAt: 1,
          ...(input as Pick<FilterRule, 'list' | 'value'>),
        };
        rules = [...rules, r];
        return r;
      };
      a.handlers['filters.resetDefaults'] = () => {
        rules = rules.filter((r) => r.builtin).map((r) => ({ ...r, enabled: true }));
        return { count: rules.length };
      };
    });
    const list = await screen.findByRole('list', { name: 'Element selectors' });
    expect(within(list).getByText('Built-in')).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: /Delete/ })).toBeNull();
    await user.click(within(list).getByRole('switch', { name: 'Enabled: #cookie-banner' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'filters.update')!.input).toEqual({
        id: 'r1',
        enabled: false,
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Add rule' }));
    const drawer = await screen.findByRole('dialog', { name: 'Add rule' });
    const input = within(drawer).getByRole('textbox', { name: 'CSS selector' });
    await user.type(input, 'div[[');
    expect(within(drawer).getByText('Not a valid CSS selector')).toBeInTheDocument();
    await user.type(input, 'data-ad]');
    expect(within(drawer).queryByText('Not a valid CSS selector')).toBeNull();
    await user.click(within(drawer).getByRole('button', { name: 'Add rule' }));
    expect(await within(list).findByText('div[data-ad]')).toBeInTheDocument();
    expect(api.calls.find((c) => c.channel === 'filters.create')!.input).toEqual({
      list: 'element_selector',
      value: 'div[data-ad]',
    });

    await user.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    const confirm = await screen.findByRole('dialog', {
      name: 'Reset element selectors to defaults?',
    });
    await user.click(within(confirm).getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(within(list).queryByText('div[data-ad]')).toBeNull());
    expect(api.calls.find((c) => c.channel === 'filters.resetDefaults')!.input).toEqual({
      list: 'element_selector',
    });
  });

  it('edits a preset (name and options) and deletes it; Default comes back as the start', async () => {
    const user = userEvent.setup();
    const preset = (id: string, name: string, isStart: boolean): Preset => ({
      id,
      type: 'uniqueize',
      name,
      builtIn: false,
      isStart,
      options: DEFAULT_UNIQUEIZE_OPTIONS,
      createdAt: 0,
      updatedAt: 0,
    });
    renderApp('/settings/uniqueize', {}, (a) => {
      a.presets = [preset('p1', 'Light', false), preset('p2', 'Heavy', true)];
    });
    await section('Uniqueize');
    const list = await screen.findByRole('list', { name: 'Uniqueize presets' });
    expect(within(list).getAllByRole('listitem')[2]).toHaveTextContent('New uniqueize jobs');
    expect(within(list).getAllByRole('listitem')[2]).toHaveTextContent(
      '8 of 11 transforms · Overwrites files',
    );
    await user.click(within(list).getByRole('button', { name: 'Edit Heavy' }));
    const drawer = await screen.findByRole('dialog', { name: 'Edit “Heavy”' });
    const name = within(drawer).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Medium');
    await user.click(within(drawer).getByRole('radio', { name: 'Add number' }));
    await user.click(within(drawer).getByRole('button', { name: 'Save preset' }));
    expect(await within(list).findByText('Medium')).toBeInTheDocument();
    expect(within(list).getByText('8 of 11 transforms · Numbers new files')).toBeInTheDocument();

    await user.click(within(list).getByRole('button', { name: 'More actions for Medium' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
    const confirm = await screen.findByRole('dialog', { name: 'Delete this preset?' });
    expect(confirm).toHaveTextContent('New uniqueize jobs will start with “Default”.');
    await user.click(within(confirm).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(within(list).queryByText('Medium')).toBeNull());
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('New uniqueize jobs');
    // The built-in preset can't be deleted.
    await user.click(within(list).getByRole('button', { name: 'More actions for Default' }));
    expect(screen.queryByRole('menuitem', { name: 'Delete…' })).toBeNull();
  });
  it('sends a text rewrite test request and shows the samples', async () => {
    const user = userEvent.setup();
    renderApp('/settings/experimental', {}, (a) => {
      a.handlers['settings.testTextRewrite'] = () => ({
        samples: ['Hello world'],
        texts: ['Hi planet'],
      });
    });
    await section('Experimental');
    expect(screen.getByRole('note')).toHaveTextContent(/third-party server/);
    const endpoint = screen.getByRole('textbox', { name: 'Endpoint' });
    await user.type(endpoint, 'http://example.com/api');
    expect(
      screen.getByText('Enter an https address (http is allowed only for localhost)'),
    ).toBeInTheDocument();
    await user.clear(endpoint);
    await user.type(endpoint, 'https://rewrite.example/api');
    await user.click(screen.getByRole('button', { name: 'Send test request' }));
    expect(await screen.findByText('Hi planet')).toBeInTheDocument();
  });

  it('imports settings after a preview of what changes', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/about', {}, (a) => {
      a.handlers['settings.import'] = (input) => ({
        path: 'D:\\settings.json',
        presets: 2,
        filters: 1,
        sections: 6,
        applied: Boolean((input as { path?: string } | undefined)?.path),
      });
    });
    await section('About');
    expect(await screen.findByText('2.0.0')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Import settings…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import these settings?' });
    expect(within(dialog).getByText('2 presets')).toBeInTheDocument();
    expect(within(dialog).getByText('1 filter rule')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Import' }));
    await waitFor(() =>
      expect(api.calls.filter((c) => c.channel === 'settings.import').map((c) => c.input)).toEqual([
        undefined,
        { path: 'D:\\settings.json' },
      ]),
    );
  });

  it('shows update check failures inline', async () => {
    const user = userEvent.setup();
    renderApp('/settings/about', {}, (a) => {
      a.handlers['updates.check'] = () => {
        throw new FakeFailure('UNSUPPORTED', 'Updates are not available in this build.');
      };
    });
    await user.click(await screen.findByRole('button', { name: 'Check for updates' }));
    expect(await screen.findByText('Updates are not available in this build.')).toBeInTheDocument();
  });
});

describe('settings helpers', () => {
  it('sets nested paths without mutating and drops secret flags from patches', () => {
    const a = { proxy: { host: 'a', hasPassword: true }, retries: 1 };
    const b = setIn(a, 'proxy.host', 'b');
    expect(b).toEqual({ proxy: { host: 'b', hasPassword: true }, retries: 1 });
    expect(a.proxy.host).toBe('a');
    expect(toPatch(b)).toEqual({ proxy: { host: 'b' }, retries: 1 });
  });

  it('accepts https endpoints and http only on localhost', () => {
    expect(endpointError('', false)).toBeNull();
    expect(endpointError('', true)).not.toBeNull();
    expect(endpointError('https://x.example/api', true)).toBeNull();
    expect(endpointError('http://localhost:8080/', true)).toBeNull();
    expect(endpointError('http://x.example/', true)).not.toBeNull();
    expect(endpointError('ftp://x', true)).not.toBeNull();
  });
});
