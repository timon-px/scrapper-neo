// ED-1 acceptance 1: the Uniqueizer bundle contains no capture-window code.
// Run after `pnpm build` and `pnpm build:uniqueizer`.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const app = resolve(import.meta.dirname, '../apps/desktop');
const full = join(app, 'out');
const uniqueizer = join(app, 'out-uniqueizer');

/** Strings that exist only in Full-edition code. */
const MARKERS = [
  'scrapper.capture-window', // main: capture window module
  'Page address', // renderer: Capture screen
  'Remote requests blocked', // renderer: preview toolbar
  'Element selectors', // renderer: Filters settings
];
/** Entries the Uniqueizer build must not emit. */
const FULL_ONLY_FILES = [
  'preload/capture.cjs',
  'preload/preview.cjs',
  'renderer/capture',
  'renderer/preview',
];

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

function bundleText(dir) {
  if (!existsSync(dir)) throw new Error(`${dir} is missing: build it first.`);
  return files(dir)
    .filter((f) => /\.(c?js|html)$/.test(f))
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n');
}

const problems = [];
const fullText = bundleText(full);
const uniqueizerText = bundleText(uniqueizer);
for (const m of MARKERS) {
  // The Full build must contain the marker, or the check proves nothing.
  if (!fullText.includes(m)) problems.push(`Full build lacks the marker "${m}"`);
  if (uniqueizerText.includes(m)) problems.push(`Uniqueizer build contains "${m}"`);
}
for (const f of FULL_ONLY_FILES) {
  if (existsSync(join(uniqueizer, f))) problems.push(`Uniqueizer build contains ${f}`);
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Edition bundles OK: ${MARKERS.length} markers absent from the Uniqueizer build.`);
