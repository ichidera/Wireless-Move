export type DeviceKind = 'phone' | 'tablet' | 'computer';

export interface DeviceProfile {
  kind: DeviceKind;
  os: string;
  defaultName: string;
}

export const DEVICE_NAME_MAX_LENGTH = 32;

export function detectDevice(
  userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
): DeviceProfile {
  const ua = userAgent;

  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) {
    return { kind: 'tablet', os: 'iPadOS', defaultName: 'iPad' };
  }
  if (/iPhone|iPod/.test(ua)) {
    return { kind: 'phone', os: 'iOS', defaultName: 'iPhone' };
  }
  if (/Android/.test(ua)) {
    const isTablet = !/Mobile/.test(ua);
    return isTablet
      ? { kind: 'tablet', os: 'Android', defaultName: 'Android tablet' }
      : { kind: 'phone', os: 'Android', defaultName: 'Android phone' };
  }
  if (/CrOS/.test(ua)) {
    return { kind: 'computer', os: 'ChromeOS', defaultName: 'Chromebook' };
  }
  if (/Windows/.test(ua)) {
    return { kind: 'computer', os: 'Windows', defaultName: 'Windows PC' };
  }
  if (/Macintosh|Mac OS X/.test(ua)) {
    return { kind: 'computer', os: 'macOS', defaultName: 'Mac' };
  }
  if (/Linux/.test(ua)) {
    return { kind: 'computer', os: 'Linux', defaultName: 'Linux PC' };
  }
  return { kind: 'computer', os: 'Unknown', defaultName: 'This device' };
}

/** Cleans a user-entered or received device name. Returns null if nothing usable is left. */
export function sanitizeDeviceName(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, DEVICE_NAME_MAX_LENGTH);
}

export function isDeviceKind(value: unknown): value is DeviceKind {
  return value === 'phone' || value === 'tablet' || value === 'computer';
}
