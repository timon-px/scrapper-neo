// REL-4 check "auto-update from version N to N+1" (Windows, NSIS), without installing anything:
// builds N (unpacked) and N+1 (installer) against a local generic feed, serves N+1, starts N on a
// temporary profile and waits until electron-updater has downloaded and verified N+1.
// The final step (restart into N+1) installs the app per-user, so it is left to the release
// checklist. Usage: node scripts/verify-update.mjs [--keep]
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

if (process.platform !== 'win32') {
  console.error('This check builds NSIS installers and runs on Windows only.');
  process.exit(2);
}
const appDir = resolve(import.meta.dirname, '..');
const work = mkdtempSync(join(tmpdir(), 'scrapper-update-'));
const PORT = 45719;
const FEED = `http://127.0.0.1:${PORT}/`;
const OLD = '2.0.0';
const NEW = '2.0.1';

function builder(version, output, extra) {
  const r = spawnSync(
    `npx electron-builder --config electron-builder.config.cjs --win nsis --x64 --publish never ${extra}`,
    {
      cwd: appDir,
      shell: true,
      stdio: 'inherit',
      env: { ...process.env, UPDATE_FEED_URL: FEED, BUILD_VERSION: version, BUILD_OUTPUT: output },
    },
  );
  if (r.status !== 0) throw new Error(`electron-builder failed for ${version}`);
}

const oldOut = join(work, 'old');
const newOut = join(work, 'new');
let server;
let child;
let profile;
let cacheDir;
try {
  if (spawnSync('npx electron-vite build', { cwd: appDir, shell: true, stdio: 'inherit' }).status)
    throw new Error('electron-vite build failed');
  builder(OLD, oldOut, '--dir');
  builder(NEW, newOut, '');
  const updateYml = join(oldOut, 'win-unpacked', 'resources', 'app-update.yml');
  if (!existsSync(updateYml)) throw new Error('The N build has no app-update.yml');
  cacheDir = /updaterCacheDirName: (.+)/.exec(readFileSync(updateYml, 'utf8'))?.[1]?.trim();
  const latest = readFileSync(join(newOut, 'latest.yml'), 'utf8');
  if (!latest.includes(`version: ${NEW}`)) throw new Error('latest.yml does not describe N+1');

  // The feed: serves the N+1 release folder.
  const requests = [];
  server = createServer((req, res) => {
    const file = join(newOut, decodeURIComponent(new URL(req.url, FEED).pathname));
    requests.push(basename(file));
    if (!file.startsWith(newOut) || !existsSync(file) || statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-length': statSync(file).size });
    createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

  profile = mkdtempSync(join(tmpdir(), 'scrapper-update-profile-'));
  const log = join(profile, 'logs', 'main.log');
  child = spawn(join(oldOut, 'win-unpacked', 'scrapper.exe'), [`--user-data-dir=${profile}`], {
    stdio: 'ignore',
  });
  const deadline = Date.now() + 180_000;
  let text = '';
  while (Date.now() < deadline) {
    text = existsSync(log) ? readFileSync(log, 'utf8') : '';
    if (/downloaded/i.test(text) && text.includes(NEW)) break;
    if (/Update check failed/.test(text)) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const lines = text.split('\n').filter((l) => /update|download|version/i.test(l));
  console.log(lines.join('\n'));
  console.log(`Feed requests: ${[...new Set(requests)].join(', ')}`);
  if (
    !(/downloaded/i.test(text) && text.includes(NEW)) ||
    !text.includes(`${OLD} (full) starting`)
  ) {
    throw new Error(`Version ${OLD} did not download ${NEW}.`);
  }
  console.log(`Update OK: ${OLD} found, downloaded and verified ${NEW}.`);
} finally {
  child?.kill();
  server?.close();
  await new Promise((r) => setTimeout(r, 1500));
  if (!process.argv.includes('--keep')) {
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    if (profile) rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    // electron-updater's download cache, named in app-update.yml.
    if (cacheDir && process.env.LOCALAPPDATA)
      rmSync(join(process.env.LOCALAPPDATA, cacheDir), { recursive: true, force: true });
  }
}
