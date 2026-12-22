// Invoke channel names (kept free of imports so the entry file can load them cheaply).
export const APP_INVOKE_CHANNEL = 'api';
export const PREVIEW_INVOKE_CHANNEL = 'preview-api';
export const CAPTURE_INVOKE_CHANNEL = 'capture-api';
export const INVOKE_CHANNELS = [
  APP_INVOKE_CHANNEL,
  CAPTURE_INVOKE_CHANNEL,
  PREVIEW_INVOKE_CHANNEL,
] as const;
