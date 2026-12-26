import type { JobDTO } from '@scrapper/contracts';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { StatusPill } from '../../src/renderer/components/ui/badge';
import { FakeFailure } from './fake-api';
import { renderApp } from './render-app';

describe('auto-update in the renderer (REL-4)', () => {
  it('shows the download in the sidebar, then a Restart to install card and one toast', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/uniqueize');
    await screen.findByRole('heading', { level: 1, name: 'Uniqueize' });
    const sidebar = screen.getByRole('complementary', { name: 'Sidebar' });
    expect(within(sidebar).queryByRole('img', { name: /Downloading update/ })).toBeNull();

    act(() => api.emit('updates.state', { status: 'available', version: '2.0.1' }));
    expect(within(sidebar).getByRole('img', { name: 'Downloading update' })).toBeInTheDocument();
    act(() =>
      api.emit('updates.state', { status: 'downloading', version: '2.0.1', progress: 0.4 }),
    );
    expect(
      within(sidebar).getByRole('img', { name: 'Downloading update 40%' }),
    ).toBeInTheDocument();
    expect(within(sidebar).getByText('Downloading 40%')).toBeInTheDocument();
    expect(within(sidebar).queryByRole('button', { name: /^Restart to install/ })).toBeNull();

    act(() => api.emit('updates.state', { status: 'ready', version: '2.0.1' }));
    act(() => api.emit('updates.state', { status: 'ready', version: '2.0.1' }));
    expect(within(sidebar).queryByRole('img', { name: /Downloading update/ })).toBeNull();
    const toasts = await screen.findAllByText('Update ready');
    expect(toasts).toHaveLength(1);
    expect(screen.getByText('Version 2.0.1 has been downloaded.')).toBeInTheDocument();

    const card = within(sidebar).getByRole('button', {
      name: 'Restart to install Version 2.0.1 is ready',
    });
    await user.click(card);
    await waitFor(() => expect(api.calls.map((c) => c.channel)).toContain('updates.install'));
    await user.click(screen.getByRole('button', { name: 'Restart to install' }));
    await waitFor(() =>
      expect(api.calls.filter((c) => c.channel === 'updates.install')).toHaveLength(2),
    );
  });

  it('the collapsed sidebar keeps the update button, named for the version', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/uniqueize');
    await screen.findByRole('heading', { level: 1, name: 'Uniqueize' });
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    act(() => api.emit('updates.state', { status: 'ready', version: '2.0.1' }));
    await user.click(screen.getByRole('button', { name: 'Restart to install version 2.0.1' }));
    await waitFor(() => expect(api.calls.map((c) => c.channel)).toContain('updates.install'));
  });

  it('the command palette offers Restart to install once it is ready', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/uniqueize');
    await screen.findByRole('heading', { level: 1, name: 'Uniqueize' });
    act(() => api.emit('updates.state', { status: 'ready', version: '2.0.1' }));
    await user.keyboard('{Control>}k{/Control}');
    const palette = await screen.findByRole('dialog', { name: 'Command palette' });
    expect(within(palette).queryByRole('option', { name: /Check for updates/ })).toBeNull();
    await user.click(
      within(palette).getByRole('option', { name: /Restart to install version 2.0.1/ }),
    );
    await waitFor(() => expect(api.calls.map((c) => c.channel)).toContain('updates.install'));
  });

  it('About offers Restart to install once the update is ready', async () => {
    const user = userEvent.setup();
    const { api } = renderApp('/settings/about');
    await user.click(await screen.findByRole('button', { name: 'Check for updates' }));
    expect(await screen.findByText('You have the latest version.')).toBeInTheDocument();
    act(() => api.emit('updates.state', { status: 'ready', version: '2.0.1' }));
    const main = screen.getByRole('main');
    await user.click(
      within(main).getByRole('button', { name: 'Restart to install version 2.0.1' }),
    );
    await waitFor(() =>
      expect(api.calls.filter((c) => c.channel === 'updates.install')).toHaveLength(1),
    );
  });

  it('reports a build without updates inline', async () => {
    const user = userEvent.setup();
    renderApp('/settings/about', {}, (a) => {
      a.handlers['updates.check'] = () => {
        throw new FakeFailure(
          'UNSUPPORTED',
          'Updates are only available in installed release builds.',
        );
      };
    });
    await user.click(await screen.findByRole('button', { name: 'Check for updates' }));
    expect(
      await screen.findByText('Updates are only available in installed release builds.'),
    ).toBeInTheDocument();
  });
});

describe('Interrupted jobs (JOB-5)', () => {
  it('a failed job with code INTERRUPTED reads Interrupted', () => {
    render(
      <>
        <StatusPill status="failed" errorCode="INTERRUPTED" />
        <StatusPill status="failed" errorCode="NETWORK_ERROR" />
      </>,
    );
    expect(screen.getByText('Interrupted')).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
  });

  it('the job detail header shows Interrupted', async () => {
    renderApp('/jobs/J1', {}, (api) => {
      api.jobs = [
        {
          id: 'J1',
          type: 'uniqueize',
          status: 'failed',
          title: '2 files',
          input: { files: ['/in/a.html'], outputDir: '/out' },
          options: {},
          createdAt: Date.now(),
          error: { code: 'INTERRUPTED', message: 'The app was closed before this job finished' },
        } as unknown as JobDTO,
      ];
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The app was closed before this job finished',
    );
    expect(screen.getAllByText('Interrupted').length).toBeGreaterThan(0);
  });
});
