import { createMemoryHistory } from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { createAppRouter } from '../../src/renderer/app/router';
import { createQueryClient } from '../../src/renderer/lib/queries';
import { useUi } from '../../src/renderer/lib/store';
import { installFakeApi, type FakeApi } from './fake-api';

function renderApp(
  path = '/',
  opts: Parameters<typeof installFakeApi>[0] = {},
  prepare?: (api: FakeApi) => void,
) {
  const api = installFakeApi(opts);
  prepare?.(api);
  useUi.setState({ paletteOpen: false, shortcutsOpen: false, narrowExpanded: false, progress: {} });
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  const utils = render(<App queryClient={createQueryClient()} router={router} />);
  return { api, router, ...utils };
}

async function axeClean(container: Element) {
  const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(
    r.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target).join(', ')})`),
  ).toEqual([]);
}

describe('app shell', () => {
  it('redirects / to Capture and shows the sidebar navigation', async () => {
    const { router } = renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'Capture' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/capture');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: /Capture/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: /Uniqueize/ })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /History/ })).toBeInTheDocument();
    expect(await screen.findByText('v2.0.0')).toBeInTheDocument();
  });

  it('navigates with the sidebar and keyboard shortcuts', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/capture');
    await screen.findByRole('heading', { level: 1, name: 'Capture' });
    await user.click(screen.getByRole('link', { name: /History/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'History' })).toBeInTheDocument();
    await user.keyboard('{Control>}2{/Control}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/uniqueize'));
    await user.keyboard('{Control>},{/Control}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/general'));
    expect(await screen.findByRole('heading', { level: 2, name: 'General' })).toBeInTheDocument();
  });

  it('falls back to General for an unknown settings section', async () => {
    const { router } = renderApp('/settings/nope');
    await waitFor(() => expect(router.state.location.pathname).toBe('/settings/general'));
  });

  it('collapses the sidebar to a rail with Ctrl+\\ and persists it', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/capture');
    await screen.findByRole('heading', { level: 1, name: 'Capture' });
    await user.keyboard('{Control>}\\{/Control}');
    await waitFor(() =>
      expect(api.calls).toContainEqual({
        channel: 'settings.update',
        input: { section: 'ui', patch: { sidebarCollapsed: true } },
      }),
    );
    expect(await screen.findByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });

  it('opens the command palette with Ctrl+K and runs an entry', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/capture');
    await screen.findByRole('heading', { level: 1, name: 'Capture' });
    await user.keyboard('{Control>}k{/Control}');
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' });
    expect(within(dialog).getByText('New interactive capture')).toBeInTheDocument();
    expect(within(dialog).getByText('Settings: Connection')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('combobox'), 'history');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/history'));
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).not.toBeInTheDocument();
  });

  it('shows the shortcut sheet with ?', async () => {
    const user = userEvent.setup();
    renderApp('/capture');
    await screen.findByRole('heading', { level: 1, name: 'Capture' });
    // Typing ? in the focused URL field types it; outside a field it opens the sheet.
    const url = await screen.findByLabelText('Page address');
    await waitFor(() => expect(url).toHaveFocus());
    await user.keyboard('?');
    expect(url).toHaveValue('?');
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('heading', { level: 1, name: 'Capture' }));
    await user.keyboard('?');
    const sheet = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(sheet).getByText('Ctrl+Shift+U')).toBeInTheDocument();
    // Escape closes it (keyboard-only use).
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).not.toBeInTheDocument(),
    );
  });

  it('lists active jobs in the activity indicator', async () => {
    const { api } = renderApp('/capture', {}, (fake) => {
      fake.jobs = [
        {
          id: 'J1',
          type: 'scrape',
          status: 'running',
          title: 'example.com',
          createdAt: 1,
          updatedAt: 1,
        } as never,
      ];
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Activity: 1 running' }));
    const panel = await screen.findByRole('dialog', { name: 'Active jobs' });
    await user.click(within(panel).getByRole('button', { name: 'Cancel example.com' }));
    expect(api.calls).toContainEqual({ channel: 'jobs.cancel', input: { id: 'J1' } });
  });

  it('has no axe violations', async () => {
    const { container } = renderApp('/capture');
    await screen.findByRole('heading', { level: 1, name: 'Capture' });
    await axeClean(container);
  });
});

describe('first-run notice', () => {
  it('blocks the app until Get started and saves the choices', async () => {
    const user = userEvent.setup();
    const { api, router } = renderApp('/capture', { onboarded: false });
    const dialog = await screen.findByRole('dialog', { name: 'Before you start' });
    expect(
      within(dialog).getByText(/Only copy content you are entitled to use/),
    ).toBeInTheDocument();

    // Escape does not dismiss it and global shortcuts are off.
    await user.keyboard('{Escape}');
    await user.keyboard('{Control>}3{/Control}');
    expect(screen.getByRole('dialog', { name: 'Before you start' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/capture');

    await user.click(within(dialog).getByRole('radio', { name: 'Dark' }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));

    await user.click(within(dialog).getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(within(dialog).getByText('D:\\Out')).toBeInTheDocument());

    await user.click(within(dialog).getByRole('button', { name: 'Get started' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Before you start' })).not.toBeInTheDocument(),
    );
    expect(api.settings.general).toMatchObject({
      confirmResponsibleUse: true,
      theme: 'dark',
      defaultOutputDir: 'D:\\Out',
    });
    act(() => {
      document.documentElement.dataset.theme = 'light';
    });
  });

  it('is accessible', async () => {
    renderApp('/capture', { onboarded: false });
    await screen.findByRole('dialog', { name: 'Before you start' });
    await axeClean(document.body);
  });
});

describe('start-up error screen', () => {
  it('replaces the app and offers recovery actions', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/capture', {
      startupError: {
        kind: 'database',
        title: "Scrapper couldn't open its database",
        message: 'Your history and settings could not be loaded.',
        details: 'MigrationError: 0001 failed',
      },
    });
    expect(
      await screen.findByRole('heading', { name: "Scrapper couldn't open its database" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open logs' }));
    await user.click(screen.getByRole('button', { name: 'Reset database' }));
    expect(api.calls.map((c) => c.channel)).toEqual(
      expect.arrayContaining(['app.openLogs', 'app.resetDatabase']),
    );
    await axeClean(document.body);
  });
});
