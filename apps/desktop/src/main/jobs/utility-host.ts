import { utilityProcess, type UtilityProcess } from 'electron';
import type { HostJob, HostToMain, MainToHost } from '../../engine-host/protocol';
import type { EngineHost } from './host';
import { fromMain } from '../paths';

const MAX_RESTARTS_PER_MINUTE = 5;

/** ARCH-2: the engine in an Electron `utilityProcess`, restarted after a crash (JOB-5). */
export class UtilityEngineHost implements EngineHost {
  private child: UtilityProcess | undefined;
  private readonly messageListeners: Array<(m: HostToMain) => void> = [];
  private readonly crashListeners: Array<(reason: string) => void> = [];
  private readonly restarts: number[] = [];
  private disposed = false;

  constructor(
    private readonly entry = fromMain('engine-host.js'),
    private readonly onLog?: (message: string) => void,
  ) {}

  private ensure(): UtilityProcess {
    if (this.child) return this.child;
    const child = utilityProcess.fork(this.entry, [], {
      serviceName: 'Scrapper Engine',
      stdio: 'pipe',
    });
    child.stdout?.on('data', (d: Buffer) => this.onLog?.(d.toString().trimEnd()));
    child.stderr?.on('data', (d: Buffer) => this.onLog?.(d.toString().trimEnd()));
    child.on('message', (m: HostToMain) => {
      for (const l of this.messageListeners) l(m);
    });
    child.on('exit', (code) => {
      if (this.child === child) this.child = undefined;
      if (this.disposed) return;
      const reason = `exit code ${code}`;
      this.onLog?.(`Engine host exited (${reason})`);
      for (const l of this.crashListeners) l(reason);
      this.restartLater();
    });
    this.child = child;
    return child;
  }

  /** Restarts eagerly so the next job starts fast; backs off when crashing in a loop. */
  private restartLater(): void {
    const now = Date.now();
    while (this.restarts.length && now - this.restarts[0]! > 60_000) this.restarts.shift();
    if (this.restarts.length >= MAX_RESTARTS_PER_MINUTE) return; // next run() starts it
    this.restarts.push(now);
    this.ensure();
  }

  private send(message: MainToHost): void {
    this.ensure().postMessage(message);
  }

  /** Starts the process ahead of the first job (a job also starts it on demand). */
  start(): void {
    if (!this.disposed) this.ensure();
  }

  run(jobId: string, job: HostJob): void {
    this.send({ kind: 'run', jobId, job });
  }

  cancel(jobId: string): void {
    if (this.child) this.send({ kind: 'cancel', jobId });
  }

  onMessage(listener: (message: HostToMain) => void): void {
    this.messageListeners.push(listener);
  }

  onCrash(listener: (reason: string) => void): void {
    this.crashListeners.push(listener);
  }

  dispose(): void {
    this.disposed = true;
    this.child?.kill();
    this.child = undefined;
  }
}
