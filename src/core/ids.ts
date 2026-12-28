// Alphabet without the look-alikes I, L, O, 0 and 1.
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;

const CODE_CHAR_SET = new Set(ROOM_CODE_ALPHABET);
// Largest multiple of the alphabet size that fits in a byte, used to reject
// biased samples.
const UNBIASED_LIMIT = 256 - (256 % ROOM_CODE_ALPHABET.length);

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  crypto.getRandomValues(bytes);
  return bytes;
}

/** Lowercase hex id, 16 characters by default (64 bits). */
export function randomId(bytes = 8): string {
  return Array.from(randomBytes(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function generateRoomCode(length = ROOM_CODE_LENGTH): string {
  let code = '';
  while (code.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte >= UNBIASED_LIMIT) continue;
      code += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
      if (code.length === length) break;
    }
  }
  return code;
}

/**
 * Accepts a code typed by a person ("k7q-2m9", "K7Q 2M9") and returns its
 * canonical form, or null when it cannot be a room code.
 */
export function normalizeRoomCode(input: string): string | null {
  const compact = input.toUpperCase().replace(/[\s\-_.]/g, '');
  if (compact.length !== ROOM_CODE_LENGTH) return null;
  for (const char of compact) {
    if (!CODE_CHAR_SET.has(char)) return null;
  }
  return compact;
}

/** Reads `#room=CODE` (or any hash containing a `room=` parameter). */
export function readRoomCodeFromHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;
  const value = new URLSearchParams(raw).get('room');
  return value ? normalizeRoomCode(value) : null;
}
