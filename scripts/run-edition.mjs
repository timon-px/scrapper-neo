// Cross-platform `APP_EDITION=<edition> <command>`: node scripts/run-edition.mjs uniqueizer "<command>"
import { spawnSync } from 'node:child_process';

const [edition, ...command] = process.argv.slice(2);
if (!['full', 'uniqueizer'].includes(edition) || command.length === 0) {
  console.error('Usage: node scripts/run-edition.mjs <full|uniqueizer> <command…>');
  process.exit(2);
}
const r = spawnSync(command.join(' '), {
  shell: true,
  stdio: 'inherit',
  env: { ...process.env, APP_EDITION: edition },
});
process.exit(r.status ?? 1);
