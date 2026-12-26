import type {
  AppEvents,
  CaptureChannel,
  CaptureChannelInput,
  CaptureIpcOutputs,
} from '@scrapper/contracts';
import { ApiError } from './api';

/** Typed `window.captureApi.invoke` for the capture toolbar: resolves or throws an ApiError. */
export async function callCapture<C extends CaptureChannel>(
  channel: C,
  ...input: undefined extends CaptureChannelInput<C>
    ? [CaptureChannelInput<C>?]
    : [CaptureChannelInput<C>]
): Promise<CaptureIpcOutputs[C]> {
  const result = await window.captureApi.invoke<CaptureIpcOutputs[C]>(channel, input[0]);
  if (!result.ok) throw new ApiError(result.error);
  return result.data;
}

type ToolbarEvent =
  'capture.state' | 'capture.notice' | 'capture.closeRequested' | 'app.languageChanged';

export function subscribeCapture<E extends ToolbarEvent>(
  event: E,
  handler: (payload: AppEvents[E]) => void,
): () => void {
  return window.captureApi.on(event, (payload) => handler(payload as AppEvents[E]));
}

/** The app's language changes, for the toolbar's own copy of the catalogs. */
export const subscribeCaptureLanguage = (
  handler: (payload: AppEvents['app.languageChanged']) => void,
): (() => void) => subscribeCapture('app.languageChanged', handler);
