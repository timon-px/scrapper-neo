import { DEFAULT_SCRAPE_OPTIONS, type JobDTO } from '@scrapper/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeFailure } from './fake-api';
import { expectAxeClean, renderApp } from './render-app';

const URL_EMPTY = 'Enter a web address';

async function ready() {
  const input = await screen.findByLabelText('Page address');
  await waitFor(() => expect(screen.getByLabelText('Save to')).toBeInTheDocument());
  return input;
}

describe('Capture screen', () => {
  it('shows the request card with defaults from settings', async () => {
    renderApp('/capture');
    await ready();
    expect(screen.getByRole('heading', { level: 1, name: 'Capture' })).toBeInTheDocument();
    expect(
      screen.getByText('Save a web page with all its assets for offline use'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Save to')).toHaveValue('C:\\Users\\me\\Documents\\Scrapper');
    expect(screen.getByRole('radio', { name: 'Static' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Download the page as the server sends it.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Strip trackers and SEO meta' })).toBeChecked();
    expect(
      screen.getByRole('switch', { name: 'Replace links with placeholder' }),
    ).not.toBeChecked();
    expect(
      screen.queryByRole('switch', { name: 'Capture computed styles' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Start capture/ })).toBeInTheDocument();
    expect(screen.getByText('Your captures will appear here.')).toBeInTheDocument();
  });

  it('shows the Proxy field without saved proxies too, leading to Settings → Proxies', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/capture');
    await ready();
    const proxy = screen.getByRole('combobox', { name: 'Proxy' });
    expect(proxy).toHaveTextContent('No proxy');
    expect(screen.getByRole('button', { name: 'Manage proxies' })).toBeInTheDocument();
    await user.click(proxy);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'No proxy (selected)Connect directly',
      'Add a proxy…No proxies saved yet: add them in Settings → Proxies',
    ]);
    await user.click(screen.getByRole('option', { name: /^Add a proxy/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/proxies'));
  });

  it('starts with the default proxy and captures through the one chosen', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/capture', {}, (a) => {
      a.settings.network.proxies = [
        {
          id: 'p1',
          name: 'Office',
          protocol: 'http',
          host: 'a.local',
          port: 1,
          hasPassword: false,
        },
        {
          id: 'p2',
          name: '',
          protocol: 'socks5',
          host: 'b.local',
          port: 2,
          hasPassword: true,
          location: {
            country: 'US',
            region: 'Virginia',
            city: 'Ashburn',
            checkedAt: '2026-12-22T10:00:00.000Z',
          },
        },
      ];
      a.settings.network.proxies.push({
        id: 'p3',
        name: 'Spare',
        protocol: 'http',
        host: 'c.local',
        port: 3,
        hasPassword: false,
      });
      a.settings.network.proxies[0]!.location = {
        country: 'DE',
        region: 'Hesse',
        checkedAt: '2026-12-22T10:00:00.000Z',
      };
      a.settings.network.defaultProxyId = 'p1';
    });
    const input = await ready();
    const proxy = screen.getByRole('combobox', { name: 'Proxy' });
    expect(proxy).toHaveTextContent('Office');
    await expectAxeClean();
    await user.click(proxy);
    const search = await screen.findByLabelText('Search proxies');
    expect(search).toHaveFocus();
    // Every option has its address and where it exits; the search covers all of it.
    // The chosen one is tinted and announced; an unknown exit shows a dash, not a gap.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'No proxyConnect directly',
      'Office (selected)http://a.local:1 · Hesse, GermanyDE',
      'b.local:2socks5://b.local:2 · Ashburn, Virginia, United StatesUS',
      'Sparehttp://c.local:3—',
    ]);
    const options = screen.getAllByRole('option');
    expect(options[1]).toHaveAttribute('data-chosen', 'true');
    expect(options[3]).not.toHaveAttribute('data-chosen');
    await user.type(search, 'germany');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Office (selected)http://a.local:1 · Hesse, GermanyDE',
    ]);
    await user.clear(search);
    await user.type(search, 'nowhere');
    expect(screen.queryAllByRole('option')).toEqual([]);
    expect(screen.getByText('No proxies match “nowhere”')).toBeInTheDocument();
    await user.clear(search);
    await user.type(search, 'us socks');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(proxy).toHaveTextContent('b.local:2'));
    expect(proxy).toHaveFocus();
    await user.type(input, 'example.com');
    await user.click(screen.getByRole('button', { name: /Start capture/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/J1'));
    expect(api.calls.find((c) => c.channel === 'jobs.createScrape')?.input).toMatchObject({
      proxyId: 'p2',
    });
  });

  it('No proxy captures direct, and Manage proxies opens Settings → Proxies', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/capture', {}, (a) => {
      a.settings.network.proxies = [
        {
          id: 'p1',
          name: 'Office',
          protocol: 'http',
          host: 'a.local',
          port: 1,
          hasPassword: false,
        },
      ];
    });
    const input = await ready();
    const proxy = screen.getByRole('combobox', { name: 'Proxy' });
    expect(proxy).toHaveTextContent('No proxy');
    await user.type(input, 'example.com');
    await user.click(screen.getByRole('button', { name: /Start capture/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/J1'));
    expect(api.calls.find((c) => c.channel === 'jobs.createScrape')?.input).not.toHaveProperty(
      'proxyId',
    );
    await router.navigate({ to: '/capture' });
    await ready();
    await user.click(screen.getByRole('button', { name: 'Manage proxies' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/proxies'));
  });

  it('empty URL: inline error and focus on the field (journey 3)', async () => {
    const user = userEvent.setup();
    renderApp('/capture');
    const input = await ready();
    await user.click(screen.getByRole('button', { name: /Start capture/ }));
    expect(await screen.findByText(URL_EMPTY)).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveFocus();
  });

  it('missing or read-only folder: inline error and focus on the folder (journey 3)', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/capture');
    const input = await ready();
    await user.type(input, 'example.com');
    const dir = screen.getByLabelText('Save to');
    await user.clear(dir);
    await user.type(dir, 'D:\\readonly');
    await user.click(screen.getByRole('button', { name: /Start capture/ }));
    expect(await screen.findByText("Scrapper can't write to this folder")).toBeInTheDocument();
    expect(dir).toHaveFocus();
    await user.clear(dir);
    await user.type(dir, 'D:\\missing');
    await user.keyboard('{Enter}');
    expect(await screen.findByText("This folder doesn't exist")).toBeInTheDocument();
    expect(api.calls.some((c) => c.channel === 'jobs.createScrape')).toBe(false);
  });

  it('a folder that does not exist yet but can be created starts the capture', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/capture');
    const input = await ready();
    await user.type(input, 'example.com');
    const dir = screen.getByLabelText('Save to');
    await user.clear(dir);
    await user.type(dir, 'D:\\new-folder');
    await user.click(screen.getByRole('button', { name: /Start capture/ }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'jobs.createScrape')?.input).toMatchObject({
        outputDir: 'D:\\new-folder',
      }),
    );
    expect(screen.queryByText("This folder doesn't exist")).not.toBeInTheDocument();
  });

  it('shows the validation message from the main process', async () => {
    const user = userEvent.setup();
    renderApp('/capture', {}, (api) => {
      api.handlers['validate.url'] = () => {
        throw new FakeFailure('VALIDATION_ERROR', 'Enter a full domain, for example example.com', {
          issues: [{ path: ['url'], message: 'No dot' }],
        });
      };
    });
    const input = await ready();
    await user.type(input, 'intranet');
    await user.tab();
    expect(
      await screen.findByText('Enter a full domain, for example example.com'),
    ).toBeInTheDocument();
  });

  it('normalises a URL without a scheme and submits with Enter', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/capture');
    const input = await ready();
    await user.type(input, 'example.com/page');
    await user.tab();
    expect(await screen.findByText('Will capture https://example.com/page')).toBeInTheDocument();
    await user.click(input);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/jobs/J1'));
    expect(api.calls.find((c) => c.channel === 'jobs.createScrape')?.input).toEqual({
      url: 'https://example.com/page',
      mode: 'static',
      outputDir: 'C:\\Users\\me\\Documents\\Scrapper',
      options: {
        stripTrackers: true,
        replaceLinks: false,
        linkPlaceholder: '{offer}',
        computedStyles: false,
      },
      presetId: 'default-scrape',
    });
  });

  it('Ctrl+Enter submits with the edited options', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/capture');
    const input = await ready();
    await user.type(input, 'https://example.com');
    await user.click(screen.getByRole('switch', { name: 'Replace links with placeholder' }));
    const placeholder = screen.getByLabelText('Placeholder');
    await user.clear(placeholder);
    await user.type(placeholder, '#go');
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'jobs.createScrape')?.input).toMatchObject({
        options: { replaceLinks: true, linkPlaceholder: '#go' },
      }),
    );
  });

  it('interactive mode shows its helper, the computed-styles switch and the browser button', async () => {
    const user = userEvent.setup();
    renderApp('/capture');
    await ready();
    await user.click(screen.getByRole('radio', { name: 'Interactive' }));
    expect(
      screen.getByText('Open a browser window, click through the page, and capture each state.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Capture computed styles' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open capture browser/ })).toBeInTheDocument();
  });

  it('opens in interactive mode from /capture?mode=interactive', async () => {
    renderApp('/capture?mode=interactive');
    await ready();
    expect(screen.getByRole('radio', { name: 'Interactive' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('pasting outside a field fills the URL', async () => {
    renderApp('/capture');
    const input = await ready();
    (document.activeElement as HTMLElement | null)?.blur();
    const event = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
      clipboardData: { getData: () => string };
    };
    event.clipboardData = { getData: () => ' https://pasted.example/x ' };
    fireEvent(document.body, event);
    await waitFor(() => expect(input).toHaveValue('https://pasted.example/x'));
  });

  it('applies the default preset and switches presets from the menu', async () => {
    const user = userEvent.setup();
    renderApp('/capture', {}, (api) => {
      api.presets = [
        {
          id: 'P1',
          type: 'scrape',
          name: 'Landing pages',
          isStart: true,
          builtIn: false,
          options: {
            stripTrackers: false,
            replaceLinks: true,
            linkPlaceholder: '#x',
            computedStyles: false,
          },
          createdAt: 1,
          updatedAt: 1,
        },
        {
          id: 'P2',
          type: 'scrape',
          name: 'Plain',
          isStart: false,
          builtIn: false,
          options: {
            stripTrackers: true,
            replaceLinks: false,
            linkPlaceholder: '{offer}',
            computedStyles: false,
          },
          createdAt: 1,
          updatedAt: 1,
        },
      ];
    });
    await ready();
    expect(screen.getByRole('switch', { name: 'Strip trackers and SEO meta' })).not.toBeChecked();
    expect(screen.getByLabelText('Placeholder')).toHaveValue('#x');
    await user.click(screen.getByRole('button', { name: /Preset: Landing pages/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Plain' }));
    expect(screen.getByRole('switch', { name: 'Strip trackers and SEO meta' })).toBeChecked();
    expect(screen.getByRole('button', { name: /Preset: Plain/ })).toBeInTheDocument();
    // The built-in Default is always there, so going back is one click.
    await user.click(screen.getByRole('button', { name: /Preset: Plain/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Default' }));
    expect(screen.getByRole('button', { name: 'Preset: Default' })).toBeInTheDocument();
  });

  it('marks an edited preset; Revert restores it, Update saves the options into it', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/capture', {}, (fake) => {
      fake.presets = [
        {
          id: 'P1',
          type: 'scrape',
          name: 'Landing pages',
          isStart: true,
          builtIn: false,
          options: { ...DEFAULT_SCRAPE_OPTIONS, stripTrackers: false },
          createdAt: 1,
          updatedAt: 1,
        },
      ];
    });
    await ready();
    const strip = screen.getByRole('switch', { name: 'Strip trackers and SEO meta' });
    await user.click(strip);
    const trigger = screen.getByRole('button', { name: 'Preset: Landing pages, edited' });
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitem', { name: 'Revert to “Landing pages”' }));
    expect(strip).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Preset: Landing pages' })).toBeInTheDocument();

    await user.click(strip);
    await user.click(screen.getByRole('button', { name: 'Preset: Landing pages, edited' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Update “Landing pages”' }));
    expect(
      await screen.findByRole('button', { name: 'Preset: Landing pages' }),
    ).toBeInTheDocument();
    expect(api.calls.filter((c) => c.channel === 'presets.update').at(-1)!.input).toEqual({
      id: 'P1',
      options: DEFAULT_SCRAPE_OPTIONS,
    });
    // The built-in preset can only be reverted to, never updated.
    await user.click(screen.getByRole('button', { name: 'Preset: Landing pages' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Default' }));
    await user.click(strip);
    await user.click(screen.getByRole('button', { name: 'Preset: Default, edited' }));
    expect(
      await screen.findByRole('menuitem', { name: 'Revert to “Default”' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^Update/ })).toBeNull();
  });

  it('saves the current options as a preset', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/capture', {}, (fake) => {
      fake.handlers['presets.create'] = (input) => ({
        ...(input as object),
        id: 'P9',
        isStart: false,
        builtIn: false,
        createdAt: 1,
        updatedAt: 1,
      });
    });
    await ready();
    await user.click(screen.getByRole('button', { name: /Preset: Default/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Save as preset…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save as preset' });
    await user.type(within(dialog).getByLabelText('Name'), 'Mine');
    await user.click(within(dialog).getByRole('button', { name: 'Save preset' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.channel === 'presets.create')?.input).toMatchObject({
        type: 'scrape',
        name: 'Mine',
      }),
    );
  });

  it('lists recent captures with counts and links to the job', async () => {
    renderApp('/capture', {}, (api) => {
      api.jobs = [
        {
          id: 'J7',
          type: 'scrape',
          mode: 'static',
          status: 'succeeded',
          title: 'shop.example',
          input: {} as JobDTO['input'],
          options: {},
          outputDir: 'C:\\out\\shop',
          summary: { pages: 1, assetsDownloaded: 42, durationMs: 1000, warnings: [] },
          createdAt: Date.now() - 120_000,
        },
      ];
    });
    await ready();
    const list = await screen.findByRole('region', { name: 'Recent captures' });
    expect(within(list).getByRole('link', { name: 'shop.example' })).toHaveAttribute(
      'href',
      '/jobs/J7',
    );
    expect(within(list).getByText('1 page · 42 assets')).toBeInTheDocument();
    expect(within(list).getByText('2 min ago')).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Open folder' })).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    renderApp('/capture');
    await ready();
    await expectAxeClean();
  });
});
