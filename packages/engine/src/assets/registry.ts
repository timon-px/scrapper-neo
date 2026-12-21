import type { AssetStatus, AssetType, JobAssetUpsert } from '@scrapper/contracts';
import type { Root } from 'postcss';
import type { CssRef } from '../css/discover';
import { assetKey } from '../url/resolve';
import type { TypeHint } from './classify';

export interface StylesheetDoc {
  root: Root;
  refs: CssRef[];
  /** Import depth: 1 for a stylesheet linked from a page. */
  depth: number;
}

export interface AssetEntry {
  /** Absolute URL without fragment (SCR-ASSET-1). */
  url: string;
  /** Registration order; names are allocated in this order. */
  index: number;
  typeHint: TypeHint;
  /** True when fetched as a stylesheet during discovery (saved as css/<name>). */
  isStylesheet: boolean;
  type?: AssetType;
  status: AssetStatus;
  httpStatus?: number;
  bytes?: number;
  contentType?: string;
  error?: string;
  attempts: number;
  referencedBy: Set<number | string>;
  /** The URL of the page that first referenced the asset (used as Referer). */
  referer: string;
  /** Temporary download location (non-stylesheets). */
  tmpPath?: string;
  folder?: string;
  name?: string;
  sheet?: StylesheetDoc;
  /** Stylesheet import depth at which this entry was first seen. */
  depth: number;
}

/** One registry per job: the same URL maps to one entry and one file. */
export class AssetRegistry {
  private readonly byUrl = new Map<string, AssetEntry>();
  private readonly order: AssetEntry[] = [];

  register(
    absUrl: string,
    typeHint: TypeHint,
    referrer: number | string,
    referer: string,
    depth = 0,
  ): AssetEntry {
    const url = assetKey(absUrl);
    let entry = this.byUrl.get(url);
    if (!entry) {
      entry = {
        url,
        index: this.order.length,
        typeHint,
        isStylesheet: typeHint === 'stylesheet',
        status: 'pending',
        attempts: 0,
        referencedBy: new Set(),
        referer,
        depth,
      };
      this.byUrl.set(url, entry);
      this.order.push(entry);
    } else if (!entry.typeHint && typeHint) {
      entry.typeHint = typeHint;
    }
    entry.referencedBy.add(referrer);
    return entry;
  }

  get(absUrl: string): AssetEntry | undefined {
    return this.byUrl.get(assetKey(absUrl));
  }

  all(): readonly AssetEntry[] {
    return this.order;
  }

  get size(): number {
    return this.order.length;
  }

  /** Local path relative to the job folder, e.g. `assets/logo.png`, or undefined when not local. */
  static localPath(entry: AssetEntry): string | undefined {
    if (entry.status !== 'downloaded' || !entry.folder || !entry.name) return undefined;
    return `${entry.folder}/${entry.name}`;
  }

  static toUpsert(entry: AssetEntry): JobAssetUpsert {
    const localPath = AssetRegistry.localPath(entry);
    return {
      url: entry.url,
      type: entry.type ?? (entry.isStylesheet ? 'stylesheet' : 'asset'),
      status: entry.status,
      attempts: entry.attempts,
      referencedBy: [...entry.referencedBy],
      ...(localPath ? { localPath } : {}),
      ...(entry.httpStatus !== undefined ? { httpStatus: entry.httpStatus } : {}),
      ...(entry.bytes !== undefined ? { bytes: entry.bytes } : {}),
      ...(entry.contentType ? { contentType: entry.contentType } : {}),
      ...(entry.error ? { error: entry.error } : {}),
    };
  }
}
