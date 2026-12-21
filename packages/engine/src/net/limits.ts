import pLimit, { type LimitFunction } from 'p-limit';

/**
 * NET-4: a global limiter plus one limiter per host.
 * The host slot is taken first so a request waiting for its host never holds a global slot.
 */
export class Limiter {
  private readonly global: LimitFunction;
  private readonly hosts = new Map<string, LimitFunction>();

  constructor(
    private readonly maxGlobal: number,
    private readonly maxPerHost: number,
  ) {
    this.global = pLimit(Math.max(1, maxGlobal));
  }

  run<T>(host: string, fn: () => Promise<T>): Promise<T> {
    let hostLimit = this.hosts.get(host);
    if (!hostLimit) {
      hostLimit = pLimit(Math.max(1, this.maxPerHost));
      this.hosts.set(host, hostLimit);
    }
    return hostLimit(() => this.global(fn));
  }

  get limits(): { global: number; perHost: number } {
    return { global: this.maxGlobal, perHost: this.maxPerHost };
  }
}
