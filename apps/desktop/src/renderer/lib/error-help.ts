import type { ErrorCode } from '@scrapper/contracts';

/** PART 9 §6.3: "What you can try" suggestions per error code. */
const HELP: Partial<Record<ErrorCode, string[]>> = {
  NETWORK_ERROR: [
    'Check that the address is correct and the site opens in a browser.',
    'Check your internet connection and the proxy in Settings → Network.',
    'Try again in a few minutes.',
  ],
  HTTP_ERROR: [
    'Open the address in a browser to see what the server returns.',
    'The page may need a login; use Interactive mode to capture it after signing in.',
  ],
  LIMIT_EXCEEDED: [
    'Raise the size limits in Settings → Network.',
    'Turn on Strip trackers to skip large third-party scripts.',
  ],
  FS_ERROR: [
    'Check that the output folder exists and that you can write to it.',
    'Free some disk space, then re-run the job.',
  ],
  PERMISSION_DENIED: ['Choose an output folder in your user folder, then re-run the job.'],
  VALIDATION_ERROR: ['Check the address and the options, then re-run the job.'],
  NOT_FOUND: ['The input was moved or deleted. Pick it again and start a new job.'],
  INTERRUPTED: ['Re-run the job. Nothing from the interrupted run was kept.'],
  ENGINE_CRASHED: [
    'Re-run the job.',
    'If it keeps failing, open the logs folder from Settings → About and send the log to support.',
  ],
  INTERNAL: [
    'Re-run the job.',
    'If it keeps failing, use Copy details and send them with the log to support.',
  ],
};

const FALLBACK = ['Re-run the job.', 'Use Copy details to share what happened.'];

export function whatYouCanTry(code: string | undefined): string[] {
  return (code && HELP[code as ErrorCode]) || FALLBACK;
}
