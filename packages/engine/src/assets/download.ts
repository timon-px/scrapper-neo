import { mkdir, open, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { ASSET_FOLDERS } from '@scrapper/contracts';
import { fileTypeFromBuffer } from 'file-type';
import { EngineError, isCancelled, message } from '../errors';
import { safeJoin } from '../fs/atomic';
import { fileNameFromUrl, type NameAllocator } from '../fs/names';
import type { NetClient } from '../net/client';
import { classifyAsset, typeFromExtension, typeFromMime } from './classify';
import type { AssetEntry } from './registry';

export interface DownloadContext {
  net: NetClient;
  tmpDir: string;
  signal?: AbortSignal;
  onDone: (entry: AssetEntry) => void;
}

/** SCR-ASSET-6: downloads every pending non-stylesheet asset into the temp folder. */
export async function downloadAssets(entries: AssetEntry[], ctx: DownloadContext): Promise<void> {
  const pending = entries.filter((e) => !e.isStylesheet && e.status === 'pending');
  const results = await Promise.allSettled(
    pending.map(async (entry) => {
      const tmpPath = join(ctx.tmpDir, String(entry.index));
      try {
        const res = await ctx.net.download(entry.url, tmpPath, {
          kind: 'asset',
          referer: entry.referer,
          ...(ctx.signal ? { signal: ctx.signal } : {}),
        });
        entry.attempts = res.attempts;
        entry.httpStatus = res.status;
        if (res.contentType) entry.contentType = res.contentType;
        if (res.saved) {
          entry.status = 'downloaded';
          entry.bytes = res.bytes;
          entry.tmpPath = tmpPath;
        } else {
          entry.status = 'failed';
          entry.error = `HTTP ${res.status}`;
        }
      } catch (e) {
        if (isCancelled(e)) throw e;
        entry.status = 'failed';
        entry.error = e instanceof Error ? e.message : String(e);
        const attempts = e instanceof EngineError ? e.details?.attempts : undefined;
        entry.attempts = typeof attempts === 'number' ? attempts : Math.max(1, entry.attempts);
      }
      ctx.onDone(entry);
    }),
  );
  if (ctx.signal?.aborted) throw new EngineError('CANCELLED', message('errors.cancelled'));
  const rejected = results.find((r) => r.status === 'rejected');
  if (rejected) throw (rejected as PromiseRejectedResult).reason;
}

async function sniffMime(path: string): Promise<string | undefined> {
  const handle = await open(path, 'r');
  try {
    const buf = Buffer.alloc(4100);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const result = await fileTypeFromBuffer(buf.subarray(0, bytesRead));
    return result?.mime;
  } finally {
    await handle.close();
  }
}

/**
 * SCR-ASSET-5: classifies and names assets after download, in registration order, then moves
 * downloaded files into their final folders.
 */
export async function finalizeAssets(
  entries: readonly AssetEntry[],
  jobDir: string,
  allocator: NameAllocator,
): Promise<void> {
  for (const entry of entries) {
    if (entry.isStylesheet) {
      entry.type = 'stylesheet';
      if (entry.status === 'downloaded') {
        entry.folder = ASSET_FOLDERS.stylesheet;
        entry.name = allocator.reserve(
          entry.folder,
          fileNameFromUrl(entry.url, 'stylesheet', entry.contentType),
        );
      }
      continue;
    }
    let magicMime: string | undefined;
    if (
      entry.status === 'downloaded' &&
      entry.tmpPath &&
      entry.typeHint !== 'script' &&
      entry.typeHint !== 'font' &&
      !typeFromMime(entry.contentType) &&
      !typeFromExtension(entry.url)
    ) {
      magicMime = await sniffMime(entry.tmpPath);
    }
    entry.type = classifyAsset({
      typeHint: entry.typeHint,
      contentType: entry.contentType,
      url: entry.url,
      magicMime,
    });
    if (entry.status !== 'downloaded' || !entry.tmpPath) continue;
    entry.folder = ASSET_FOLDERS[entry.type];
    entry.name = allocator.reserve(
      entry.folder,
      fileNameFromUrl(entry.url, entry.type, entry.contentType),
    );
    const target = safeJoin(jobDir, entry.folder, entry.name);
    await mkdir(safeJoin(jobDir, entry.folder), { recursive: true });
    await rename(entry.tmpPath, target);
    delete entry.tmpPath;
  }
}
