import { MAX_SNAPSHOTS, type CaptureState, type Result } from '@scrapper/contracts';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  CaptureToolbarApp,
  createOverlayHost,
} from '../../src/renderer/features/capture-window/CaptureToolbar';
import { FakeFailure } from './fake-api';
import { expectAxeClean } from './render-app';

const snap = (index: number) => ({
  index,
  url: `https://shop.example/step/${index + 1}`,
  title: `Step ${index + 1}`,
  thumbnailDataUrl: 'data:image/jpeg;base64,AAAA',
});

function state(over: Partial<CaptureState> = {}): CaptureState {
  return {
    jobId: 'J1',
    url: 'https://shop.example/',
    title: 'Shop',
    canGoBack: false,
    canGoForward: false,
    loading: false,
    snapshots: [],
    status: 'ready',
    ...over,
  };
}

/** A fake `window.captureApi` (the capture toolbar preload). */
function installCaptureApi(initial: CaptureState) {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  const calls: Array<{ channel: string; input: unknown }> = [];
  const handlers: Record<string, (input: unknown) => unknown> = {};
  let current = initial;
  window.captureApi = {
    platform: 'win32',
    pathForFile: () => '',
    invoke: async <T,>(channel: string, input?: unknown): Promise<Result<T>> => {
      calls.push({ channel, input });
      try {
        const custom = handlers[channel];
        const data = custom ? await custom(input) : channel === 'capture.getState' ? current : null;
        return { ok: true, data: data as T };
      } catch (e) {
        if (e instanceof FakeFailure)
          return { ok: false, error: { code: e.code, message: e.message } };
        throw e;
      }
    },
    on: (event, handler) => {
      const set = listeners.get(event) ?? new Set();
      set.add(handler);
      listeners.set(event, set);
      return () => set.delete(handler);
    },
  };
  return {
    calls,
    handlers,
    channels: () => calls.map((c) => c.channel).filter((c) => c !== 'capture.setOverlay'),
    overlay: () =>
      calls
        .filter((c) => c.channel === 'capture.setOverlay')
        .map((c) => (c.input as { open: boolean }).open),
    emit: (event: string, payload: unknown) => {
      if (event === 'capture.state') current = payload as CaptureState;
      act(() => listeners.get(event)?.forEach((l) => l(payload)));
    },
  };
}

/** jsdom has no media queries: the full button and the narrow icon button both exist. */
const finishButton = () => screen.getAllByRole('button', { name: 'Finish & process' })[0]!;

async function renderToolbar(initial = state()) {
  const api = installCaptureApi(initial);
  const utils = render(<CaptureToolbarApp />);
  await screen.findByRole('toolbar', { name: 'Capture' });
  await waitFor(() => expect(screen.getByLabelText('Address')).toHaveValue(initial.url));
  return { api, user: userEvent.setup(), ...utils };
}

