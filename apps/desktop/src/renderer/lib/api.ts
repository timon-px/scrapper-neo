import type {
  AppError,
  AppEventName,
  AppEvents,
  Channel,
  ChannelInput,
  IpcOutputs,
} from '@scrapper/contracts';

/** An IPC call that returned `{ok:false}`. */
export class ApiError extends Error {
  readonly code: AppError['code'];
  readonly details: Record<string, unknown> | undefined;

  constructor(error: AppError) {
    super(error.message);
    this.name = 'ApiError';
    this.code = error.code;
    this.details = error.details;
  }

  /** Field-level issues from a VALIDATION_ERROR. */
  get issues(): Array<{ path: Array<string | number>; message: string }> {
    const issues = this.details?.issues;
    return Array.isArray(issues)
      ? (issues as Array<{ path: Array<string | number>; message: string }>)
      : [];
  }
}

/** Typed `window.api.invoke`: resolves with the data or throws an ApiError. */
export async function call<C extends Channel>(
  channel: C,
  ...input: undefined extends ChannelInput<C> ? [ChannelInput<C>?] : [ChannelInput<C>]
): Promise<IpcOutputs[C]> {
  const result = await window.api.invoke<IpcOutputs[C]>(channel, input[0]);
  if (!result.ok) throw new ApiError(result.error);
  return result.data;
}

/** Subscribes to a main → renderer event; returns the unsubscribe function. */
export function subscribe<E extends AppEventName>(
  event: E,
  handler: (payload: AppEvents[E]) => void,
): () => void {
  return window.api.on(event, (payload) => handler(payload as AppEvents[E]));
}
