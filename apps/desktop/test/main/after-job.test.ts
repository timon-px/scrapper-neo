import type { JobDTO, Settings } from '@scrapper/contracts';
import { describe, expect, it } from 'vitest';
import { AfterJob, notificationFor } from '../../src/main/after-job';

function job(over: Partial<JobDTO> = {}): JobDTO {
  return {
    id: 'J1',
    type: 'scrape',
    mode: 'static',
    status: 'succeeded',
    title: 'example.com',
    input: {} as JobDTO['input'],
    options: {},
    outputDir: '/out/example.com_2026',
    createdAt: 1,
    ...over,
  };
}

function harness(mode: Settings['general']['afterJob'], focused = false) {
  const events: string[] = [];
  let click: (() => void) | undefined;
  const after = new AfterJob({
    afterJob: () => mode,
    isFocused: () => focused,
    notify: (n) => {
      events.push(`notify:${n.title}|${n.body}`);
      click = n.onClick;
    },
    openFolder: (p) => events.push(`open:${p}`),
    showJob: (id) => events.push(`show:${id}`),
  });
  return { after, events, click: () => click?.() };
}

describe('after-job behaviour (JOB-6)', () => {
  it('notifies once when the window is not focused, and the click opens the job', () => {
    const h = harness('notify');
    h.after.onJobUpdated(job({ status: 'running' }));
    h.after.onJobUpdated(job());
    h.after.onJobUpdated(job());
    expect(h.events).toEqual(['notify:Capture finished|example.com']);
    h.click();
    expect(h.events).toContain('show:J1');
  });

  it('does not notify when an app window is focused (the toast is enough)', () => {
    const h = harness('notify', true);
    h.after.onJobUpdated(job());
    expect(h.events).toEqual([]);
  });

  it('opens the output folder in openFolder mode, but not for a failed job', () => {
    const h = harness('openFolder');
    h.after.onJobUpdated(job({ status: 'partial' }));
    expect(h.events).toEqual(['open:/out/example.com_2026']);
    h.after.onJobUpdated(
      job({ id: 'J2', status: 'failed', error: { code: 'NETWORK_ERROR', message: 'No route' } }),
    );
    expect(h.events).toEqual(['open:/out/example.com_2026', 'notify:Capture failed|No route']);
  });

  it('does nothing in nothing mode and ignores cancelled jobs', () => {
    const h = harness('nothing');
    h.after.onJobUpdated(job());
    const n = harness('notify');
    n.after.onJobUpdated(job({ status: 'cancelled' }));
    expect([...h.events, ...n.events]).toEqual([]);
  });

  it('handles a job again after it becomes active again', () => {
    const h = harness('notify');
    h.after.onJobUpdated(job());
    h.after.onJobUpdated(job({ status: 'running' }));
    h.after.onJobUpdated(job());
    expect(h.events).toHaveLength(2);
  });

  it('words notifications per type and outcome', () => {
    expect(
      notificationFor(job({ type: 'uniqueize', title: '3 files', status: 'partial' })),
    ).toEqual({
      title: 'Uniqueize finished with problems',
      body: '3 files',
    });
  });
});
