import { describe, expect, it } from 'vitest';
import { MAX_IMPORT_CHARS, parseCsv, parseProxyList, parseProxyString, proxyKey } from '../src';

const BOM = String.fromCharCode(0xfeff);

describe('parseProxyList: Octo Browser CSV', () => {
  const octo = [
    'name,proxy_url,change_ip_url',
    'US 1,socks5://alice:pw1@1.2.3.4:1080,https://rotate.example/api?key=abc',
    '"DE, Berlin",http://bob:p%2Cw@proxy.de:3128,',
    'Broken,ftp://x:21,',
    ',,',
    'Plain,5.6.7.8:8000,',
  ].join('\r\n');

  it('reads names and proxy URLs and ignores the change-IP links', () => {
    const r = parseProxyList(BOM + octo);
    expect(r.format).toBe('csv-url');
    expect(r.ignoredColumns).toEqual(['change_ip_url']);
    expect(r.proxies).toEqual([
      {
        line: 2,
        name: 'US 1',
        protocol: 'socks5',
        host: '1.2.3.4',
        port: 1080,
        username: 'alice',
        password: 'pw1',
      },
      {
        line: 3,
        name: 'DE, Berlin',
        protocol: 'http',
        host: 'proxy.de',
        port: 3128,
        username: 'bob',
        password: 'p,w',
      },
      { line: 6, name: 'Plain', protocol: 'http', host: '5.6.7.8', port: 8000 },
    ]);
    expect(r.skipped).toEqual([{ line: 4, reason: 'Use http://, https:// or socks5://' }]);
    // Nothing of the change-IP URL is kept.
    expect(JSON.stringify(r)).not.toContain('rotate.example');
  });

  it('never quotes a skipped line (it may hold a password)', () => {
    const r = parseProxyList('name,proxy_url\nX,ftp://user:topsecret@h:1');
    expect(r.skipped).toHaveLength(1);
    expect(JSON.stringify(r.skipped)).not.toContain('topsecret');
  });

  it('cuts names to 60 characters', () => {
    const r = parseProxyList(`name,proxy\n${'n'.repeat(80)},h:1`);
    expect(r.proxies[0]!.name).toHaveLength(60);
  });

  it('uses a type column only when the string has no scheme', () => {
    const r = parseProxyList('proxy;type\nh:1;socks5\nhttps://h:2;socks5\nh:3;ssh');
    expect(r.proxies.map((p) => [p.port, p.protocol])).toEqual([
      [1, 'socks5'],
      [2, 'https'],
    ]);
    expect(r.skipped).toEqual([{ line: 4, reason: 'The type is not HTTP, HTTPS or SOCKS5' }]);
  });
});

describe('parseProxyList: tables with host and port', () => {
  it('reads tab-separated rows (copied from a spreadsheet)', () => {
    const r = parseProxyList(
      'Host\tPort\tLogin\tPassword\tType\tNote\n' +
        'a.local\t1080\tu\tp\tSOCKS5\tx\n' +
        'b.local\t80\t\t\t\t\n' +
        'bad host\t1\t\t\t\t\n' +
        'c.local\t99999\t\t\t\t',
    );
    expect(r.format).toBe('csv-fields');
    expect(r.ignoredColumns).toEqual(['note']);
    expect(r.proxies).toEqual([
      {
        line: 2,
        name: '',
        protocol: 'socks5',
        host: 'a.local',
        port: 1080,
        username: 'u',
        password: 'p',
      },
      { line: 3, name: '', protocol: 'http', host: 'b.local', port: 80 },
    ]);
    expect(r.skipped.map((s) => s.line)).toEqual([4, 5]);
  });

  it('drops a password without a username', () => {
    const r = parseProxyList('host,port,password\nh,1,secret');
    expect(r.proxies[0]).not.toHaveProperty('password');
  });
});

describe('parseProxyList: one proxy per line', () => {
  it('reads every format, skips blanks and comments, and leaves out duplicates', () => {
    const r = parseProxyList(
      [
        '# my proxies',
        'socks5://u:p@a.local:1080',
        '',
        'b.local:3128:user:pass',
        'user:pass@c.local:8080',
        'A.LOCAL:1080:u:x',
        'socks5://u:other@a.local:1080',
        'nonsense',
      ].join('\n'),
      [{ protocol: 'http', host: 'c.local', port: 8080, username: 'user' }],
    );
    expect(r.format).toBe('lines');
    expect(r.proxies.map((p) => [p.line, p.host])).toEqual([
      [2, 'a.local'],
      [4, 'b.local'],
      [6, 'A.LOCAL'],
    ]);
    // c.local is already saved; the second a.local socks5 entry repeats line 2.
    expect(r.duplicates).toEqual([5, 7]);
    expect(r.skipped).toEqual([{ line: 8, reason: 'Add the port after the host, like host:8080' }]);
  });

  it('refuses table rows without a header it knows', () => {
    const r = parseProxyList('foo,bar\nh:1,x');
    expect(r.format).toBe('lines');
    expect(r.proxies).toEqual([]);
    expect(r.skipped.map((s) => s.reason)).toEqual([
      'Looks like a table row, but the first line is not a header Scrapper knows',
      'Looks like a table row, but the first line is not a header Scrapper knows',
    ]);
  });

  it('keeps a password with a comma in a proxy string', () => {
    expect(parseProxyList('user:p,w@h:1').proxies[0]).toMatchObject({ password: 'p,w' });
  });

  it('refuses strings where host and username could be swapped', () => {
    const r = parseProxyString('alice:1234:proxy.local:3128');
    expect(r.ok).toBe(false);
    expect(parseProxyList('a.local:1:b.local:2').skipped[0]!.reason).toMatch(/Can't tell/);
  });

  it('returns nothing for empty text and refuses text over 1 MB', () => {
    expect(parseProxyList('  \n ')).toMatchObject({ format: null, proxies: [], skipped: [] });
    expect(parseProxyList('h:1\n'.repeat(MAX_IMPORT_CHARS / 4 + 1)).error).toMatch(/too large/);
  });
});

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, line breaks in cells and CRLF', () => {
    expect(parseCsv('a,"b ""q"", c"\r\n"x\ny",z\n', ',')).toEqual([
      { line: 1, cells: ['a', 'b "q", c'] },
      { line: 2, cells: ['x\ny', 'z'] },
    ]);
  });
});

describe('proxyKey', () => {
  it('ignores host case and the password', () => {
    expect(proxyKey({ protocol: 'http', host: 'A.b', port: 1, username: 'u' })).toBe(
      proxyKey({ protocol: 'http', host: 'a.B', port: 1, username: 'u' }),
    );
  });
});
