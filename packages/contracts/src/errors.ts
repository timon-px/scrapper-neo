import { englishText, isMessage, type Message, type MessageParams } from '@scrapper/i18n/english';

export { message, type Message, type MessageKey, type MessageParams } from '@scrapper/i18n/english';

export const ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CONFLICT',
  'NETWORK_ERROR',
  'HTTP_ERROR',
  'LIMIT_EXCEEDED',
  'FS_ERROR',
  'PERMISSION_DENIED',
  'CANCELLED',
  'INTERRUPTED',
  'ENGINE_CRASHED',
  'UNSUPPORTED',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export interface AppError {
  code: ErrorCode;
  /** User-facing, plain English, actionable; also what the logs record. */
  message: string;
  /** The translation of `message` (docs/I18N.md): the UI shows `t(key, params)` when it has the key. */
  key?: string;
  params?: MessageParams;
  details?: Record<string, unknown>;
}

/** An AppError from plain English or from a translatable message. */
export function appError(
  code: ErrorCode,
  message: string | Message,
  details?: Record<string, unknown>,
): AppError {
  const base: AppError = isMessage(message)
    ? {
        code,
        message: englishText(message.key, message.params),
        key: message.key,
        ...(message.params ? { params: message.params } : {}),
      }
    : { code, message };
  return details ? { ...base, details } : base;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: AppError };

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });
export const err = <T = never>(
  code: ErrorCode,
  message: string | Message,
  details?: Record<string, unknown>,
): Result<T> => ({ ok: false, error: appError(code, message, details) });
