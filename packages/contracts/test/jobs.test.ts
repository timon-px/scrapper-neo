import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENAME_EXTENSIONS,
  IpcInputs,
  ScrapeInput,
  UniqueizeAdvanced,
  UniqueizeInput,
  UniqueizeOptions,
  canTransition,
  hasJobFolder,
  jobFolderTarget,
  outputNameError,
  parentOf,
} from '../src';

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

  it('rejects duplicate uniqueize sites and empty lists, and fills option defaults', () => {
    const options = UniqueizeOptions.parse({});
    const parse = (sources: string[]) =>
      UniqueizeInput.safeParse({ sources, outputDir: '/o', options });
    expect(parse(['/a', '/a']).success).toBe(false);
    expect(parse([]).success).toBe(false);
    expect(parse(['/a', '/b.zip']).success).toBe(true);
    expect(parse(Array.from({ length: 101 }, (_, i) => `/s${i}`)).success).toBe(false);
    expect(options).toEqual({
      transforms: { colorJitter: true, homoglyphs: false },
      onCollision: 'overwrite',
      advanced: {
        excludedFolders: ['send'],
        randomAttrProbability: 0.3,
        renameFileExtensions: [...DEFAULT_RENAME_EXTENSIONS],
        keepFilenames: ['favicon.ico'],
      },
    });
  });

  it('accepts result names every system can write, for sites in the job only', () => {
    expect(outputNameError('spring sale')).toBeNull();
    expect(outputNameError('landing-unique-2')).toBeNull();
    expect(outputNameError('')).toBe('Enter a name');
    expect(outputNameError(' x')).toBe("A name can't start or end with a space");
    expect(outputNameError('a/b')).toBe('A name can\'t contain < > : " / \\ | ? or *');
    expect(outputNameError('a\\b')).not.toBeNull();
    expect(outputNameError('a:b')).not.toBeNull();
    expect(outputNameError('tab\there')).not.toBeNull();
    expect(outputNameError('..')).toBe("A name can't end with a dot");
    expect(outputNameError('name.')).toBe("A name can't end with a dot");
    expect(outputNameError('CON')).toBe('Windows reserves this name');
    expect(outputNameError('lpt1.txt')).toBe('Windows reserves this name');
    expect(outputNameError('console')).toBeNull();
    expect(outputNameError('x'.repeat(121))).toBe('Use at most 120 characters');

    const options = UniqueizeOptions.parse({});
    const parse = (outputNames: Record<string, string>) =>
      UniqueizeInput.safeParse({ sources: ['/a', '/b'], outputDir: '/o', options, outputNames });
    expect(parse({ '/a': 'one', '/b': 'two' }).success).toBe(true);
    expect(parse({ '/c': 'one' }).error?.issues[0]).toMatchObject({
      path: ['outputNames', '/c'],
      message: 'Not a site in this job',
    });
    expect(parse({ '/a': 'Same', '/b': 'same' }).error?.issues[0]?.message).toBe(
      'Another site already has this name',
    );
    expect(parse({ '/a': 'a/b' }).success).toBe(false);
    // Copies saved next to their sites clash only within one folder.
    const nextTo = (sources: string[], outputNames: Record<string, string>) =>
      UniqueizeInput.safeParse({
        sources,
        outputDir: '/o',
        options,
        outputNames,
        nextToSources: true,
      }).success;
    expect(nextTo(['/x/a', '/y/b'], { '/x/a': 'same', '/y/b': 'Same' })).toBe(true);
    expect(nextTo(['/x/a', '/x/b'], { '/x/a': 'same', '/x/b': 'Same' })).toBe(false);
    expect(parentOf('C:\\sites\\landing')).toBe('C:\\sites');
    expect(parentOf('/home/me/site/')).toBe('/home/me');
    expect(parentOf('/site')).toBe('/');
  });

  it('gives a job one folder to open unless its copies sit next to sites in several folders', () => {
    const unq = (sources: string[], nextToSources?: boolean) =>
      ({
        type: 'uniqueize',
        outputDir: '/x',
        input: { sources, ...(nextToSources ? { nextToSources } : {}) },
      }) as never;
    expect(hasJobFolder(unq(['/x/a', '/y/b']))).toBe(true);
    expect(hasJobFolder(unq(['/x/a', '/x/b.zip'], true))).toBe(true);
    expect(hasJobFolder(unq(['/x/a', '/y/b'], true))).toBe(false);
    expect(hasJobFolder({ type: 'scrape', outputDir: undefined, input: {} } as never)).toBe(false);
    expect(jobFolderTarget(unq(['/x/a', '/y/b'], true), [])).toBeNull();
  });

  it('migrates old uniqueize options and checks the advanced settings', () => {
    // A 2.0.5 preset: its retired transform switches are dropped, the rest gets defaults.
    const old = UniqueizeOptions.parse({
      transforms: { ogMeta: true, colorJitter: false, homoglyphs: true, textRewrite: false },
      linkPlaceholder: '{offer}',
      onCollision: 'suffix',
    });
    expect(old).toEqual({
      ...UniqueizeOptions.parse({}),
      transforms: { colorJitter: false, homoglyphs: true },
      onCollision: 'suffix',
    });
    const advanced = (a: object) => UniqueizeAdvanced.safeParse(a);
    expect(advanced({ randomAttrProbability: 1.5 }).success).toBe(false);
    expect(advanced({ randomAttrProbability: 0 }).success).toBe(true);
    const never = advanced({ renameFileExtensions: ['png', '.CSS'] });
    expect(never.success).toBe(false);
    expect(never.error?.issues[0]?.message).toBe('Pages, styles and scripts are never renamed');
    expect(advanced({ excludedFolders: Array(51).fill('x') }).success).toBe(false);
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
