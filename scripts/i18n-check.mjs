#!/usr/bin/env node
// `pnpm i18n:check`: validates every catalog in packages/i18n/locales against en.json, the
// source of truth (docs/I18N.md). Exits 1 on any problem:
//   - a file that is not valid JSON, or has a key twice in one object;
//   - a structure different from English (a section where English has a string, or the reverse);
//   - a missing, extra or empty translation;
//   - a plural without every category the language needs (Intl.PluralRules), or with one it has not;
//   - placeholders ({{name}}) or tags (<b>…</b>) that differ from the English string;
//   - an English key no code uses.
// Prints each language's completeness.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const localesDir = path.join(root, 'packages/i18n/locales');
/** The code that can use catalog keys. */
const SOURCE_DIRS = ['apps/desktop/src', 'packages/engine/src', 'packages/contracts/src'];
/**
 * Sections looked up as a whole rather than key by key: `issueText` (renderer) matches English
 * validation messages to their keys, so every key there is in use. `installer` becomes the Windows
 * installer's LangStrings (apps/desktop/scripts/installer-nsis.cjs).
 */
const WHOLE_SECTIONS = ['validation', 'issues', 'installer'];

const PLURAL_SUFFIXES = ['zero', 'one', 'two', 'few', 'many', 'other'];
const PLURAL_RE = new RegExp(`^(.+)_(${PLURAL_SUFFIXES.join('|')})$`);

const problems = [];
const fail = (file, message) => problems.push(`${file}: ${message}`);

/** Duplicate keys in one object, which JSON.parse silently drops. */
function duplicateKeys(text) {
  const found = [];
  const stack = [];
  let i = 0;
  const readString = () => {
    let s = '';
    i++;
    while (text[i] !== '"') {
      if (text[i] === '\\') {
        s += text[i] + text[i + 1];
        i += 2;
      } else s += text[i++];
    }
    i++;
    return s;
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '{') {
      stack.push({ keys: new Set(), path: stack.length ? stack.at(-1).pending : '' });
      i++;
    } else if (c === '}') {
      stack.pop();
      i++;
    } else if (c === '"') {
      const s = readString();
      let j = i;
      while (/\s/.test(text[j])) j++;
      const top = stack.at(-1);
      if (text[j] === ':' && top) {
        const full = top.path ? `${top.path}.${s}` : s;
        if (top.keys.has(s)) found.push(full);
        top.keys.add(s);
        top.pending = full;
      }
    } else i++;
  }
  return found;
}

function load(file) {
  const text = fs.readFileSync(path.join(localesDir, file), 'utf8');
  for (const key of duplicateKeys(text)) fail(file, `"${key}" appears twice`);
  try {
    const data = JSON.parse(text);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      fail(file, 'is not a JSON object');
      return null;
    }
    return data;
  } catch (e) {
    fail(file, `is not valid JSON (${e.message})`);
    return null;
  }
}

/** Leaf strings by dotted key; sections (objects) are recorded too, for the structure check. */
function flatten(obj, prefix = '', leaves = new Map(), sections = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') leaves.set(key, v);
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      sections.add(key);
      flatten(v, key, leaves, sections);
    } else leaves.set(key, v);
  }
  return { leaves, sections };
}

/** `history.jobs_one` → { base: 'history.jobs', category: 'one' }. */
function pluralOf(key) {
  const m = PLURAL_RE.exec(key);
  return m ? { base: m[1], category: m[2] } : null;
}

const placeholders = (s) => [...s.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)].map((m) => m[1]).sort();
const tags = (s) => [...s.matchAll(/<\/?(\w+)\s*\/?>/g)].map((m) => m[0].replace(/\s/g, '')).sort();
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

const en = load('en.json');
if (!en) {
  console.error(problems.join('\n'));
  process.exit(1);
}
const english = flatten(en);

/** English plurals: base key → the English forms (en has `one` and `other`). */
const englishPlurals = new Map();
const englishSingles = new Map();
for (const [key, value] of english.leaves) {
  if (typeof value !== 'string' || value.trim() === '') fail('en.json', `"${key}" is empty`);
  const p = pluralOf(key);
  if (p) {
    if (!englishPlurals.has(p.base)) englishPlurals.set(p.base, new Map());
    englishPlurals.get(p.base).set(p.category, value);
  } else englishSingles.set(key, value);
}
for (const [base, forms] of englishPlurals) {
  for (const c of ['one', 'other'])
    if (!forms.has(c)) fail('en.json', `plural "${base}" has no "_${c}" form`);
  for (const c of forms.keys())
    if (!['one', 'other'].includes(c))
      fail('en.json', `plural "${base}_${c}" is not an English form`);
}

