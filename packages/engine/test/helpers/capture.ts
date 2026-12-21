import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type {
  DocInput,
  EngineEvent,
  EngineResult,
  FilterSnapshot,
  ScrapeOptions,
} from '@scrapper/contracts';
import {
  DEFAULT_NET_SETTINGS,
  defaultFilterSnapshot,
  runScrape,
  type EngineNetSettings,
} from '../../src';

export const FIXED_NOW = () => new Date(2026, 11, 21, 14, 30, 5);

export interface CaptureRun {
  result: EngineResult;
  events: EngineEvent[];
  outputDir: string;
  dir: string;
  read(path: string): string;
  exists(path: string): boolean;
  tree(): string[];
  logs(): string[];
}

export function listTree(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(root, full).replaceAll('\\', '/'));
    }
  };
  if (existsSync(root)) walk(root);
  return out.sort();
}

export async function capture(
  url: string,
  options: Partial<ScrapeOptions> = {},
  extra: {
    documents?: DocInput[];
    net?: Partial<EngineNetSettings>;
    signal?: AbortSignal;
    filters?: FilterSnapshot;
    outputDir?: string;
    onEvent?: (e: EngineEvent) => void;
  } = {},
): Promise<CaptureRun> {
  const outputDir = extra.outputDir ?? (await mkdtemp(join(tmpdir(), 'scrapper-cap-')));
  const events: EngineEvent[] = [];
  const result = await runScrape(
    {
      input: {
        url,
        outputDir,
        options: {
          stripTrackers: true,
          replaceLinks: false,
          linkPlaceholder: '{offer}',
          computedStyles: false,
          ...options,
        },
      },
      documents: extra.documents ?? null,
      filters: extra.filters ?? defaultFilterSnapshot(),
      net: {
        ...DEFAULT_NET_SETTINGS,
        userAgent: 'ScrapperTest/1.0',
        timeoutMs: 5000,
        ...extra.net,
      },
    },
    {
      emit: (e) => {
        events.push(e);
        extra.onEvent?.(e);
      },
      ...(extra.signal ? { signal: extra.signal } : {}),
      now: FIXED_NOW,
      netDeps: { sleep: async () => undefined },
    },
  );
  const dir = result.outputDir ?? '';
  return {
    result,
    events,
    outputDir,
    dir,
    read: (p) => readFileSync(join(dir, p), 'utf8'),
    exists: (p) => existsSync(join(dir, p)),
    tree: () => listTree(dir),
    logs: () => events.flatMap((e) => (e.type === 'log' ? [`${e.level}: ${e.message}`] : [])),
  };
}

/** Collects every local reference (`./…`, `../…`) from saved HTML and CSS. */
export function localReferences(html: string): string[] {
  const refs = new Set<string>();
  for (const m of html.matchAll(
    /\s(?:src|href|poster|content|data-(?![a-z-]*srcset)[a-z-]+)="(\.\.?\/[^"]+)"/g,
  ))
    refs.add(m[1]!);
  for (const m of html.matchAll(/(?:srcset|data-srcset|data-lazy-srcset)="([^"]+)"/g)) {
    for (const part of m[1]!.split(',')) {
      const u = part.trim().split(/\s+/)[0];
      if (u?.startsWith('./') || u?.startsWith('../')) refs.add(u);
    }
  }
  for (const m of html.matchAll(/url\('(\.\.?\/[^']+)'\)/g)) refs.add(m[1]!);
  return [...refs].map((r) => r.replace(/#.*$/, ''));
}
