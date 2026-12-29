import { describe, expect, it } from 'vitest';
import {
  createDeviceIdentityRecord,
  deriveIdentityId,
  identityFingerprint,
  identityFromRecord,
  isValidIdentityPublicKey,
  isValidIdentitySignature,
  restoreDeviceIdentity,
  signWithIdentity,
  verifyIdentitySignature,
} from '../../../src/trust/identity';

describe('persistent device identity', () => {
  it('creates a P-256 identity whose id is derived from the public key', async () => {
    const record = await createDeviceIdentityRecord();
    expect(record.identityId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(isValidIdentityPublicKey(record.publicKey)).toBe(true);
    expect(await deriveIdentityId(record.publicKey)).toBe(record.identityId);
    expect(record.identityId).not.toBe(await (await createDeviceIdentityRecord()).identityId);
    expect(record.privateKey.extractable).toBe(false);
    expect(record.privateKey.type).toBe('private');
  });

  it('signs and verifies a transcript, rejecting tampering and wrong keys', async () => {
    const first = await createDeviceIdentityRecord();
    const second = await createDeviceIdentityRecord();
    const message = 'wireless-move/transcript|peer-a|peer-b|123456';
    const signature = await signWithIdentity(first.privateKey, message);
    expect(isValidIdentitySignature(signature)).toBe(true);
    expect(await verifyIdentitySignature(first.publicKey, message, signature)).toBe(true);
    expect(await verifyIdentitySignature(first.publicKey, `${message}!`, signature)).toBe(false);
    expect(await verifyIdentitySignature(second.publicKey, message, signature)).toBe(false);
    expect(await verifyIdentitySignature('not-a-key', message, signature)).toBe(false);
    expect(await verifyIdentitySignature(first.publicKey, message, 'not-a-signature')).toBe(false);
  });

  it('restores stored records and rejects corrupt or mismatched ones', async () => {
    const record = await createDeviceIdentityRecord();
    const restored = await restoreDeviceIdentity(record);
    expect(restored).not.toBeNull();
    expect(restored?.identityId).toBe(record.identityId);
    expect(restored?.fingerprint).toBe(identityFingerprint(record.identityId));
    expect(restored?.fingerprint).toMatch(/^[A-Z0-9_-]{4}-[A-Z0-9_-]{4}-[A-Z0-9_-]{4}-[A-Z0-9_-]{4}$/);

    expect(await restoreDeviceIdentity(null)).toBeNull();
    expect(await restoreDeviceIdentity({ ...record, key: 'other' })).toBeNull();
    expect(await restoreDeviceIdentity({ ...record, version: 2 })).toBeNull();
    expect(await restoreDeviceIdentity({ ...record, identityId: 'A'.repeat(43) })).toBeNull();
    expect(await restoreDeviceIdentity({ ...record, privateKey: 'not-a-key' })).toBeNull();
    expect(await restoreDeviceIdentity({ ...record, createdAt: Number.NaN })).toBeNull();

    const other = await createDeviceIdentityRecord();
    expect(await restoreDeviceIdentity({ ...record, privateKey: other.privateKey })).toBeNull();

    const view = identityFromRecord(record);
    expect(view.fingerprint).toBe(restored?.fingerprint);
  });

  it('formats fingerprints from the first 16 characters in groups of four', () => {
    expect(identityFingerprint('abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG')).toBe('ABCD-EFGH-IJKL-MNOP');
    expect(identityFingerprint('ABC')).toBe('ABC');
  });
});
