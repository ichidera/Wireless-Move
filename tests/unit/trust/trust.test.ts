import { describe, expect, it } from 'vitest';
import {
  createTrustedDeviceRecord,
  formatTrustDate,
  normalizeTrustedDeviceRecord,
  sortTrustedDevices,
  touchTrustedDeviceRecord,
  TRUST_DURATION_MS,
  trustStateFor,
} from '../../../src/trust/trust';
import { deriveIdentityId } from '../../../src/trust/identity';

const PUBLIC_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAETestKeyMaterialThatIsLongEnoughForThePattern1234567890';
const IDENTITY_ID = 'A'.repeat(43);

describe('trusted device records', () => {
  it('trusts for 30 days and expires precisely at the deadline', () => {
    const now = 1_800_000_000_000;
    const record = createTrustedDeviceRecord(IDENTITY_ID, PUBLIC_KEY, '  Phone  ', now);
    expect(record).toMatchObject({
      identityId: IDENTITY_ID,
      publicKey: PUBLIC_KEY,
      name: 'Phone',
      trustedAt: now,
      expiresAt: now + TRUST_DURATION_MS,
      lastSeenAt: now,
    });
    expect(trustStateFor(undefined, now)).toBe('new');
    expect(trustStateFor(record, now)).toBe('trusted');
    expect(trustStateFor(record, record.expiresAt - 1)).toBe('trusted');
    expect(trustStateFor(record, record.expiresAt)).toBe('expired');
    expect(trustStateFor(record, record.expiresAt + 1)).toBe('expired');
  });

  it('refreshes name and last-seen without extending the expiry', () => {
    const record = createTrustedDeviceRecord(IDENTITY_ID, PUBLIC_KEY, 'Phone', 1_000);
    const touched = touchTrustedDeviceRecord(record, 'New Phone', 5_000);
    expect(touched.name).toBe('New Phone');
    expect(touched.lastSeenAt).toBe(5_000);
    expect(touched.trustedAt).toBe(record.trustedAt);
    expect(touched.expiresAt).toBe(record.expiresAt);
    expect(touchTrustedDeviceRecord(record, record.name, record.lastSeenAt)).toBe(record);
    expect(touchTrustedDeviceRecord(record, '   ', 5_000).name).toBe('Phone');
  });

  it('normalizes stored records and rejects malformed ones', async () => {
    const realPublicKeyRecord = createTrustedDeviceRecord(
      await deriveIdentityId(PUBLIC_KEY),
      PUBLIC_KEY,
      'Phone',
      100,
    );
    expect(await deriveIdentityId(PUBLIC_KEY)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(normalizeTrustedDeviceRecord(realPublicKeyRecord)).toEqual(realPublicKeyRecord);
    expect(normalizeTrustedDeviceRecord({ ...realPublicKeyRecord, name: '  Desk  ' })?.name).toBe('Desk');
    if (normalizeTrustedDeviceRecord(realPublicKeyRecord)) {
      expect(normalizeTrustedDeviceRecord(realPublicKeyRecord)?.identityId).toBe(realPublicKeyRecord.identityId);
    }
    expect(normalizeTrustedDeviceRecord(null)).toBeNull();
    expect(normalizeTrustedDeviceRecord({ ...realPublicKeyRecord, identityId: 'short' })).toBeNull();
    expect(normalizeTrustedDeviceRecord({ ...realPublicKeyRecord, publicKey: 'bad' })).toBeNull();
    expect(normalizeTrustedDeviceRecord({ ...realPublicKeyRecord, name: '   ' })).toBeNull();
    expect(normalizeTrustedDeviceRecord({ ...realPublicKeyRecord, expiresAt: -1 })).toBeNull();
    expect(normalizeTrustedDeviceRecord({ ...realPublicKeyRecord, trustedAt: 'soon' })).toBeNull();
  });

  it('sorts most recently seen records first and formats dates', () => {
    const a = createTrustedDeviceRecord(IDENTITY_ID, PUBLIC_KEY, 'A', 1_000);
    const b = { ...createTrustedDeviceRecord('B'.repeat(43), PUBLIC_KEY, 'B', 1_000), lastSeenAt: 5_000 };
    const c = { ...createTrustedDeviceRecord('C'.repeat(43), PUBLIC_KEY, 'C', 2_000), lastSeenAt: 2_500 };
    expect(sortTrustedDevices([a, b, c]).map((record) => record.name)).toEqual(['B', 'C', 'A']);
    expect(formatTrustDate(0)).toMatch(/1970|1969/);
  });
});
