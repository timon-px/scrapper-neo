/** Site uniqueizer constants (UNIQUEIZER_INTEGRATION_PROMPT §2–§4). */

/** Prefixes of every marker the uniqueizer adds: `data-coz`, `coz-123`, `logo-coz-123.png`. */
export const PREFIXES = ['coz', 'moz', 'loz', 'taz', 'kaz'] as const;

/** Our data attributes (`data-coz` … `data-kaz`). */
export const OUR_DATA_ATTRS: ReadonlySet<string> = new Set(PREFIXES.map((p) => `data-${p}`));
/** Our classes: `<prefix>-<digits>`, e.g. `kaz-042`. */
export const OUR_CLASS_RE = new RegExp(`^(?:${PREFIXES.join('|')})-\\d+$`);
/** Our suffix at the end of a folder name or right before a file's extension. */
export const OUR_SUFFIX_RE = new RegExp(`-(?:${PREFIXES.join('|')})-\\d{3}$`);

/** Elements the markup rules skip (their children are still visited). */
export const SKIPPED_TAGS: ReadonlySet<string> = new Set([
  'html',
  'head',
  'body',
  'script',
  'style',
  'noscript',
]);
/** Containers that get one of our classes when they already have a class. */
export const CONTAINER_TAGS: ReadonlySet<string> = new Set([
  'div',
  'nav',
  'aside',
  'footer',
  'header',
  'section',
  'article',
  'main',
]);

/** Bodies of the injected scripts: harmless placeholders, kept as one swappable constant. */
export const SCRIPT_POOL = [
  'window.__uq=window.__uq||{};window.__uq.t=Date.now();',
  "(function(){var k='uq_'+Math.random().toString(36).slice(2);})();",
  "document.addEventListener('DOMContentLoaded',function(){});",
  '(function(){try{var s=Math.floor(Math.random()*1e6);}catch(e){}})();',
  'window.__uqSeed=(window.__uqSeed||0)+1;',
] as const;

/** `index.html` at any depth. */
export const INDEX_FILE = 'index.html';
/** The clean copy kept next to each `index.html`. */
export const BACKUP_FILE = 'index-original.html';
/** Backups of earlier runs: `index-original.html` (order 0) and `index-original-N.html` (N). */
export const BACKUP_RE = /^index-original(?:-(\d+))?\.html$/i;

/** Per-source limits: a site is read into memory, so archives and folders are capped. */
export const MAX_SITE_FILES = 20_000;
export const MAX_SITE_BYTES = 512 * 1024 * 1024;
/** Upper bound for one zip file on disk. */
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;

/** Media and fonts that compress poorly: stored, not deflated, in output archives. */
export const STORED_EXTENSIONS: ReadonlySet<string> = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'avif',
  'apng',
  'mp4',
  'webm',
  'ogg',
  'ogv',
  'mp3',
  'm4a',
  'woff',
  'woff2',
  'zip',
  'gz',
]);

/** T5: words culori accepts but that are not concrete colours. */
export const NON_COLOR_KEYWORDS = new Set([
  'transparent',
  'currentcolor',
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'none',
]);

/** T5: colour functions. */
export const COLOR_FUNCTIONS = new Set([
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
]);
