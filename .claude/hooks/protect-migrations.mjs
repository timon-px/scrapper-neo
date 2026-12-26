// PreToolUse hook (Edit, Write): a database migration that has been released is read-only.
// Installed apps record migrations by name, not content, so an edited one never runs again for
// them, while tests on fresh databases still pass. New migrations and the journal are not affected.
// Exit 2 blocks the edit; any other failure lets it through with a warning.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION =
  /^apps\/desktop\/src\/main\/db\/migrations\/(?:[^/]+\.sql|meta\/[^/]+_snapshot\.json)$/;

const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const target = input.tool_input?.file_path;
if (!target) process.exit(0);

const file = path.resolve(input.cwd ?? process.cwd(), target);
// Cheap exit for nearly every edit, before starting git.
if (!/[\\/]migrations[\\/]/i.test(file) || !fs.existsSync(file)) process.exit(0);

const cwd = path.dirname(file);
const git = (...args) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });

const top = git('rev-parse', '--show-toplevel');
if (top.status !== 0) process.exit(0);
const relative = path
  .relative(fs.realpathSync.native(top.stdout.trim()), fs.realpathSync.native(file))
  .replaceAll('\\', '/');
if (!MIGRATION.test(relative)) process.exit(0);

const tags = git('tag', '--list', 'v*', '--sort=-creatordate').stdout.split('\n').filter(Boolean);
// Without tags (a shallow clone), a committed migration counts as released.
const refs = tags.length > 0 ? tags : ['HEAD'];
const released = refs.find((ref) => git('cat-file', '-e', `${ref}:${relative}`).status === 0);
if (released) {
  console.error(
    `${relative} is part of ${released}, so it is read-only: installed apps have already run it and would never see the change. ` +
      'Change apps/desktop/src/main/db/schema.ts and run "pnpm --filter @scrapper/desktop db:generate" to add a new migration.',
  );
  process.exit(2);
}
