import { Agent, ProxyAgent, Socks5ProxyAgent, type Dispatcher } from 'undici';
import type { EngineNetSettings } from './types';

export type DispatcherKind = 'direct' | 'http-proxy' | 'socks5-proxy';

export function dispatcherKind(settings: EngineNetSettings): DispatcherKind {
  const p = settings.proxy;
  if (!p.enabled || !p.host) return 'direct';
  return p.protocol === 'socks5' ? 'socks5-proxy' : 'http-proxy';
}

/** NET-7: every engine request goes through the configured proxy when enabled. */
export function createDispatcher(settings: EngineNetSettings): Dispatcher {
  const p = settings.proxy;
  switch (dispatcherKind(settings)) {
    case 'direct':
      return new Agent({ connect: { timeout: settings.connectTimeoutMs } });
    case 'socks5-proxy':
      return new Socks5ProxyAgent(`socks5://${p.host}:${p.port}`, {
        ...(p.username ? { username: p.username, password: p.password ?? '' } : {}),
      });
    case 'http-proxy': {
      const token = p.username
        ? `Basic ${Buffer.from(`${p.username}:${p.password ?? ''}`).toString('base64')}`
        : undefined;
      return new ProxyAgent({
        uri: `${p.protocol}://${p.host}:${p.port}`,
        ...(token ? { token } : {}),
        connect: { timeout: settings.connectTimeoutMs },
      });
    }
  }
}
