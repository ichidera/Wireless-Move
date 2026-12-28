export type DeviceKind = 'phone' | 'tablet' | 'computer';

export interface DeviceProfile {
  kind: DeviceKind;
  os: string;
  defaultName: string;
}

export const DEVICE_NAME_MAX_LENGTH = 32;

const WINDOW_TAG_LENGTH = 4;
// Deliberately omits I, L, O, 0 and 1 so a tag stays readable in a device name.
const WINDOW_TAG_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
type RandomFiller = (bytes: Uint8Array) => void;

function fillRandomBytes(bytes: Uint8Array): void {
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return;
  }
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256);
  }
}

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
    return { kind: 'computer', os: 'Windows', defaultName: 'Windows' };
  }
  if (/Macintosh|Mac OS X/.test(ua)) {
    return { kind: 'computer', os: 'macOS', defaultName: 'Mac' };
  }
  if (/Linux/.test(ua)) {
    return { kind: 'computer', os: 'Linux', defaultName: 'Linux' };
  }
  return { kind: 'computer', os: 'Unknown', defaultName: 'Device' };
}

/** True for a short per-window tag from the unambiguous alphabet. */
export function isWindowTag(value: unknown): value is string {
  if (typeof value !== 'string' || value.length !== WINDOW_TAG_LENGTH) return false;
  for (const character of value) {
    if (!WINDOW_TAG_ALPHABET.includes(character)) return false;
  }
  return true;
}

/** A short random tag that keeps unedited devices in separate windows distinguishable. */
export function generateWindowTag(fillRandom: RandomFiller = fillRandomBytes): string {
  const bytes = new Uint8Array(WINDOW_TAG_LENGTH);
  fillRandom(bytes);
  let tag = '';
  for (const byte of bytes) {
    tag += WINDOW_TAG_ALPHABET[byte % WINDOW_TAG_ALPHABET.length];
  }
  return tag;
}

/**
 * Builds the default name for an unedited device. Browsers do not expose the
 * OS hostname, so the window tag is what separates two windows on one PC.
 */
export function formatAutomaticDeviceName(baseName: string, windowTag: string): string {
  const label = sanitizeDeviceName(baseName) ?? 'Device';
  return sanitizeDeviceName(`${label} ${windowTag}`) ?? label;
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
