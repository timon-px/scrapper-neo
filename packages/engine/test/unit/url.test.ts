import { describe, expect, it } from 'vitest';
import { URL_MESSAGES, normalizeUrl, resolveReference, stripFragment } from '../../src';

function okUrl(raw: string): string {
  const r = normalizeUrl(raw);
  if (!r.ok) throw new Error(`expected ok for ${raw}: ${r.message}`);
  return r.normalized;
}

function errMessage(raw: string): string {
  const r = normalizeUrl(raw);
  if (r.ok) throw new Error(`expected error for ${raw}`);
  return r.message;
}

describe('normalizeUrl (SCR-IN-1)', () => {
  it('adds https:// when there is no scheme', () => {
    expect(okUrl('example.com')).toBe('https://example.com/');
    expect(okUrl('example.com/landing?a=1')).toBe('https://example.com/landing?a=1');
  });

  it('prefixes https: for protocol-relative values', () => {
    expect(okUrl('//x.com/p')).toBe('https://x.com/p');
  });

  it('trims whitespace', () => {
    expect(okUrl('  https://example.com/a  ')).toBe('https://example.com/a');
  });

  it('keeps the fragment', () => {
    expect(okUrl('https://spa.test/#/step-2')).toBe('https://spa.test/#/step-2');
  });

  it('accepts localhost with a port and IP literals', () => {
    expect(okUrl('http://localhost:3000')).toBe('http://localhost:3000/');
    expect(okUrl('localhost:3000/x')).toBe('http://localhost:3000/x');
    expect(okUrl('127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(okUrl('localhost')).toBe('http://localhost/');
    expect(okUrl('localhost.example.com:8080/x')).toBe('https://localhost.example.com:8080/x');
    expect(okUrl('example.com:8443/x')).toBe('https://example.com:8443/x');
    expect(okUrl('http://127.0.0.1:8080/')).toBe('http://127.0.0.1:8080/');
    expect(okUrl('http://[::1]:8080/')).toBe('http://[::1]:8080/');
  });

  it('reports the documented messages', () => {
    expect(errMessage('')).toBe(URL_MESSAGES.empty);
    expect(errMessage('   ')).toBe('Enter a web address');
    expect(errMessage('ftp://x.com')).toBe(
      'Enter a web address that starts with http:// or https://',
    );
    expect(errMessage('javascript:alert(1)')).toBe(URL_MESSAGES.scheme);
    expect(errMessage('intranet')).toBe('Enter a full domain, for example example.com');
    expect(errMessage('http://exa mple.com')).toBe('Enter a valid web address');
    expect(errMessage(`https://example.com/${'a'.repeat(2049)}`)).toBe('Web address is too long');
  });

  it('gives a technical detail for an unsupported scheme', () => {
    const r = normalizeUrl('ftp://x');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail).toBe("Unsupported scheme 'ftp'");
  });

  it('strips fragments', () => {
    expect(stripFragment('https://a.test/x?y=1#z')).toBe('https://a.test/x?y=1');
    expect(stripFragment('https://a.test/x')).toBe('https://a.test/x');
  });
});

describe('resolveReference (SCR-DISC skip rules)', () => {
  const base = 'https://example.com/dir/page.html';

  it('resolves relative, absolute and protocol-relative references', () => {
    expect(resolveReference('img/a.png', base)).toBe('https://example.com/dir/img/a.png');
    expect(resolveReference('/a.png', base)).toBe('https://example.com/a.png');
    expect(resolveReference('//cdn.test/a.png', base)).toBe('https://cdn.test/a.png');
    expect(resolveReference('http://other.test/b.css', base)).toBe('http://other.test/b.css');
  });

  it('skips empty, fragment-only and non-http(s) references', () => {
    for (const v of [
      '',
      '   ',
      '#top',
      'data:image/png;base64,AA',
      'blob:x',
      'javascript:void(0)',
      'about:blank',
      'mailto:a@b.c',
      'tel:1',
      'sms:1',
      'chrome://x',
      'ftp://x/y',
    ]) {
      expect(resolveReference(v, base)).toBeNull();
    }
    expect(resolveReference(undefined, base)).toBeNull();
  });
});
