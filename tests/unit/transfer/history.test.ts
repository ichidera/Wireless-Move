import { describe, expect, it } from 'vitest';
import type { TransferBatchView } from '../../../src/transfer/transfer-manager';
import {
  createHistoryEntry,
  isHistoryStatus,
  MAX_HISTORY_ENTRIES,
  MAX_STORED_HISTORY_FILES,
  normalizeHistoryEntry,
  pruneHistoryEntries,
  sortHistoryEntries,
} from '../../../src/transfer/history';

function batch(overrides: Partial<TransferBatchView> = {}): TransferBatchView {
  return {
    id: 'batch-1',
    direction: 'out',
    status: 'done',
    peerId: 'peer-b',
    peerName: '  Phone  ',
    files: [
      {
        id: 'f1',
        name: 'photo.jpg',
        size: 1200,
        type: 'image/jpeg',
        status: 'done',
        transferred: 1200,
      },
      {
        id: 'f2',
        name: 'notes.txt',
        size: 300,
        type: 'text/plain',
        status: 'done',
        transferred: 300,
      },
    ],
    totalBytes: 1500,
    transferredBytes: 1500,
    bytesPerSec: 0,
    createdAt: 1_000,
    startedAt: 1_100,
    finishedAt: 2_000,
    error: null,
    ...overrides,
  };
}

describe('transfer history entries', () => {
  it('records only final statuses and keeps metadata, not file contents', () => {
    expect(isHistoryStatus('done')).toBe(true);
    expect(isHistoryStatus('failed')).toBe(true);
    expect(isHistoryStatus('incoming')).toBe(false);
    expect(isHistoryStatus('transferring')).toBe(false);

    expect(createHistoryEntry(batch({ status: 'transferring' }), { peerIdentityId: null, peerTrusted: false })).toBeNull();
    expect(createHistoryEntry(batch({ status: 'asking' }), { peerIdentityId: null, peerTrusted: false })).toBeNull();
    expect(createHistoryEntry(batch({ status: 'queued' }), { peerIdentityId: null, peerTrusted: false })).toBeNull();

    const entry = createHistoryEntry(batch(), { peerIdentityId: 'A'.repeat(43), peerTrusted: true });
    expect(entry).toMatchObject({
      id: 'batch-1',
      direction: 'out',
      peerName: 'Phone',
      peerIdentityId: 'A'.repeat(43),
      peerTrusted: true,
      status: 'done',
      fileCount: 2,
      totalBytes: 1500,
      error: null,
      createdAt: 1_000,
      finishedAt: 2_000,
    });
    expect(entry?.files).toEqual([
      { name: 'photo.jpg', size: 1200, type: 'image/jpeg' },
      { name: 'notes.txt', size: 300, type: 'text/plain' },
    ]);
    expect(JSON.stringify(entry)).not.toContain('blobUrl');
    const noFiles = createHistoryEntry(
      batch({ status: 'failed', files: [], error: 'x'.repeat(500), finishedAt: null }),
      { peerIdentityId: null, peerTrusted: false },
    );
    expect(noFiles?.fileCount).toBe(0);
    expect(noFiles?.error).toHaveLength(160);
    expect(noFiles?.finishedAt).toBeTypeOf('number');
  });

  it('caps stored file names per entry', () => {
    const many = Array.from({ length: MAX_STORED_HISTORY_FILES + 5 }, (_, index) => ({
      id: `f${index}`,
      name: `file-${index}.bin`,
      size: index,
      type: 'application/octet-stream',
      status: 'done' as const,
      transferred: index,
    }));
    const entry = createHistoryEntry(batch({ files: many, totalBytes: 100 }), {
      peerIdentityId: null,
      peerTrusted: false,
    });
    expect(entry?.fileCount).toBe(many.length);
    expect(entry?.files).toHaveLength(MAX_STORED_HISTORY_FILES);
  });

  it('normalizes stored entries and rejects corrupt ones', () => {
    const entry = createHistoryEntry(batch(), { peerIdentityId: 'B'.repeat(43), peerTrusted: true });
    expect(entry).not.toBeNull();
    expect(normalizeHistoryEntry(entry)).toEqual(entry);
    expect(normalizeHistoryEntry(null)).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, id: '' })).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, id: 'x'.repeat(65) })).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, direction: 'sideways' })).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, status: 'incoming' })).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, peerName: '   ' })).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, fileCount: 1.5 })).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, totalBytes: -1 })).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, peerIdentityId: 42 })).toBeNull();
    expect(normalizeHistoryEntry({ ...entry, peerTrusted: 'yes' })?.peerTrusted).toBe(false);
    expect(normalizeHistoryEntry({ ...entry, files: 'not-an-array' })?.files).toEqual([]);
  });

  it('sorts newest first and prunes past the limit', () => {
    const entries = Array.from({ length: MAX_HISTORY_ENTRIES + 3 }, (_, index) =>
      createHistoryEntry(batch({ id: `batch-${index}`, finishedAt: 1_000 + index }), {
        peerIdentityId: null,
        peerTrusted: false,
      }),
    ).filter((entry): entry is NonNullable<typeof entry> => entry !== null);
    expect(sortHistoryEntries(entries)[0]?.id).toBe(`batch-${MAX_HISTORY_ENTRIES + 2}`);
    const pruned = pruneHistoryEntries(entries);
    expect(pruned).toHaveLength(MAX_HISTORY_ENTRIES);
    expect(pruned[0]?.id).toBe(`batch-${MAX_HISTORY_ENTRIES + 2}`);
    expect(pruned[pruned.length - 1]?.id).toBe('batch-3');
  });
});
