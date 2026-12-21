import { fileURLToPath } from 'node:url';
import { isInside } from '@scrapper/engine';

/**
 * PRV request policy for the preview partition:
 * - http(s) and ws(s) are cancelled and counted (`remote`);
 * - file:// is allowed only inside the job folder;
 * - data:, blob: and devtools: are allowed; anything else is cancelled.
 */
export function previewRequest(url: string, jobDir: string): 'allow' | 'remote' | 'deny' {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'deny';
  }
  switch (u.protocol) {
    case 'http:':
    case 'https:':
    case 'ws:':
    case 'wss:':
      return 'remote';
    case 'file:': {
      try {
        return isInside(jobDir, fileURLToPath(u)) ? 'allow' : 'deny';
      } catch {
        return 'deny';
      }
    }
    case 'data:':
    case 'blob:':
    case 'devtools:':
      return 'allow';
    default:
      return 'deny';
  }
}
