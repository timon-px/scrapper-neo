import type { AppError, ErrorCode } from '@scrapper/contracts';

/** An error carrying an AppError code. Thrown inside the engine, mapped at its boundary. */
export class EngineError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
    if (details) this.details = details;
  }

  toAppError(): AppError {
    return this.details
      ? { code: this.code, message: this.message, details: this.details }
      : { code: this.code, message: this.message };
  }
}

export function isCancelled(e: unknown): boolean {
  return e instanceof EngineError && e.code === 'CANCELLED';
}

export function toAppError(e: unknown): AppError {
  if (e instanceof EngineError) return e.toAppError();
  const message = e instanceof Error ? e.message : String(e);
  return {
    code: 'INTERNAL',
    message: 'Something went wrong inside the engine.',
    details: { message },
  };
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new EngineError('CANCELLED', 'The job was cancelled.');
}
