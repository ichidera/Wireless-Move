import { describe, expect, it } from 'vitest';
import {
  detectDevice,
  formatAutomaticDeviceName,
  generateWindowTag,
  isDeviceKind,
  isWindowTag,
  sanitizeDeviceName,
} from '../../../src/core/device';

describe('device detection', () => {
  it('detects phones and tablets', () => {
    expect(detectDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1')).toMatchObject({
      kind: 'phone',
      os: 'iOS',
      defaultName: 'iPhone',
    });
    expect(detectDevice('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Mobile Safari/537.36')).toMatchObject({
      kind: 'phone',
      defaultName: 'Android phone',
    });
    expect(detectDevice('Mozilla/5.0 (Linux; Android 14; Tab S9) AppleWebKit/537.36 Safari/537.36')).toMatchObject({
      kind: 'tablet',
      defaultName: 'Android tablet',
    });
    expect(detectDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Safari/605.1', 5)).toMatchObject({
      kind: 'tablet',
      os: 'iPadOS',
      defaultName: 'iPad',
    });
  });

  it('detects computers', () => {
    expect(detectDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36')).toMatchObject({
      kind: 'computer',
      os: 'Windows',
      defaultName: 'Windows',
    });
    expect(detectDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0 Safari/537.36', 0)).toMatchObject({
      kind: 'computer',
      os: 'macOS',
      defaultName: 'Mac',
    });
    expect(detectDevice('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/130.0 Safari/537.36')).toMatchObject({
      os: 'ChromeOS',
      defaultName: 'Chromebook',
    });
    expect(detectDevice('Mozilla/5.0 (X11; Linux x86_64) Firefox/131.0')).toMatchObject({
      os: 'Linux',
      defaultName: 'Linux',
    });
    expect(detectDevice('')).toMatchObject({ kind: 'computer', defaultName: 'Device' });
  });

  it('builds unambiguous per-window tags and automatic names', () => {
    const tag = generateWindowTag((bytes) => bytes.fill(0));
    expect(tag).toBe('AAAA');
    expect(isWindowTag(tag)).toBe(true);
    expect(isWindowTag('ABCD')).toBe(true);
    expect(isWindowTag('AB0D')).toBe(false);
    expect(isWindowTag('ABID')).toBe(false);
    expect(isWindowTag('ABC')).toBe(false);
    expect(generateWindowTag()).toMatch(/^[A-HJ-KM-NP-Z2-9]{4}$/);
    expect(formatAutomaticDeviceName('Windows', 'K7Q2')).toBe('Windows K7Q2');
    expect(formatAutomaticDeviceName('  Android phone  ', 'K7Q2')).toBe('Android phone K7Q2');
    expect(formatAutomaticDeviceName('', 'K7Q2')).toBe('Device K7Q2');
  });

  it('sanitizes device names', () => {
    expect(sanitizeDeviceName('  Ada\u0000’s   laptop  ')).toBe('Ada’s laptop');
    expect(sanitizeDeviceName('x'.repeat(100))).toHaveLength(32);
    expect(sanitizeDeviceName('   ')).toBeNull();
    expect(sanitizeDeviceName(42)).toBeNull();
  });

  it('checks device kinds', () => {
    expect(isDeviceKind('phone')).toBe(true);
    expect(isDeviceKind('tablet')).toBe(true);
    expect(isDeviceKind('computer')).toBe(true);
    expect(isDeviceKind('toaster')).toBe(false);
  });
});
