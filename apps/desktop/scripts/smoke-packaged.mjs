// Release smoke test for a packaged (fused) build, which Playwright cannot attach to:
// launches the executable on a temporary profile, waits until the main process has logged its
// start-up, opened the database and started the engine host, checks it is still running, then
// stops it. Usage: node scripts/smoke-packaged.mjs <full|uniqueizer|packaged executable>
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveTarget } from './packaged-app.mjs';

const exe = process.argv[2] && resolveTarget(process.argv[2], 'exe');
if (!exe || !existsSync(exe)) {
  console.error('Usage: node scripts/smoke-packaged.mjs <full|uniqueizer|packaged executable>');
  process.exit(2);
}
const profile = mkdtempSync(join(tmpdir(), 'scrapper-smoke-'));
const log = join(profile, 'logs', 'main.log');
const args = [`--user-data-dir=${profile}`];
// Unpacked Linux builds have no setuid sandbox helper (CI runs this under xvfb-run).
if (process.platform === 'linux') args.push('--no-sandbox');
const child = spawn(exe, args, { stdio: 'ignore' });
let exited = null;
child.on('exit', (code) => (exited = code ?? 'signal'));

const read = () => (existsSync(log) ? readFileSync(log, 'utf8') : '');
const deadline = Date.now() + 30_000;
let ok = false;
while (Date.now() < deadline && exited === null) {
  const text = read();
  if (/starting/.test(text) && existsSync(join(profile, 'scrapper.db'))) {
    ok = true;
    break;
  }
  await new Promise((r) => setTimeout(r, 250));
}
// Still alive a few seconds later: no crash after start-up.
if (ok) await new Promise((r) => setTimeout(r, 3000));
const alive = exited === null;
child.kill();
await new Promise((r) => setTimeout(r, 1000));
const text = read();
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });

const errors = text.split('\n').filter((l) => /\[error\]/i.test(l));
if (!ok || !alive || errors.length) {
  console.error(`Smoke test failed (started: ${ok}, alive: ${alive}, exit: ${exited}).`);
  console.error(text.split('\n').slice(-30).join('\n'));
  process.exit(1);
}
console.log(
  text
    .split('\n')
    .find((l) => /starting/.test(l))
    ?.trim(),
);
console.log('Smoke test OK');
