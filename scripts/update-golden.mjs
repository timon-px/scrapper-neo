// Regenerates engine golden files (UPDATE_GOLDEN=1). Review the diff before committing.
import { spawnSync } from 'node:child_process';

const r = spawnSync('pnpm', ['vitest', 'run', '--project', 'engine'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, UPDATE_GOLDEN: '1' },
});
process.exit(r.status ?? 1);
