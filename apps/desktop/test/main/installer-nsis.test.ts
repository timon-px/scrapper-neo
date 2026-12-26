import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { LANGUAGES } from '@scrapper/i18n/languages';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const appDir = path.resolve(__dirname, '../..');
const nsis = require(path.join(appDir, 'scripts/installer-nsis.cjs')) as {
  installerLanguages(): string[];
  writeInstallerInclude(): string;
  nsisString(text: string, vars: Record<string, string>): string;
};

describe('Windows installer languages', () => {
  it('covers every app language, English first as the fallback', () => {
    const langs = nsis.installerLanguages();
    expect(langs).toHaveLength(LANGUAGES.length);
    expect(langs[0]).toBe('en_US');
    for (const { code } of LANGUAGES) {
      expect(langs.some((l) => l.startsWith(`${code}_`))).toBe(true);
    }
  });

  it('escapes catalog text for an NSIS string and maps placeholders to variables', () => {
    expect(nsis.nsisString('Pay $5 "now"\nok', {})).toBe('Pay $$5 $\\"now$\\"$\\r$\\nok');
    expect(nsis.nsisString('code {{code}}', { code: '$R9' })).toBe('code $R9');
    expect(() => nsis.nsisString('{{other}}', {})).toThrow(/unknown placeholder/);
  });

  it('generates a LangString per language and message in front of the macro', () => {
    const file = path.join(appDir, nsis.writeInstallerInclude());
    const text = readFileSync(file, 'utf8');
    const langStrings = text.split('\n').filter((l) => l.startsWith('LangString '));
    expect(langStrings).toHaveLength(LANGUAGES.length * 2);
    expect(text).toContain(
      'LangString SCRAPPER_LEGACY_FAILED 1033 "The older version could not be removed (code $R9).',
    );
    expect(text).toContain('LangString SCRAPPER_LEGACY_FOUND 1058 "Установлено');
    expect(text.indexOf('!macro preInit')).toBeGreaterThan(text.lastIndexOf('LangString '));
  });
});
