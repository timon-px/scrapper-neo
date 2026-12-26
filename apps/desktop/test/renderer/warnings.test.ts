import { afterEach, describe, expect, it } from 'vitest';
import { switchLanguage, warningText } from '../../src/renderer/lib/i18n';

/** Every warning the engine writes into a job summary, as the engine words it (it can't be imported here). */
const WARNINGS = [
  'The page returned HTTP 404. The saved copy contains that response.',
  'Module scripts may not run when opened from disk; use a local web server or the in-app preview.',
  'Removed 1 tracker element',
  'Removed 3 tracker elements',
  "1 asset couldn't be downloaded and still point to the web",
  "5 assets couldn't be downloaded and still point to the web",
  'Invalid filter selector: a[',
  'Unknown encoding x-foo; decoded as UTF-8',
  "Couldn't open /jobs/x/index.html; its references were not updated",
  '2 PHP blocks were lost',
  'Stylesheet import depth over 10; kept remote: https://x.test/a.css?b=1&c=2',
];

describe('warningText', () => {
  afterEach(() => switchLanguage('en'));

  it.each(WARNINGS)('translates "%s"', async (warning) => {
    await switchLanguage('de');
    expect(warningText(warning)).not.toBe(warning);
    // Uniqueize puts the site or file first.
    expect(warningText(`landing/index.html: ${warning}`)).toBe(
      `landing/index.html: ${warningText(warning)}`,
    );
  });

  it('keeps the depth and the full address of a stylesheet that was not followed', async () => {
    const warning = WARNINGS.at(-1)!;
    expect(warningText(warning)).toBe(warning);
    await switchLanguage('de');
    expect(warningText(warning)).toContain('https://x.test/a.css?b=1&c=2');
    expect(warningText(warning)).toContain('10');
  });

  it('leaves an unknown warning in English', async () => {
    await switchLanguage('de');
    expect(warningText('Something new happened')).toBe('Something new happened');
  });
});
