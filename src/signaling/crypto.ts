import { fromBase64Url, toBase64Url, utf8Encode } from '../core/bytes';
import { randomBytes } from '../core/ids';

// Versioned context strings keep keys derived for different purposes (and
// future app versions) independent even though they share a room secret.
const SIGNAL_CONTEXT = 'wireless-move/signal/v1';
const IV_BYTES = 12;
export const NEARBY_PREFIX = 'nearby:';
export const ROOM_PREFIX = 'room:';
export const SHORT_CODE_PREFIX = 'short:';

const decoder = new TextDecoder();

export function nearbySecret(publicIp: string): string {
  return `${NEARBY_PREFIX}${publicIp}`;
}

export function roomSecret(code: string): string {
  return `${ROOM_PREFIX}${code}`;
}

/** Separate namespace so a six-digit code can never collide with a room code. */
export function shortCodeSecret(code: string): string {
  return `${SHORT_CODE_PREFIX}${code}`;
}

async function sha256(text: string): Promise<Uint8Array<ArrayBuffer>> {
  const digest = await crypto.subtle.digest('SHA-256', utf8Encode(text));
  return new Uint8Array(digest);
}

/** Public, opaque room identifier used in the MQTT topic. */
export async function deriveRoomId(secret: string): Promise<string> {
  return toBase64Url(await sha256(`${SIGNAL_CONTEXT}/room-id|${secret}`)).slice(0, 16);
}

export async function deriveRoomKey(secret: string): Promise<CryptoKey> {
  const raw = await sha256(`${SIGNAL_CONTEXT}/room-key|${secret}`);
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Encrypts a JSON value for a room. The room id is bound as additional data. */
export async function sealJson(key: CryptoKey, roomId: string, value: unknown): Promise<string> {
  const iv = randomBytes(IV_BYTES);
  const plaintext = utf8Encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8Encode(roomId) },
    key,
    plaintext,
  );
  return JSON.stringify({ n: toBase64Url(iv), c: toBase64Url(new Uint8Array(ciphertext)) });
}

/** Decrypts a sealed JSON value. Returns null for anything tampered or malformed. */
export async function openJson<T>(key: CryptoKey, roomId: string, sealed: string): Promise<T | null> {
  try {
    const parsed: unknown = JSON.parse(sealed);
    if (!isSealedBox(parsed)) return null;
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64Url(parsed.n), additionalData: utf8Encode(roomId) },
      key,
      fromBase64Url(parsed.c),
    );
    return JSON.parse(decoder.decode(plaintext)) as T;
  } catch {
    return null;
  }
}

function isSealedBox(value: unknown): value is { n: string; c: string } {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.n === 'string' && typeof record.c === 'string';
}