// --- Every other language -------------------------------------------------------------------
const languages = fs
  .readdirSync(localesDir)
  .filter((f) => f.endsWith('.json') && f !== 'en.json')
  .map((f) => f.slice(0, -5))
  .sort();
const total = englishSingles.size + englishPlurals.size;
const completeness = [];

for (const lang of languages) {
  const file = `${lang}.json`;
  const data = load(file);
  if (!data) continue;
  const { leaves, sections } = flatten(data);
  const categories = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
  let done = 0;

  for (const s of sections)
    if (english.leaves.has(s)) fail(file, `"${s}" is a section; in English it is a string`);
  for (const s of english.sections)
    if (leaves.has(s)) fail(file, `"${s}" is a string; in English it is a section`);

  const check = (key, value, reference, plural) => {
    if (typeof value !== 'string') return fail(file, `"${key}" is not a string`);
    if (value.trim() === '') return fail(file, `"${key}" is empty`);
    const want = placeholders(reference);
    const got = placeholders(value);
    // A plural form may leave out the number ("Job deleted" for one).
    const wantHere = plural && !got.includes('count') ? want.filter((p) => p !== 'count') : want;
    if (!same(got, wantHere))
      fail(file, `"${key}" has placeholders {${got.join(', ')}}; English has {${want.join(', ')}}`);
    if (!same(tags(value), tags(reference)))
      fail(
        file,
        `"${key}" has tags ${tags(value).join(' ')}; English has ${tags(reference).join(' ')}`,
      );
  };

  for (const [key, ref] of englishSingles) {
    if (!leaves.has(key)) fail(file, `"${key}" is missing`);
    else {
      check(key, leaves.get(key), ref, false);
      done++;
    }
  }
  for (const [base, forms] of englishPlurals) {
    const ref = forms.get('other');
    let complete = true;
    for (const c of categories) {
      const key = `${base}_${c}`;
      if (!leaves.has(key)) {
        fail(file, `"${key}" is missing (${lang} plurals: ${categories.join(', ')})`);
        complete = false;
      } else check(key, leaves.get(key), ref, true);
    }
    if (complete) done++;
  }
  for (const key of leaves.keys()) {
    const p = pluralOf(key);
    if (p && englishPlurals.has(p.base)) {
      if (!categories.includes(p.category))
        fail(file, `"${key}": ${lang} has no "${p.category}" plural form`);
    } else if (!englishSingles.has(key)) fail(file, `"${key}" is not in English`);
  }
  completeness.push([lang, done]);
}

// --- Keys no code uses ----------------------------------------------------------------------
function sourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(p));
    else if (/\.(ts|tsx|mjs)$/.test(entry.name) && !entry.name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}
const used = new Set();
const prefixes = new Set(WHOLE_SECTIONS.map((s) => `${s}.`));
for (const dir of SOURCE_DIRS) {
  for (const file of sourceFiles(path.join(root, dir))) {
    const text = fs.readFileSync(file, 'utf8');
    // Any string literal that is a key (t('a.b'), message('a.b'), label: 'a.b', i18nKey="a.b").
    for (const m of text.matchAll(/['"`]([\w-]+(?:\.[\w-]+)+)['"`]/g)) used.add(m[1]);
    // A key built at run time: `status.${x}` uses every key under `status.`.
    for (const m of text.matchAll(/`([\w-]+(?:\.[\w-]+)*\.)\$\{/g)) prefixes.add(m[1]);
  }
}
const isUsed = (key) => used.has(key) || [...prefixes].some((p) => key.startsWith(p));
for (const key of [...englishSingles.keys(), ...englishPlurals.keys()]) {
  if (!isUsed(key)) fail('en.json', `"${key}" is not used in the code`);
}

// --- Report ---------------------------------------------------------------------------------
console.log(`en: ${total} strings (source)`);
for (const [lang, done] of completeness) {
  const pct = ((done / total) * 100).toFixed(1);
  console.log(`${lang}: ${done}/${total} (${pct}%)`);
}
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log('\nAll catalogs are complete and consistent.');
