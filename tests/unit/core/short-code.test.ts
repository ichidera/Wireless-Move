import { describe, expect, it } from 'vitest';
import {
  formatShortCode,
  generateShortCode,
  looksLikeShortCode,
  normalizeShortCode,
  SHORT_CODE_LENGTH,
  shortCodeTimeLeft,
} from '../../../src/core/short-code';

describe('short pairing codes', () => {
  it('generates six digits, keeping leading zeros', () => {
    for (let index = 0; index < 100; index += 1) {
      const code = generateShortCode();
      expect(code).toMatch(/^\d{6}$/);
      expect(code).toHaveLength(SHORT_CODE_LENGTH);
    }
  });

  it('normalizes typed digits with separators', () => {
    expect(normalizeShortCode('482913')).toBe('482913');
    expect(normalizeShortCode(' 482 913 ')).toBe('482913');
    expect(normalizeShortCode('482-913')).toBe('482913');
    expect(normalizeShortCode('001 002')).toBe('001002');
    expect(normalizeShortCode('48291')).toBeNull();
    expect(normalizeShortCode('48291a')).toBeNull();
    expect(normalizeShortCode('')).toBeNull();
  });

  it('detects numeric-looking input for the right error message', () => {
    expect(looksLikeShortCode('12345')).toBe(true);
    expect(looksLikeShortCode('123 456')).toBe(true);
    expect(looksLikeShortCode('K7Q2M9')).toBe(false);
    expect(looksLikeShortCode('12345x')).toBe(false);
    expect(looksLikeShortCode('  ')).toBe(false);
  });

  it('formats and counts down temporary codes', () => {
    expect(formatShortCode('048291')).toBe('048 291');
    const now = 1_800_000_000_000;
    expect(shortCodeTimeLeft(now + 10 * 60_000, now)).toBe('Expires in 10:00');
    expect(shortCodeTimeLeft(now + 61_000, now)).toBe('Expires in 1:01');
    expect(shortCodeTimeLeft(now + 500, now)).toBe('Expires in 0:01');
    expect(shortCodeTimeLeft(now, now)).toBe('Code expired');
    expect(shortCodeTimeLeft(now - 5_000, now)).toBe('Code expired');
  });
});
