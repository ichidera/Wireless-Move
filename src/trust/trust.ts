import { sanitizeDeviceName } from '../core/device';
import { isValidIdentityPublicKey } from './identity';

export const TRUST_DURATION_DAYS = 30;
export const TRUST_DURATION_MS = TRUST_DURATION_DAYS * 24 * 60 * 60 * 1000;

const IDENTITY_ID_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type TrustState = 'new' | 'trusted' | 'expired';

export interface TrustedDeviceRecord {
  identityId: string;
  publicKey: string;
  /** Most recent name announced by the authenticated device. */
  name: string;
  trustedAt: number;
  expiresAt: number;
  lastSeenAt: number;
}

export function trustStateFor(record: TrustedDeviceRecord | undefined, now = Date.now()): TrustState {
  if (!record) return 'new';
  return record.expiresAt > now ? 'trusted' : 'expired';
}

export function createTrustedDeviceRecord(
  identityId: string,
  publicKey: string,
  name: string,
  now = Date.now(),
): TrustedDeviceRecord {
  const cleanName = sanitizeDeviceName(name) ?? 'Nearby device';
  return {
    identityId,
    publicKey,
    name: cleanName,
    trustedAt: now,
    expiresAt: now + TRUST_DURATION_MS,
    lastSeenAt: now,
  };
}

/** Refreshes the display metadata after authentication without extending the token. */
export function touchTrustedDeviceRecord(
  record: TrustedDeviceRecord,
  name: string,
  now = Date.now(),
): TrustedDeviceRecord {
  const cleanName = sanitizeDeviceName(name) ?? record.name;
  if (record.name === cleanName && record.lastSeenAt === now) return record;
  return { ...record, name: cleanName, lastSeenAt: now };
}

export function normalizeTrustedDeviceRecord(value: unknown): TrustedDeviceRecord | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as Partial<TrustedDeviceRecord>;
  if (typeof candidate.identityId !== 'string' || !IDENTITY_ID_PATTERN.test(candidate.identityId)) return null;
  if (typeof candidate.publicKey !== 'string' || !isValidIdentityPublicKey(candidate.publicKey)) return null;
  const name = sanitizeDeviceName(candidate.name);
  if (!name) return null;
  for (const field of ['trustedAt', 'expiresAt', 'lastSeenAt'] as const) {
    const timestamp = candidate[field];
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp < 0) return null;
  }
  return {
    identityId: candidate.identityId,
    publicKey: candidate.publicKey,
    name,
    trustedAt: candidate.trustedAt as number,
    expiresAt: candidate.expiresAt as number,
    lastSeenAt: candidate.lastSeenAt as number,
  };
}

export function sortTrustedDevices(records: TrustedDeviceRecord[]): TrustedDeviceRecord[] {
  return [...records].sort((a, b) => b.lastSeenAt - a.lastSeenAt || b.trustedAt - a.trustedAt);
}

export function formatTrustDate(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return new Date(timestamp).toISOString().slice(0, 10);
  }
}