describe('Capture toolbar (CAP UI)', () => {
  it('shows the address, the navigation state and the status chip', async () => {
    await renderToolbar();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Forward' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Ready');
    expect(screen.getByRole('button', { name: 'Snapshots 0' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Capture/ })).toHaveTextContent('Ctrl+B');
    await expectAxeClean();
  });

  it('follows capture.state: loading line and Stop, then captured and changed', async () => {
    const { api } = await renderToolbar();
    api.emit('capture.state', state({ loading: true, status: 'loading', canGoBack: true }));
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.getByRole('progressbar', { name: 'Loading the page' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Back' })).toBeEnabled();
    api.emit('capture.state', state({ status: 'captured', snapshots: [snap(0), snap(1)] }));
    expect(screen.getByRole('status')).toHaveTextContent('Captured · 2');
    api.emit('capture.state', state({ status: 'changed', snapshots: [snap(0), snap(1)] }));
    expect(screen.getByRole('status')).toHaveTextContent('Page changed since last capture');
    expect(screen.getByRole('button', { name: 'Snapshots 2' })).toBeInTheDocument();
  });

  it('navigation buttons call their channels', async () => {
    const { api, user } = await renderToolbar(state({ canGoBack: true, canGoForward: true }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Forward' }));
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    expect(api.channels()).toEqual([
      'capture.getState',
      'capture.back',
      'capture.forward',
      'capture.reload',
    ]);
  });

  it('Capture takes a snapshot; notices show in the status area and a capture flashes', async () => {
    const { api, user } = await renderToolbar();
    await user.click(screen.getByRole('button', { name: /Capture/ }));
    expect(api.channels()).toContain('capture.snapshot');
    api.emit('capture.notice', {
      jobId: 'J1',
      tone: 'success',
      message: 'Snapshot 1 captured',
      captured: true,
    });
    expect(screen.getByRole('status')).toHaveTextContent('Snapshot 1 captured');
    expect(screen.getByTestId('capture-flash')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('capture-flash')).not.toBeInTheDocument());
    api.emit('capture.notice', {
      jobId: 'J1',
      tone: 'info',
      message: 'Identical to snapshot 1 — not added',
    });
    expect(screen.getByRole('status')).toHaveTextContent('Identical to snapshot 1 — not added');
    expect(screen.queryByTestId('capture-flash')).not.toBeInTheDocument();
  });

  it('notices disappear after a few seconds and the chip returns', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { api } = await renderToolbar();
    api.emit('capture.notice', { jobId: 'J1', tone: 'success', message: 'Snapshot 1 captured' });
    expect(screen.getByRole('status')).toHaveTextContent('Snapshot 1 captured');
    act(() => void vi.advanceTimersByTime(2600));
    expect(screen.getByRole('status')).toHaveTextContent('Ready');
  });

  it('CAP-9: at the limit Capture is disabled with an explanation', async () => {
    const snapshots = Array.from({ length: MAX_SNAPSHOTS }, (_, i) => snap(i));
    const { api, user } = await renderToolbar(state({ snapshots, status: 'captured' }));
    const capture = screen.getByRole('button', { name: /Capture/ });
    expect(capture).toHaveAttribute('aria-disabled', 'true');
    await user.click(capture);
    expect(api.channels()).not.toContain('capture.snapshot');
    // Tooltips open on keyboard focus (the click above already focused the button).
    act(() => {
      capture.blur();
      capture.focus();
    });
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      "You've reached the limit of 50 snapshots",
    );
  });

  it('Finish with snapshots processes right away', async () => {
    const { api, user } = await renderToolbar(state({ snapshots: [snap(0)], status: 'captured' }));
    await user.click(finishButton());
    expect(api.channels()).toContain('capture.finish');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Finish with 0 snapshots asks before capturing the current page', async () => {
    const { api, user } = await renderToolbar();
    await user.click(finishButton());
    const dialog = await screen.findByRole('dialog', { name: 'No snapshots yet.' });
    expect(dialog).toHaveTextContent('Capture the current page and process it?');
    expect(within(dialog).getByRole('button', { name: 'Keep browsing' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Keep browsing' }));
    expect(api.channels()).not.toContain('capture.finish');

    await user.click(finishButton());
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Capture & process' }),
    );
    expect(api.channels()).toContain('capture.finish');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('a failed Finish shows the reason', async () => {
    const { api, user } = await renderToolbar(state({ snapshots: [snap(0)] }));
    api.handlers['capture.finish'] = () => {
      throw new FakeFailure('INTERNAL', "Couldn't capture this page: boom");
    };
    await user.click(finishButton());
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent("Couldn't capture this page: boom"),
    );
  });

  it('CAP-8: the OS close asks to process, discard or keep browsing', async () => {
    const { api, user } = await renderToolbar(state({ snapshots: [snap(0), snap(1), snap(2)] }));
    api.emit('capture.closeRequested', { jobId: 'J1', snapshots: 3 });
    const dialog = await screen.findByRole('dialog', { name: 'Process 3 snapshots?' });
    expect(within(dialog).getByRole('button', { name: 'Keep browsing' })).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Process' }));
    expect(api.channels()).toContain('capture.finish');
  });

  it('CAP-8: closing with 0 snapshots offers Capture & process; Discard cancels', async () => {
    const { api, user } = await renderToolbar();
    api.emit('capture.closeRequested', { jobId: 'J1', snapshots: 0 });
    const dialog = await screen.findByRole('dialog', { name: 'No snapshots yet.' });
    expect(within(dialog).getByRole('button', { name: 'Capture & process' })).toBeInTheDocument();
    await expectAxeClean();
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(api.channels()).toContain('capture.discard');
  });

  it('Discard capture from the overflow menu asks first', async () => {
    const { api, user } = await renderToolbar(state({ snapshots: [snap(0)] }));
    await user.click(screen.getByRole('button', { name: 'More actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Discard capture' }));
    const dialog = await screen.findByRole('dialog', { name: 'Discard this capture?' });
    expect(dialog).toHaveTextContent('The 1 snapshot will be deleted and nothing is saved.');
    await user.click(within(dialog).getByRole('button', { name: 'Keep browsing' }));
    expect(api.channels()).not.toContain('capture.discard');
  });

  it('CAP-2: the address field navigates on Enter and reports invalid addresses', async () => {
    const { api, user } = await renderToolbar();
    const address = screen.getByLabelText('Address');
    await user.click(address);
    await user.keyboard('example.org/next{Enter}');
    expect(api.calls.find((c) => c.channel === 'capture.navigate')?.input).toEqual({
      url: 'example.org/next',
    });
    api.handlers['capture.navigate'] = () => {
      throw new FakeFailure(
        'VALIDATION_ERROR',
        'Enter a web address that starts with http:// or https://',
      );
    };
    await user.clear(address);
    await user.keyboard('ftp://x{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Enter a web address that starts'),
    );
    // Escape restores the current address.
    await user.keyboard('{Escape}');
    expect(address).toHaveValue('https://shop.example/');
  });

  it('marks plain HTTP pages as not secure', async () => {
    await renderToolbar(state({ url: 'http://shop.example/' }));
    expect(screen.getByLabelText('Not secure')).toBeInTheDocument();
  });

  it('the Snapshots popover lists thumbnails and deletes one; the view stretches while it is open', async () => {
    const { api, user } = await renderToolbar(state({ snapshots: [snap(0), snap(1)] }));
    await user.click(screen.getByRole('button', { name: 'Snapshots 2' }));
    const list = await screen.findByRole('list', { name: 'Snapshots' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(list).toHaveTextContent('Step 2');
    expect(list).toHaveTextContent('https://shop.example/step/2');
    // The state counts, not the call sequence: the button's tooltip is a layer too, and on slow
    // machines its open/close interleaves with the popover's.
    await waitFor(() =>
      expect(api.overlay().at(-1), `overlay calls: ${JSON.stringify(api.overlay())}`).toBe(true),
    );
    await user.click(within(list).getByRole('button', { name: 'Delete snapshot 2' }));
    expect(api.calls.find((c) => c.channel === 'capture.removeSnapshot')?.input).toEqual({
      index: 1,
    });
    await user.keyboard('{Escape}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(api.overlay().at(-1)).toBe(false));
  });

  it('an empty Snapshots popover explains the shortcut', async () => {
    const { user } = await renderToolbar();
    await user.click(screen.getByRole('button', { name: 'Snapshots 0' }));
    expect(await screen.findByText(/No snapshots yet\. Press/)).toBeInTheDocument();
  });
});

describe('createOverlayHost', () => {
  it('opens on the first layer and closes shortly after the last one', () => {
    vi.useFakeTimers();
    const calls: boolean[] = [];
    const host = createOverlayHost((open) => calls.push(open), 100);
    const a = host.acquire();
    const b = host.acquire();
    expect(calls).toEqual([true]);
    a();
    a(); // releasing twice is harmless
    vi.advanceTimersByTime(200);
    expect(calls).toEqual([true]);
    b();
    vi.advanceTimersByTime(50);
    const c = host.acquire(); // re-opened before the delay: no flicker
    vi.advanceTimersByTime(200);
    expect(calls).toEqual([true]);
    c();
    vi.advanceTimersByTime(100);
    expect(calls).toEqual([true, false]);
  });

  it('sends nothing after dispose (the toolbar unmounted during the release delay)', () => {
    vi.useFakeTimers();
    const calls: boolean[] = [];
    const host = createOverlayHost((open) => calls.push(open), 100);
    host.acquire()();
    host.dispose();
    vi.advanceTimersByTime(200);
    expect(calls).toEqual([true]);
  });
});
