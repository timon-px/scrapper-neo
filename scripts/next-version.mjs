#!/usr/bin/env node
// Release workflow: prints the next version. Usage: node scripts/next-version.mjs <current> <bump>
// <bump> is patch, minor, major (a pre-release such as 2.1.0-beta.1 becomes 2.1.0 on patch/minor/
// major of its own base), or an exact X.Y.Z[-pre] that must be greater than <current>.
import { pathToFileURL } from 'node:url';

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function parse(v) {
  const m = SEMVER.exec(v);
  if (!m) throw new Error(`Not a version: ${v}`);
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] };
}

/** Semver order (pre-release identifiers compared field by field). */
export function compare(a, b) {
  const x = parse(a);
  const y = parse(b);
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] - y[k];
  if (!x.pre || !y.pre) return (x.pre ? -1 : 0) - (y.pre ? -1 : 0);
  const p = x.pre.split('.');
  const q = y.pre.split('.');
  for (let i = 0; i < Math.max(p.length, q.length); i++) {
    if (p[i] === undefined) return -1;
    if (q[i] === undefined) return 1;
    const n = /^\d+$/.test(p[i]);
    const m = /^\d+$/.test(q[i]);
    if (n && m && +p[i] !== +q[i]) return +p[i] - +q[i];
    if (n !== m) return n ? -1 : 1;
    if (p[i] !== q[i]) return p[i] < q[i] ? -1 : 1;
  }
  return 0;
}

export function nextVersion(current, bump) {
  const c = parse(current);
  const base = `${c.major}.${c.minor}.${c.patch}`;
  switch (bump) {
    case 'patch':
      return c.pre ? base : `${c.major}.${c.minor}.${c.patch + 1}`;
    case 'minor':
      return c.pre && c.patch === 0 ? base : `${c.major}.${c.minor + 1}.0`;
    case 'major':
      return c.pre && c.minor === 0 && c.patch === 0 ? base : `${c.major + 1}.0.0`;
    default: {
      const v = bump.replace(/^v/, '');
      parse(v);
      if (compare(v, current) <= 0) throw new Error(`${v} is not greater than ${current}`);
      return v;
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [current, bump] = process.argv.slice(2);
  try {
    console.log(nextVersion(current ?? '', (bump ?? '').trim()));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
