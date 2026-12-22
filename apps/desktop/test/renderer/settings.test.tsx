import type { FilterRule, Preset } from '@scrapper/contracts';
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
    await user.click(within(nav).getByRole('link', { name: 'Network' }));
    await section('Network');
    expect(router.state.location.pathname).toBe('/settings/network');
    expect(within(nav).getByRole('link', { name: 'Network' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('tests the proxy with the saved settings and shows the result', async () => {
    const user = userEvent.setup();
    let answer: () => unknown = () => ({ latencyMs: 42, status: 200 });
    const { api } = renderApp('/settings/network', {}, (a) => {
      a.handlers['settings.testProxy'] = () => answer();
    });
    await section('Network');
    await user.click(screen.getByRole('switch', { name: 'Use a proxy' }));
    await user.type(screen.getByRole('textbox', { name: 'Host' }), 'proxy.local');
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByText('Connected · 42 ms')).toBeInTheDocument();
    // Pending edits were saved before the test ran.
    const order = api.calls.map((c) => c.channel).filter((c) => c.startsWith('settings.'));
    expect(order.indexOf('settings.update')).toBeLessThan(order.indexOf('settings.testProxy'));
    expect(api.settings.network.proxy).toMatchObject({ enabled: true, host: 'proxy.local' });
    answer = () => {
      throw new FakeFailure('NETWORK_ERROR', 'The proxy rejected the username or password.');
    };
    await user.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(
      await screen.findByText('The proxy rejected the username or password.'),
    ).toBeInTheDocument();
  });

  it('stores the proxy password as a secret and never shows it', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/network', {}, (a) => {
      a.settings.network.proxy.enabled = true;
      a.handlers['settings.setSecret'] = (input) => {
        const hasPassword = (input as { value: string | null }).value !== null;
        a.settings = {
          ...a.settings,
          network: { ...a.settings.network, proxy: { ...a.settings.network.proxy, hasPassword } },
        };
        return null;
      };
    });
    await section('Network');
    await user.type(screen.getByLabelText('Password'), 'hunter2');
    await user.click(screen.getByRole('button', { name: 'Save password' }));
    expect(await screen.findByRole('button', { name: 'Change password' })).toBeInTheDocument();
    expect(screen.queryByDisplayValue('hunter2')).toBeNull();
    expect(api.calls.find((c) => c.channel === 'settings.setSecret')!.input).toEqual({
      key: 'proxyPassword',
      value: 'hunter2',
    });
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

  it('renames presets and shows the duplicate-name error', async () => {
    const user = userEvent.setup();
    const preset = (id: string, name: string): Preset =>
      ({
        id,
        type: 'uniqueize',
        name,
        isDefault: id === 'p1',
        options: {},
        createdAt: 0,
        updatedAt: 0,
      }) as unknown as Preset;
    renderApp('/settings/presets', {}, (a) => {
      a.presets = [preset('p1', 'Light'), preset('p2', 'Heavy')];
      a.handlers['presets.list'] = (input) =>
        a.presets.filter((p) => p.type === (input as { type: string }).type);
      a.handlers['presets.update'] = (input) => {
        const i = input as { id: string; name?: string };
        if (i.name && a.presets.some((p) => p.name === i.name && p.id !== i.id))
          throw new FakeFailure('CONFLICT', 'A preset with this name already exists');
        a.presets = a.presets.map((p) => (p.id === i.id ? { ...p, ...i } : p));
        return a.presets.find((p) => p.id === i.id);
      };
    });
    const list = await screen.findByRole('list', { name: 'Uniqueize presets' });
    expect(within(list).getByText('Default')).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: 'More actions for Heavy' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Rename…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename preset' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Light');
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    expect(
      await within(dialog).findByText('A preset with this name already exists'),
    ).toBeInTheDocument();
    await user.clear(name);
    await user.type(name, 'Medium');
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }));
    expect(await within(list).findByText('Medium')).toBeInTheDocument();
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
