import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { PreviewIpcInputs } from '@scrapper/contracts';
import { describe, expect, it } from 'vitest';
import { registerPreviewHandlers } from '../../src/main/ipc/handlers';
import { IpcRouter, type InvokeEvent } from '../../src/main/ipc/router';
import { previewRequest } from '../../src/main/preview/policy';

const JOB = join(process.cwd(), 'out-job');
const inJob = (p: string) => pathToFileURL(join(JOB, p)).href;

describe('preview request policy (PRV-2)', () => {
  it('blocks and counts every remote request', () => {
    for (const u of [
      'https://cdn.example/a.js',
      'http://127.0.0.1:8080/',
      'ws://example.com/socket',
      'wss://example.com/socket',
    ]) {
      expect(previewRequest(u, JOB)).toBe('remote');
    }
  });

  it('allows files inside the job folder only', () => {
    expect(previewRequest(inJob('index.html'), JOB)).toBe('allow');
    expect(previewRequest(inJob('assets/a b.png'), JOB)).toBe('allow');
    expect(previewRequest(inJob('../secrets.txt'), JOB)).toBe('deny');
    expect(previewRequest(pathToFileURL(join(JOB + '-other', 'x.html')).href, JOB)).toBe('deny');
  });

  it('allows inline schemes and denies anything else', () => {
    expect(previewRequest('data:image/png;base64,AA==', JOB)).toBe('allow');
    expect(previewRequest('blob:file:///abc', JOB)).toBe('allow');
    expect(previewRequest('devtools://devtools/x', JOB)).toBe('allow');
    expect(previewRequest('ftp://example.com/x', JOB)).toBe('deny');
    expect(previewRequest('chrome://settings', JOB)).toBe('deny');
    expect(previewRequest('not a url', JOB)).toBe('deny');
  });
});

describe('preview toolbar channels (PRV)', () => {
  const toolbar: InvokeEvent = {
    sender: { id: 9 },
    senderFrame: { url: 'file:///app/out/renderer/preview/index.html' },
  };
  const app: InvokeEvent = {
    sender: { id: 1 },
    senderFrame: { url: 'file:///app/out/renderer/app/index.html' },
  };
  const calls: string[] = [];
  const router = new IpcRouter({
    edition: 'full',
    senders: {
      isAppFrame: (u) => u.includes('/renderer/app/'),
      isCaptureToolbar: () => false,
      isPreviewToolbar: (id) => id === 9,
    },
    onError: () => undefined,
  });
  registerPreviewHandlers(router, {
    state: (id: number) => {
      calls.push(`state:${id}`);
      return { jobId: 'j', title: 't', pages: [], ordinal: 0, path: '/p', blocked: [] };
    },
    forToolbar: (id: number) =>
      ({
        show: (o: number) => void calls.push(`show:${id}:${o}`),
        setOverlay: (open: boolean) => void calls.push(`overlay:${open}`),
      }) as never,
    openInBrowser: async () => void calls.push('browser'),
    reveal: () => void calls.push('reveal'),
    copyBlocked: () => void calls.push('copy'),
  } as never);

  it('accepts every preview channel from the preview toolbar only', async () => {
    const inputs: Record<string, unknown> = {
      'preview.showPage': { ordinal: 1 },
      'preview.setOverlay': { open: true },
    };
    for (const channel of Object.keys(PreviewIpcInputs)) {
      expect(await router.dispatchPreview(toolbar, channel, inputs[channel])).toMatchObject({
        ok: true,
      });
      expect(await router.dispatchPreview(app, channel, inputs[channel])).toMatchObject({
        ok: false,
        error: { code: 'PERMISSION_DENIED' },
      });
    }
    expect(calls).toEqual(
      expect.arrayContaining(['state:9', 'show:9:1', 'overlay:true', 'browser', 'reveal', 'copy']),
    );
  });

  it('validates input and rejects unknown channels', async () => {
    expect(
      await router.dispatchPreview(toolbar, 'preview.showPage', { ordinal: -1 }),
    ).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    expect(await router.dispatchPreview(toolbar, 'preview.nope', undefined)).toMatchObject({
      ok: false,
      error: { code: 'VALIDATION_ERROR' },
    });
  });

  it('the preview toolbar cannot call app channels', async () => {
    const disguised: InvokeEvent = { sender: { id: 9 }, senderFrame: app.senderFrame };
    expect(await router.dispatch(disguised, 'settings.get', undefined)).toMatchObject({
      ok: false,
      error: { code: 'PERMISSION_DENIED' },
    });
  });
});
