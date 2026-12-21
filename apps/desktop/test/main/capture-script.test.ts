// @vitest-environment jsdom
/// <reference lib="dom" />
import { describe, expect, it } from 'vitest';
import { parseSnapshot, snapshotScript } from '../../src/main/capture/script';

/** Runs the CAP-3 script against the current jsdom document, like `executeJavaScript`. */
const run = (wantStyles: boolean): unknown => (0, eval)(snapshotScript(wantStyles));

function load(html: string, doctype?: [string, string, string]) {
  document.open();
  document.write(html);
  document.close();
  if (doctype) {
    const dt = document.implementation.createDocumentType(...doctype);
    if (document.doctype) document.doctype.replaceWith(dt);
    else document.insertBefore(dt, document.documentElement);
  }
}

describe('CAP-3 snapshot script', () => {
  it('substitutes __WANT_STYLES__ and nothing else', () => {
    expect(snapshotScript(true)).toContain('if (true)');
    expect(snapshotScript(false)).toContain('if (false)');
    expect(snapshotScript(true)).not.toContain('__WANT_STYLES__');
  });

  it('returns the HTML with an HTML5 doctype, the URL and the title', () => {
    load('<!DOCTYPE html><html><head><title>Hello</title></head><body><p>x</p></body></html>');
    const r = parseSnapshot(run(false));
    expect(r.html.startsWith('<!DOCTYPE html>\n<html>')).toBe(true);
    expect(r.html).toContain('<p>x</p>');
    expect(r.title).toBe('Hello');
    expect(r.url).toBe(location.href);
    expect(r.styles).toBeNull();
    expect(r.unreadable).toEqual([]);
  });

  it('serialises PUBLIC and SYSTEM doctypes', () => {
    load('<html><body></body></html>', [
      'html',
      '-//W3C//DTD XHTML 1.0 Strict//EN',
      'http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd',
    ]);
    expect(parseSnapshot(run(false)).html).toMatch(
      /^<!DOCTYPE html PUBLIC "-\/\/W3C\/\/DTD XHTML 1\.0 Strict\/\/EN" "http:\/\/www\.w3\.org\/TR\/xhtml1\/DTD\/xhtml1-strict\.dtd">\n/,
    );
    load('<html><body></body></html>', ['html', '', 'about:legacy-compat']);
    expect(parseSnapshot(run(false)).html).toMatch(
      /^<!DOCTYPE html SYSTEM "about:legacy-compat">\n/,
    );
  });

  it('collects CSSOM rules, including ones added with insertRule (CSS-in-JS)', () => {
    load('<!DOCTYPE html><html><head><style>.a { color: red; }</style></head><body></body></html>');
    const style = document.createElement('style');
    document.head.appendChild(style);
    style.sheet!.insertRule('.css-in-js { color: blue; }');
    const r = parseSnapshot(run(true));
    expect(r.styles).toBe('.a { color: red; }\n.css-in-js { color: blue; }\n');
    // The rule added through the CSSOM is not in the markup.
    expect(r.html).not.toContain('css-in-js');
  });
});

describe('parseSnapshot', () => {
  it('rejects results that are not a document', () => {
    expect(() => parseSnapshot(null)).toThrow('the page returned no document');
    expect(() => parseSnapshot({ html: '' })).toThrow('the page returned no document');
    expect(() => parseSnapshot({ html: '<p>', url: 1 })).toThrow('the page address is unknown');
  });

  it('keeps only string stylesheet URLs and defaults the title', () => {
    expect(
      parseSnapshot({ html: '<p>', url: 'https://a/', styles: '', unreadable: ['x', 2, null] }),
    ).toEqual({ html: '<p>', url: 'https://a/', title: '', styles: '', unreadable: ['x'] });
  });
});
