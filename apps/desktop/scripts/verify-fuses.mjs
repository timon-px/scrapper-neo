// SEC-7 release check: reads the fuse wire of a packaged app and fails unless every fuse is set
// as specified. Usage: node scripts/verify-fuses.mjs <full|uniqueizer|path to the packaged app>
// (the .exe on Windows, Foo.app on macOS, the executable in linux-unpacked on Linux).
import { existsSync } from 'node:fs';
import { FuseState, FuseV1Options, getCurrentFuseWire } from '@electron/fuses';
import { resolveTarget } from './packaged-app.mjs';

export const EXPECTED = {
  RunAsNode: false,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  EnableEmbeddedAsarIntegrityValidation: true,
  OnlyLoadAppFromAsar: true,
};

const target = process.argv[2] && resolveTarget(process.argv[2], 'app');
if (!target || !existsSync(target)) {
  console.error(
    'Usage: node scripts/verify-fuses.mjs <full|uniqueizer|packaged executable or .app>',
  );
  process.exit(2);
}

const wire = await getCurrentFuseWire(target);
const problems = [];
for (const [name, want] of Object.entries(EXPECTED)) {
  const state = wire[FuseV1Options[name]];
  const got =
    state === FuseState.ENABLE ? true : state === FuseState.DISABLE ? false : `state ${state}`;
  console.log(`${name.padEnd(40)} ${String(got)}`);
  if (got !== want) problems.push(`${name} is ${String(got)}, expected ${String(want)}`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log('Fuses OK');
