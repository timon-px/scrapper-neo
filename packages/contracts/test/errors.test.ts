import { describe, expect, it } from 'vitest';
import { ERROR_CODES, err, ok } from '../src';

describe('Result helpers', () => {
  it('wraps data in ok', () => {
    expect(ok(1)).toEqual({ ok: true, data: 1 });
  });

  it('builds an error result without details when none are given', () => {
    expect(err('NOT_FOUND', 'Missing')).toEqual({
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Missing' },
    });
  });

  it('lists every error code of the specification', () => {
    expect(ERROR_CODES).toHaveLength(13);
  });
});
