/** PART 9 §7: binary units with one decimal place (bytes stay whole). */
export function formatBytes(bytes: number, locale?: string): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 ? 0 : 1;
  return `${value.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${units[unit]}`;
}

export function formatNumber(n: number, locale?: string): string {
  return n.toLocaleString(locale);
}

/** "1.2 s", "2 min 5 s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s - m * 60)} s`;
}

/** Middle truncation for paths: `C:\Users\…\index.html`. Keeps the last segment whole. */
export function truncateMiddle(path: string, max = 48): string {
  if (path.length <= max) return path;
  const sep = path.includes('\\') && !path.includes('/') ? '\\' : '/';
  const parts = path.split(sep);
  const last = parts.pop() ?? '';
  if (last.length + 2 >= max) return `…${last.slice(-(max - 1))}`;
  let head = '';
  for (const part of parts) {
    const next = head ? `${head}${sep}${part}` : part;
    if (next.length + last.length + 3 > max) break;
    head = next;
  }
  return `${head}${sep}…${sep}${last}`;
}

/** Relative time for lists ("just now", "5 min ago", "Yesterday", date). */
export function formatRelative(ts: number, now = Date.now(), locale?: string): string {
  const diff = now - ts;
  if (diff < 45_000) return 'just now';
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} h ago`;
  if (diff < 2 * 86_400_000) return 'Yesterday';
  return new Date(ts).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
