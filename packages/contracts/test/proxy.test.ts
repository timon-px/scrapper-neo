import { describe, expect, it } from 'vitest';
import { formatProxyString, parseProxyString, proxyLabel } from '../src';

const ok = (s: string) => {
  const r = parseProxyString(s);
  if (!r.ok) throw new Error(`${s}: ${r.message}`);
  return r.proxy;
};
const error = (s: string) => {
  const r = parseProxyString(s);
  if (r.ok) throw new Error(`${s} parsed`);
  return r.message;
};

describe('parseProxyString', () => {
  it('reads URLs with a scheme, credentials and port', () => {
    expect(ok('http://user:pass@proxy.example.com:8080')).toEqual({
      protocol: 'http',
      host: 'proxy.example.com',
      port: 8080,
      username: 'user',
      password: 'pass',
    });
    expect(ok('https://1.2.3.4:443/')).toEqual({ protocol: 'https', host: '1.2.3.4', port: 443 });
    expect(ok('socks5://u:p@10.0.0.1:1080').protocol).toBe('socks5');
    expect(ok('socks5h://10.0.0.1:1080').protocol).toBe('socks5');
    expect(ok('SOCKS://10.0.0.1:1080').protocol).toBe('socks5');
  });

  it('uses the default port of the scheme when a URL has none', () => {
    expect(ok('http://proxy.local').port).toBe(80);
    expect(ok('https://proxy.local').port).toBe(443);
    expect(ok('socks5://u:p@proxy.local').port).toBe(1080);
  });

  it('decodes percent-encoded credentials and keeps colons in passwords', () => {
    expect(ok('http://us%40er:p%3Ass@h:1')).toMatchObject({ username: 'us@er', password: 'p:ss' });
    expect(ok('user:pa:ss@h:3128')).toMatchObject({ username: 'user', password: 'pa:ss' });
    expect(ok('h:3128:user:pa:ss')).toMatchObject({ username: 'user', password: 'pa:ss' });
  });

  it('reads the formats without a scheme as HTTP', () => {
    expect(ok('proxy.local:3128')).toEqual({ protocol: 'http', host: 'proxy.local', port: 3128 });
    expect(ok('user:pass@proxy.local:3128')).toMatchObject({
      host: 'proxy.local',
      port: 3128,
      username: 'user',
      password: 'pass',
    });
    expect(ok('proxy.local:3128@user:pass')).toMatchObject({
      host: 'proxy.local',
      port: 3128,
      username: 'user',
      password: 'pass',
    });
    expect(ok('proxy.local:3128:user:pass')).toMatchObject({
      host: 'proxy.local',
      port: 3128,
      username: 'user',
      password: 'pass',
    });
    expect(ok('user:pass:proxy.local:3128')).toMatchObject({
      host: 'proxy.local',
      port: 3128,
      username: 'user',
      password: 'pass',
    });
  });

  it('tells a numeric password from a port', () => {
    expect(ok('user:12345@proxy.local:3128')).toMatchObject({
      host: 'proxy.local',
      port: 3128,
      username: 'user',
      password: '12345',
    });
  });

  it('keeps a username without a password', () => {
    expect(ok('http://user@h:1')).toEqual({
      protocol: 'http',
      host: 'h',
      port: 1,
      username: 'user',
    });
    expect(ok('h:1:user')).toEqual({ protocol: 'http', host: 'h', port: 1, username: 'user' });
  });

  it('trims the string', () => {
    expect(ok('  h:1 \n').host).toBe('h');
  });

  it('explains what is wrong', () => {
    expect(error('')).toBe('Paste a proxy string');
    expect(error('h 1')).toBe('A proxy string has no spaces');
    expect(error('ftp://h:21')).toBe('Use http://, https:// or socks5://');
    expect(error('proxy.local')).toMatch(/Add the port/);
    expect(error('user:pass@proxy.local')).toMatch(/Add the port/);
    expect(error('h:70000')).toMatch(/port must be a number/);
    expect(error('h:abc')).toMatch(/port must be a number/);
    expect(error('a:b:c:d')).toMatch(/doesn't look like a proxy string/);
    expect(error('http://bad_host!:1')).toMatch(/host/);
  });
});

describe('formatProxyString', () => {
  it('encodes credentials so parseProxyString reads them back', () => {
    const p = {
      protocol: 'socks5' as const,
      host: 'h.local',
      port: 1080,
      username: 'us@er',
      password: 'p:ss/w',
    };
    const s = formatProxyString(p);
    expect(s).toBe('socks5://us%40er:p%3Ass%2Fw@h.local:1080');
    expect(parseProxyString(s)).toEqual({ ok: true, proxy: p });
  });

  it('leaves out a password without a username, and empty credentials', () => {
    expect(formatProxyString({ protocol: 'http', host: 'h', port: 1, password: 'x' })).toBe(
      'http://h:1',
    );
    expect(formatProxyString({ protocol: 'http', host: 'h', port: 1, username: 'u' })).toBe(
      'http://u@h:1',
    );
  });
});

describe('proxyLabel', () => {
  it('prefers the name, else host:port', () => {
    expect(proxyLabel({ name: 'Home', host: 'h', port: 1 })).toBe('Home');
    expect(proxyLabel({ name: '  ', host: 'h', port: 1 })).toBe('h:1');
  });
});
