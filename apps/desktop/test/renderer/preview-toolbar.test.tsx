import type { PreviewState, Result } from '@scrapper/contracts';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PreviewToolbarApp as PreviewToolbar } from '../../src/renderer/features/preview-window/PreviewToolbar';
import { FakeFailure } from './fake-api';
import { expectAxeClean } from './render-app';

const STATE: PreviewState = {
  jobId: 'J1',
  title: 'shop.example',
  pages: [
    { ordinal: 0, name: 'index.html' },
    { ordinal: 1, name: 'checkout.html' },
  ],
  ordinal: 0,
  path: 'D:\\Out\\shop\\index.html',
  blocked: [],
};

function installPreviewApi(initial: PreviewState) {
  const listeners = new Set<(p: unknown) => void>();
  const calls: Array<{ channel: string; input: unknown }> = [];
  const handlers: Record<string, (input: unknown) => unknown> = {};
  window.previewApi = {
    platform: 'win32',
    pathForFile: () => '',
    invoke: async <T,>(channel: string, input?: unknown): Promise<Result<T>> => {
      calls.push({ channel, input });
      try {
        const custom = handlers[channel];
        const data = custom ? custom(input) : channel === 'preview.getState' ? initial : null;
        return { ok: true, data: data as T };
      } catch (e) {
        if (e instanceof FakeFailure)
          return { ok: false, error: { code: e.code, message: e.message } };
        throw e;
      }
    },
    on: (_event, handler) => {
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
  };
  return {
    calls,
    handlers,
    emit: (s: PreviewState) => act(() => listeners.forEach((l) => l(s))),
  };
}

describe('preview toolbar (PRV)', () => {
  it('shows the offline badge, the page picker and a live blocked counter', async () => {
    const api = installPreviewApi(STATE);
    const user = userEvent.setup();
    render(<PreviewToolbar />);
    expect(screen.getByText('Offline preview', { selector: 'span *, span' })).toBeInTheDocument();
    const counter = await screen.findByRole('button', { name: 'Remote requests blocked: 0' });
    api.emit({ ...STATE, blocked: ['https://cdn.example/a.js', 'https://ads.example/p.gif'] });
    expect(counter).toHaveAccessibleName('Remote requests blocked: 2');
    await user.click(counter);
    const list = await screen.findByRole('list', { name: 'Blocked URLs' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['https://cdn.example/a.js', 'https://ads.example/p.gif']);
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(api.calls.map((c) => c.channel)).toContain('preview.copyBlocked');
    await expectAxeClean();
  });

  it('switches pages, opens the browser and reveals the file', async () => {
    const api = installPreviewApi(STATE);
    const user = userEvent.setup();
    render(<PreviewToolbar />);
    await user.click(await screen.findByRole('button', { name: 'Page: index.html' }));
    expect(screen.getByRole('menuitemcheckbox', { name: 'index.html' })).toBeChecked();
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'checkout.html' }));
    await user.click(screen.getByRole('button', { name: 'Open in default browser' }));
    await user.click(screen.getByRole('button', { name: 'Reveal file' }));
    await waitFor(() =>
      expect(
        api.calls.filter((c) => !['preview.getState', 'preview.setOverlay'].includes(c.channel)),
      ).toEqual([
        { channel: 'preview.showPage', input: { ordinal: 1 } },
        { channel: 'preview.openInBrowser', input: undefined },
        { channel: 'preview.reveal', input: undefined },
      ]),
    );
  });

  it('shows a single page by name and reports failures inline', async () => {
    const api = installPreviewApi({ ...STATE, pages: [STATE.pages[0]!] });
    api.handlers['preview.reveal'] = () => {
      throw new FakeFailure('FS_ERROR', 'This file no longer exists.');
    };
    const user = userEvent.setup();
    render(<PreviewToolbar />);
    expect(await screen.findByText('index.html')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Page:/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Reveal file' }));
    expect(await screen.findByRole('status')).toHaveTextContent('This file no longer exists.');
  });
});
