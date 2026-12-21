/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, '../../src/renderer/styles/tokens.css'), 'utf8');

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries(
    [...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [
      m[1]!,
      m[2]!.toLowerCase(),
    ]),
  );
}

const THEMES = {
  light: block(':root'),
  dark: { ...block(':root'), ...block("[data-theme='dark']") },
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** [foreground, background, minimum ratio, where it is used]. */
const PAIRS: Array<[string, string, number, string]> = [
  ['text', 'bg', 4.5, 'body text'],
  ['text', 'surface', 4.5, 'cards, inputs'],
  ['text', 'surface-2', 4.5, 'sidebar, table header'],
  ['text', 'surface-3', 4.5, 'selected row'],
  ['text-muted', 'bg', 4.5, 'subtitles'],
  ['text-muted', 'surface', 4.5, 'helper text'],
  ['text-muted', 'surface-2', 4.5, 'sidebar items'],
  ['text-subtle', 'surface', 3, 'placeholders (non-essential)'],
  ['accent', 'surface', 4.5, 'links'],
  ['accent', 'bg', 4.5, 'links on the window background'],
  ['accent', 'accent-soft', 4.5, 'selected nav item'],
  ['on-accent', 'accent', 4.5, 'primary button'],
  ['on-accent', 'accent-hover', 4.5, 'primary button hover'],
  ['on-accent', 'accent-pressed', 4.5, 'primary button pressed'],
  ['on-accent', 'danger', 4.5, 'danger button'],
  // Status pills: text in --text on the soft fill; the status colour marks the dot and icons.
  ['text', 'success-soft', 4.5, 'Succeeded pill'],
  ['text', 'warning-soft', 4.5, 'Partial pill'],
  ['text', 'danger-soft', 4.5, 'Failed pill'],
  ['text', 'info-soft', 4.5, 'Running pill'],
  ['success', 'success-soft', 3, 'pill dot (non-text)'],
  ['warning', 'warning-soft', 3, 'pill dot (non-text)'],
  ['danger', 'danger-soft', 3, 'pill dot (non-text)'],
  ['info', 'info-soft', 3, 'pill dot (non-text)'],
  ['success', 'surface', 3, 'status icons'],
  ['warning', 'surface', 3, 'status icons, warning banners'],
  ['danger', 'surface', 4.5, 'inline field errors'],
  ['accent', 'bg', 3, 'focus ring (non-text)'],
];

describe('design token contrast (WCAG 2.2 AA)', () => {
  for (const [theme, tokens] of Object.entries(THEMES)) {
    it.each(PAIRS)(`${theme}: %s on %s ≥ %d (%s)`, (fg, bg, min) => {
      expect(tokens[fg], `missing --${fg}`).toBeDefined();
      expect(tokens[bg], `missing --${bg}`).toBeDefined();
      expect(contrast(tokens[fg]!, tokens[bg]!)).toBeGreaterThanOrEqual(min);
    });
  }

  it('defines every spec token in both themes', () => {
    const names = [
      'bg',
      'surface',
      'surface-2',
      'surface-3',
      'border',
      'border-strong',
      'text',
      'text-muted',
      'text-subtle',
      'accent',
      'accent-hover',
      'accent-pressed',
      'accent-soft',
      'on-accent',
      'success',
      'success-soft',
      'warning',
      'warning-soft',
      'danger',
      'danger-soft',
      'info',
      'info-soft',
    ];
    for (const t of Object.values(THEMES))
      for (const n of names) expect(t[n], n).toMatch(/^#[0-9a-f]{6}$/);
    expect(Object.keys(block("[data-theme='dark']"))).toEqual(expect.arrayContaining(names));
  });
});
