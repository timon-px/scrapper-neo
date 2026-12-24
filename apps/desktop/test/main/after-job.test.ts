import type { JobDTO, JobOutput, Settings } from '@scrapper/contracts';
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

function harness(
  mode: Settings['general']['afterJob'],
  focused = false,
  outputs: JobOutput[] = [],
) {
  const events: string[] = [];
  let click: (() => void) | undefined;
  const after = new AfterJob({
    afterJob: () => mode,
    isFocused: () => focused,
    notify: (n) => {
      events.push(`notify:${n.title}|${n.body}`);
      click = n.onClick;
    },
    openFolder: (p, reveal) => events.push(`${reveal ? 'reveal' : 'open'}:${p}`),
    outputs: () => outputs,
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

  it('opens the copy of a one-site uniqueize job, and shows an archive copy in its folder', () => {
    const copy = (path: string) => ({ kind: 'uniqueized', status: 'ok', path }) as JobOutput;
    const unq = (sources: string[]) =>
      job({ type: 'uniqueize', input: { sources } as JobDTO['input'], outputDir: '/out' });
    const one = harness('openFolder', false, [copy('/out/landing-unique')]);
    one.after.onJobUpdated(unq(['/s/landing']));
    expect(one.events).toEqual(['open:/out/landing-unique']);
    const zip = harness('openFolder', false, [copy('/out/offer-unique.ZIP')]);
    zip.after.onJobUpdated(unq(['/s/offer.zip']));
    expect(zip.events).toEqual(['reveal:/out/offer-unique.ZIP']);
    const two = harness('openFolder', false, [copy('/out/a-unique'), copy('/out/b-unique')]);
    two.after.onJobUpdated(unq(['/s/a', '/s/b']));
    expect(two.events).toEqual(['open:/out']);
    // Copies next to sites in different folders: no one folder, so a notification instead.
    const spread = harness('openFolder', false, [copy('/s/a-unique'), copy('/t/b-unique')]);
    spread.after.onJobUpdated({
      ...unq(['/s/a', '/t/b']),
      input: { sources: ['/s/a', '/t/b'], nextToSources: true } as JobDTO['input'],
    });
    expect(spread.events).toEqual(['notify:Uniqueize finished|example.com']);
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
