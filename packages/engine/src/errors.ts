import {
  appError,
  message,
  type AppError,
  type ErrorCode,
  type Message,
} from '@scrapper/contracts';

export { appError as appErrorOf, message };

/** The AppError of a cancelled job. */
export const cancelledError = (): AppError => appError('CANCELLED', message('errors.cancelled'));

/** An error carrying an AppError code. Thrown inside the engine, mapped at its boundary. */
export class EngineError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;
  private readonly error: AppError;

  constructor(code: ErrorCode, message: string | Message, details?: Record<string, unknown>) {
    const error = appError(code, message, details);
    super(error.message);
    this.name = 'EngineError';
    this.code = code;
    this.error = error;
    if (details) this.details = details;
  }

  toAppError(): AppError {
    return this.error;
  }
}

export function isCancelled(e: unknown): boolean {
  return e instanceof EngineError && e.code === 'CANCELLED';
}

export function toAppError(e: unknown): AppError {
  if (e instanceof EngineError) return e.toAppError();
  const text = e instanceof Error ? e.message : String(e);
  return appError('INTERNAL', message('engine.internal'), { message: text });
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new EngineError('CANCELLED', message('errors.cancelled'));
}
