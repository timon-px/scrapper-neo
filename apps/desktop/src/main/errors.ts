import {
  appError,
  err,
  message,
  type AppError,
  type ErrorCode,
  type Message,
  type Result,
} from '@scrapper/contracts';

/** A failure with a user-facing message; the IPC router turns it into `{ok:false, error}`. */
export class AppFailure extends Error {
  private readonly error: AppError;

  constructor(
    readonly code: ErrorCode,
    message: string | Message,
    readonly details?: Record<string, unknown>,
  ) {
    const error = appError(code, message, details);
    super(error.message);
    this.name = 'AppFailure';
    this.error = error;
  }

  toAppError(): AppError {
    return this.error;
  }
}

export function fail(
  code: ErrorCode,
  message: string | Message,
  details?: Record<string, unknown>,
): never {
  throw new AppFailure(code, message, details);
}

export function isAppFailure(e: unknown): e is AppFailure {
  return e instanceof AppFailure;
}

/** Maps Zod issues to the `details.issues` shape of a VALIDATION_ERROR. */
export function zodIssues(
  issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>,
): Array<{ path: Array<string | number>; message: string }> {
  return issues.map((i) => ({
    path: i.path.map((p) => (typeof p === 'number' ? p : String(p))),
    message: i.message,
  }));
}

export function toResult<T>(e: unknown): Result<T> {
  if (isAppFailure(e)) return { ok: false, error: e.toAppError() };
  return err('INTERNAL', message('errors.internal'));
}
