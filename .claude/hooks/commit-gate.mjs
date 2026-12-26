// PreToolUse hook (Bash, PowerShell): runs the quick gates before Claude makes a commit.
// Prettier and ESLint check the files being committed; i18n:check and typecheck run when code or
// catalogs changed. Tests are not run here. Exit 2 blocks the commit and shows what failed; an
// error in the hook itself lets the commit through with a warning, and CI remains the backstop.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** `git commit`, with global options such as `-C dir` or `-c key=value` before the subcommand. */
const GIT_COMMIT = /\bgit(?:\.exe)?(?:\s+-{1,2}[\w-]+(?:[ =](?!commit\b)\S+)?)*\s+commit(?![\w-])/;
const MAX_FILES = 200;
const MAX_OUTPUT = 4000;

const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const command = input.tool_input?.command ?? '';
if (!GIT_COMMIT.test(command)) process.exit(0);

const cwd = input.cwd ?? process.cwd();
const git = (...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed: ${r.stderr}`);
  return r.stdout.split('\0').filter(Boolean);
};

const root = git('rev-parse', '--show-toplevel')[0].trim();
// Only this repository: a commit elsewhere has other rules.
if (!fs.existsSync(path.join(root, 'scripts/i18n-check.mjs'))) process.exit(0);

const diff = (...args) => git('-C', root, 'diff', '--name-only', '-z', '--diff-filter=d', ...args);
let files = diff('--cached');
// The command may stage more itself (`git add … && git commit`, `git commit -a`), or name files.
const stagesMore = /\bgit\b[^;&|]*\s(?:add|stage)\b|\scommit\b[^;&|]*\s(?:-[a-z]*a[a-z]*|--all)\b/;
if (files.length === 0 || stagesMore.test(command)) {
  const untracked = git('-C', root, 'ls-files', '--others', '--exclude-standard', '-z');
  files = [...new Set([...diff('HEAD'), ...untracked])];
}
files = files.filter((f) => fs.existsSync(path.join(root, f)));
if (files.length === 0) process.exit(0);

const bin = (file) => {
  const full = path.join(root, 'node_modules', file);
  if (!fs.existsSync(full)) throw new Error(`${file} not found; run "pnpm install"`);
  return full;
};
const list = (some) => (some.length > MAX_FILES ? ['.'] : some);
const code = files.filter((f) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(f));
const any = (re) => files.some((f) => re.test(f));

const checks = [
  {
    name: 'prettier (fix with "pnpm exec prettier --write <files>")',
    args: [bin('prettier/bin/prettier.cjs'), '--check', '--ignore-unknown', ...list(files)],
  },
];
if (code.length > 0) {
  checks.push({
    name: 'eslint',
    args: [bin('eslint/bin/eslint.js'), '--max-warnings', '0', '--no-warn-ignored', ...list(code)],
  });
}
if (any(/^(?:apps\/desktop|packages\/\w+)\/src\/|^packages\/i18n\/locales\/|^scripts\/i18n/)) {
  checks.push({ name: 'i18n:check', args: ['scripts/i18n-check.mjs'] });
}
if (any(/\.[cm]?tsx?$|(?:^|\/)(?:tsconfig[^/]*|package|en)\.json$|^pnpm-lock\.yaml$/)) {
  // A fixed string: pnpm is a .cmd file on Windows and needs a shell.
  checks.push({ name: 'typecheck', shell: 'pnpm typecheck' });
}

const run = (check) =>
  new Promise((resolve, reject) => {
    const options = { cwd: root, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } };
    const child = check.shell
      ? spawn(check.shell, { ...options, shell: true })
      : spawn(process.execPath, check.args, options);
    let output = '';
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('error', reject);
    child.on('close', (status) => resolve({ name: check.name, status, output }));
  });

const failed = (await Promise.all(checks.map(run))).filter((r) => r.status !== 0);
if (failed.length > 0) {
  const details = failed.map((r) => `--- ${r.name}\n${r.output.trim().slice(-MAX_OUTPUT)}`);
  console.error(`Commit stopped: these checks failed.\n\n${details.join('\n\n')}`);
  process.exit(2);
}
