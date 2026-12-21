import type { Result } from '@scrapper/contracts';

export interface PreloadApi {
  invoke<T = unknown>(channel: string, input?: unknown): Promise<Result<T>>;
  on(event: string, handler: (payload: unknown) => void): () => void;
  readonly platform: string;
  /** The file-system path of a dropped or picked File ('' when it has none). */
  pathForFile(file: File): string;
}
