import type {
  AppEvents,
  PreviewChannel,
  PreviewChannelInput,
  PreviewIpcOutputs,
} from '@scrapper/contracts';
import { ApiError } from './api';

/** Typed `window.previewApi.invoke` for the preview toolbar: resolves or throws an ApiError. */
export async function callPreview<C extends PreviewChannel>(
  channel: C,
  ...input: undefined extends PreviewChannelInput<C>
    ? [PreviewChannelInput<C>?]
    : [PreviewChannelInput<C>]
): Promise<PreviewIpcOutputs[C]> {
  const result = await window.previewApi.invoke<PreviewIpcOutputs[C]>(channel, input[0]);
  if (!result.ok) throw new ApiError(result.error);
  return result.data;
}

export function subscribePreview(handler: (state: AppEvents['preview.state']) => void): () => void {
  return window.previewApi.on('preview.state', (payload) =>
    handler(payload as AppEvents['preview.state']),
  );
}

/** The app's language changes, for the toolbar's own copy of the catalogs. */
export function subscribePreviewLanguage(
  handler: (payload: AppEvents['app.languageChanged']) => void,
): () => void {
  return window.previewApi.on('app.languageChanged', (payload) =>
    handler(payload as AppEvents['app.languageChanged']),
  );
}
