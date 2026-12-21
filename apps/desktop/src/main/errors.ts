import { err, type AppError, type ErrorCode, type Result } from '@scrapper/contracts';

/** A failure with a user-facing message; the IPC router turns it into `{ok:false, error}`. */
export class AppFailure extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppFailure';
  }

  toAppError(): AppError {
    return this.details
      ? { code: this.code, message: this.message, details: this.details }
      : { code: this.code, message: this.message };
  }
}

export function fail(code: ErrorCode, message: string, details?: Record<string, unknown>): never {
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
  return err('INTERNAL', 'Something went wrong. Details are in the log.');
}
