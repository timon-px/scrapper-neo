import { describe, expect, it } from 'vitest';
import { IpcInputs, ScrapeInput, UniqueizeInput, canTransition } from '../src';

const scrape = {
  url: 'example.com',
  mode: 'static' as const,
  outputDir: '/tmp/out',
  options: {
    stripTrackers: true,
    replaceLinks: false,
    linkPlaceholder: '{offer}',
    computedStyles: false,
  },
};

describe('job contracts', () => {
  it('accepts a valid scrape input', () => {
    expect(ScrapeInput.safeParse(scrape).success).toBe(true);
  });

  it('rejects computed styles in static mode', () => {
    const r = ScrapeInput.safeParse({
      ...scrape,
      options: { ...scrape.options, computedStyles: true },
    });
    expect(r.success).toBe(false);
  });

  it('rejects duplicate uniqueize files and empty lists', () => {
    const options = {
      transforms: {
        ogMeta: true,
        dataAttr: true,
        imgAlt: true,
        cacheBust: true,
        colorJitter: true,
        classSalt: true,
        hiddenDivs: true,
        consoleMarker: true,
        replaceLinks: false,
        homoglyphs: false,
        textRewrite: false,
      },
      linkPlaceholder: '{offer}',
      onCollision: 'overwrite' as const,
    };
    expect(
      UniqueizeInput.safeParse({ files: ['/a', '/a'], outputDir: '/o', options }).success,
    ).toBe(false);
    expect(UniqueizeInput.safeParse({ files: [], outputDir: '/o', options }).success).toBe(false);
    expect(UniqueizeInput.safeParse({ files: ['/a'], outputDir: '/o', options }).success).toBe(
      true,
    );
  });

  it('follows the JOB-2 state machine', () => {
    expect(canTransition('queued', 'running')).toBe(true);
    expect(canTransition('queued', 'awaiting_capture')).toBe(true);
    expect(canTransition('awaiting_capture', 'running')).toBe(true);
    expect(canTransition('running', 'partial')).toBe(true);
    expect(canTransition('running', 'queued')).toBe(false);
    expect(canTransition('cancelled', 'running')).toBe(false);
    expect(canTransition('failed', 'succeeded')).toBe(false);
  });

  it('validates app.openExternal URLs', () => {
    expect(IpcInputs['app.openExternal'].safeParse({ url: 'file:///etc/passwd' }).success).toBe(
      false,
    );
    expect(IpcInputs['app.openExternal'].safeParse({ url: 'https://example.com' }).success).toBe(
      true,
    );
  });
});
