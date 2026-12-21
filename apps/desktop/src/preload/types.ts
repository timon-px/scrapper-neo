import type { Result } from '@scrapper/contracts';

export interface PreloadApi {
  invoke<T = unknown>(channel: string, input?: unknown): Promise<Result<T>>;
  on(event: string, handler: (payload: unknown) => void): () => void;
  readonly platform: string;
}
