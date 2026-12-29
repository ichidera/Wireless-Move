import { randomBytes } from './ids';

export const SHORT_CODE_LENGTH = 6;
export const SHORT_CODE_TTL_MS = 10 * 60 * 1000;
const DIGIT_COUNT = 10;
const UNBIASED_LIMIT = 256 - (256 % DIGIT_COUNT);

/** Cryptographically random six-digit quick-pairing code (leading zeros kept). */
export function generateShortCode(): string {
  let code = '';
  while (code.length < SHORT_CODE_LENGTH) {
    for (const byte of randomBytes(SHORT_CODE_LENGTH * 2)) {
      if (byte >= UNBIASED_LIMIT) continue;
      code += String(byte % DIGIT_COUNT);
      if (code.length === SHORT_CODE_LENGTH) break;
    }
  }
  return code;
}

/** Accepts typed forms such as "482 913" or "482-913" and returns six digits. */
export function normalizeShortCode(input: string): string | null {
  const compact = input.replace(/[\s\-_.]/g, '');
  if (compact.length !== SHORT_CODE_LENGTH) return null;
  return /^\d{6}$/.test(compact) ? compact : null;
}

/** True when the input is made only of digits/separators, so callers can pick the right error. */
export function looksLikeShortCode(input: string): boolean {
  const compact = input.replace(/[\s\-_.]/g, '');
  return compact.length > 0 && /^\d+$/.test(compact);
}

/** Groups the code in the UI while keeping the stored form unspaced. */
export function formatShortCode(code: string): string {
  return `${code.slice(0, 3)} ${code.slice(3)}`;
}

/** Countdown label for a temporary code, e.g. "Expires in 9:41". */
export function shortCodeTimeLeft(expiresAt: number, now = Date.now()): string {
  const remainingMs = expiresAt - now;
  if (remainingMs <= 0) return 'Code expired';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `Expires in ${minutes}:${String(seconds).padStart(2, '0')}`;
}
