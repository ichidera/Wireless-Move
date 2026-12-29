import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TransferBatchView } from '../../../src/transfer/transfer-manager';
import { AppPersistence } from '../../../src/storage/app-store';
import { createTrustedDeviceRecord, trustStateFor } from '../../../src/trust/trust';

function batch(id: string, status: TransferBatchView['status'], finishedAt: number): TransferBatchView {
  return {
    id,
    direction: 'out',
    status,
    peerId: 'peer-1',
    peerName: 'Phone',
    files: [{ id: 'f1', name: 'notes.txt', size: 12, type: 'text/plain', status: 'done', transferred: 12 }],
    totalBytes: 12,
    transferredBytes: status === 'done' ? 12 : 0,
    bytesPerSec: 0,
    createdAt: finishedAt - 1_000,
    startedAt: finishedAt - 500,
    finishedAt,
    error: status === 'failed' ? 'Connection lost.' : null,
  };
}

describe('AppPersistence fallback', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps identity, trust and final transfer history in memory without IndexedDB', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const persistence = await AppPersistence.open();
    expect(persistence.isPersistent).toBe(false);

    const identity = await persistence.loadOrCreateIdentity();
    expect(identity.identityId).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await persistence.loadOrCreateIdentity()).toBe(identity);

    const record = createTrustedDeviceRecord(
      identity.identityId,
      identity.publicKey,
      'Phone',
      1_000,
    );
    await persistence.saveTrustedDevice(record);
    expect(persistence.getTrustedDevice(identity.identityId)?.name).toBe('Phone');
    expect(trustStateFor(persistence.getTrustedDevice(identity.identityId), record.trustedAt + 1)).toBe('trusted');
    await persistence.deleteTrustedDevice(identity.identityId);
    expect(persistence.getTrustedDevices()).toEqual([]);

    expect(persistence.recordBatch(batch('active', 'transferring', 2_000), {
      peerIdentityId: identity.identityId,
      peerTrusted: true,
    })).toBeNull();

    const done = persistence.recordBatch(batch('done-1', 'done', 2_000), {
      peerIdentityId: identity.identityId,
      peerTrusted: true,
    });
    expect(done).toMatchObject({
      id: 'done-1',
      direction: 'out',
      peerName: 'Phone',
      peerIdentityId: identity.identityId,
      peerTrusted: true,
      status: 'done',
      fileCount: 1,
      totalBytes: 12,
    });
    expect(
      persistence.recordBatch(batch('done-1', 'done', 2_000), { peerIdentityId: null, peerTrusted: false }),
    ).toBeNull();
    expect(persistence.getHistory()).toHaveLength(1);

    await persistence.clearHistory();
    expect(persistence.getHistory()).toEqual([]);
  });

  it('prunes old history entries beyond the cap', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const persistence = await AppPersistence.open();
    for (let index = 0; index < 102; index += 1) {
      persistence.recordBatch(batch(`batch-${index}`, index % 2 === 0 ? 'done' : 'canceled', 10_000 + index), {
        peerIdentityId: null,
        peerTrusted: false,
      });
    }
    const history = persistence.getHistory();
    expect(history).toHaveLength(100);
    expect(history[0]?.id).toBe('batch-101');
    expect(history.at(-1)?.id).toBe('batch-2');
  });
});
