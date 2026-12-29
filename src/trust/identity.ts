import { fromBase64Url, toBase64Url, utf8Encode } from '../core/bytes';

/** Stored key + version for the single local device identity record. */
export const IDENTITY_RECORD_KEY = 'local';
export const IDENTITY_RECORD_VERSION = 1;

const ECDSA_KEY_PARAMS = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const ECDSA_SIGN_PARAMS = { name: 'ECDSA', hash: 'SHA-256' } as const;
const IDENTITY_ID_CONTEXT = 'wireless-move/device-id/v1|';
const SELF_TEST_MESSAGE = 'wireless-move/identity-self-test';
const PUBLIC_KEY_PATTERN = /^[A-Za-z0-9_-]{80,200}$/;
const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{80,100}$/;
const FINGERPRINT_CHARS = 16;
const FINGERPRINT_GROUP = 4;

export interface StoredDeviceIdentity {
  key: typeof IDENTITY_RECORD_KEY;
  version: typeof IDENTITY_RECORD_VERSION;
  identityId: string;
  /** Base64url SPKI public key. */
  publicKey: string;
  /** Non-extractable P-256 ECDSA private key; structured-cloned into IndexedDB. */
  privateKey: CryptoKey;
  createdAt: number;
}

export interface DeviceIdentity {
  identityId: string;
  /** Short, human-readable fingerprint derived from the identity id. */
  fingerprint: string;
  publicKey: string;
  privateKey: CryptoKey;
  createdAt: number;
}

async function sha256Bytes(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

/** Stable identifier derived from the public key (43 base64url characters). */
export async function deriveIdentityId(publicKey: string): Promise<string> {
  const digest = await sha256Bytes(utf8Encode(`${IDENTITY_ID_CONTEXT}${publicKey}`));
  return toBase64Url(digest);
}

/** First 16 characters of the identity id, grouped as XXXX-XXXX-XXXX-XXXX. */
export function identityFingerprint(identityId: string): string {
  const head = identityId.slice(0, FINGERPRINT_CHARS).toUpperCase();
  const groups: string[] = [];
  for (let index = 0; index < head.length; index += FINGERPRINT_GROUP) {
    groups.push(head.slice(index, index + FINGERPRINT_GROUP));
  }
  return groups.join('-');
}

export function isValidIdentityPublicKey(publicKey: string): boolean {
  return PUBLIC_KEY_PATTERN.test(publicKey);
}

export function isValidIdentitySignature(signature: string): boolean {
  return SIGNATURE_PATTERN.test(signature);
}

export async function signWithIdentity(privateKey: CryptoKey, message: string): Promise<string> {
  const signature = await crypto.subtle.sign(ECDSA_SIGN_PARAMS, privateKey, utf8Encode(message));
  return toBase64Url(new Uint8Array(signature));
}

export async function verifyIdentitySignature(
  publicKey: string,
  message: string,
  signature: string,
): Promise<boolean> {
  if (!isValidIdentityPublicKey(publicKey) || !isValidIdentitySignature(signature)) return false;
  try {
    const key = await crypto.subtle.importKey(
      'spki',
      fromBase64Url(publicKey),
      ECDSA_KEY_PARAMS,
      false,
      ['verify'],
    );
    return await crypto.subtle.verify(ECDSA_SIGN_PARAMS, key, fromBase64Url(signature), utf8Encode(message));
  } catch {
    return false;
  }
}

function isUsablePrivateKey(value: unknown): value is CryptoKey {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as CryptoKey).type === 'private' &&
    (value as CryptoKey).algorithm?.name === 'ECDSA'
  );
}

/** Generates a fresh non-extractable P-256 identity and its stored form. */
export async function createDeviceIdentityRecord(): Promise<StoredDeviceIdentity> {
  const pair = (await crypto.subtle.generateKey(ECDSA_KEY_PARAMS, false, ['sign', 'verify'])) as CryptoKeyPair;
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  const publicKey = toBase64Url(spki);
  return {
    key: IDENTITY_RECORD_KEY,
    version: IDENTITY_RECORD_VERSION,
    identityId: await deriveIdentityId(publicKey),
    publicKey,
    privateKey: pair.privateKey,
    createdAt: Date.now(),
  };
}

/**
 * Validates a stored identity by proving the private key still signs and the
 * public key derives the recorded id. Returns null for corrupt records so the
 * caller can issue a fresh identity.
 */
export async function restoreDeviceIdentity(record: unknown): Promise<DeviceIdentity | null> {
  if (typeof record !== 'object' || record === null) return null;
  const candidate = record as Partial<StoredDeviceIdentity>;
  if (candidate.key !== IDENTITY_RECORD_KEY || candidate.version !== IDENTITY_RECORD_VERSION) return null;
  if (typeof candidate.publicKey !== 'string' || !isValidIdentityPublicKey(candidate.publicKey)) return null;
  if (typeof candidate.identityId !== 'string' || !isUsablePrivateKey(candidate.privateKey)) return null;
  if (typeof candidate.createdAt !== 'number' || !Number.isFinite(candidate.createdAt)) return null;

  try {
    const identityId = await deriveIdentityId(candidate.publicKey);
    if (identityId !== candidate.identityId) return null;
    const signature = await signWithIdentity(candidate.privateKey, SELF_TEST_MESSAGE);
    if (!(await verifyIdentitySignature(candidate.publicKey, SELF_TEST_MESSAGE, signature))) return null;
    return {
      identityId,
      fingerprint: identityFingerprint(identityId),
      publicKey: candidate.publicKey,
      privateKey: candidate.privateKey,
      createdAt: candidate.createdAt,
    };
  } catch {
    return null;
  }
}

export function identityFromRecord(record: StoredDeviceIdentity): DeviceIdentity {
  return {
    identityId: record.identityId,
    fingerprint: identityFingerprint(record.identityId),
    publicKey: record.publicKey,
    privateKey: record.privateKey,
    createdAt: record.createdAt,
  };
}
