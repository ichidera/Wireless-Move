import { sanitizeDeviceName } from '../core/device';
import type { TransferBatchView, TransferStatus } from './transfer-manager';

export const MAX_HISTORY_ENTRIES = 100;
export const MAX_STORED_HISTORY_FILES = 12;

export type HistoryStatus = 'done' | 'declined' | 'canceled' | 'failed';

export interface TransferHistoryFile {
  name: string;
  size: number;
  type: string;
}

export interface TransferHistoryEntry {
  /** Same as the batch id; final batches are recorded once. */
  id: string;
  direction: 'in' | 'out';
  peerName: string;
  peerIdentityId: string | null;
  peerTrusted: boolean;
  status: HistoryStatus;
  fileCount: number;
  files: TransferHistoryFile[];
  totalBytes: number;
  error: string | null;
  createdAt: number;
  finishedAt: number;
}

export interface HistoryMeta {
  peerIdentityId: string | null;
  peerTrusted: boolean;
}

const HISTORY_STATUSES: ReadonlySet<TransferStatus> = new Set(['done', 'declined', 'canceled', 'failed']);

export function isHistoryStatus(status: TransferStatus): status is HistoryStatus {
  return HISTORY_STATUSES.has(status);
}

function finiteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function createHistoryEntry(batch: TransferBatchView, meta: HistoryMeta): TransferHistoryEntry | null {
  if (!isHistoryStatus(batch.status)) return null;
  const peerName = sanitizeDeviceName(batch.peerName) ?? 'Nearby device';
  const finishedAt = batch.finishedAt ?? Date.now();
  return {
    id: batch.id,
    direction: batch.direction,
    peerName,
    peerIdentityId: meta.peerIdentityId,
    peerTrusted: meta.peerTrusted,
    status: batch.status,
    fileCount: batch.files.length,
    files: batch.files.slice(0, MAX_STORED_HISTORY_FILES).map((file) => ({
      name: file.name,
      size: file.size,
      type: file.type,
    })),
    totalBytes: batch.totalBytes,
    error: batch.error ? batch.error.slice(0, 160) : null,
    createdAt: batch.createdAt,
    finishedAt,
  };
}

export function normalizeHistoryEntry(value: unknown): TransferHistoryEntry | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as Partial<TransferHistoryEntry>;
  if (typeof candidate.id !== 'string' || candidate.id.length === 0 || candidate.id.length > 64) return null;
  if (candidate.direction !== 'in' && candidate.direction !== 'out') return null;
  const peerName = sanitizeDeviceName(candidate.peerName);
  if (!peerName) return null;
  if (typeof candidate.status !== 'string' || !HISTORY_STATUSES.has(candidate.status as TransferStatus)) {
    return null;
  }
  if (!finiteNonNegative(candidate.fileCount) || !Number.isInteger(candidate.fileCount)) return null;
  if (!finiteNonNegative(candidate.totalBytes)) return null;
  if (!finiteNonNegative(candidate.createdAt) || !finiteNonNegative(candidate.finishedAt)) return null;
  if (candidate.peerIdentityId !== null && typeof candidate.peerIdentityId !== 'string') return null;
  const files: TransferHistoryFile[] = [];
  if (Array.isArray(candidate.files)) {
    for (const item of candidate.files.slice(0, MAX_STORED_HISTORY_FILES)) {
      if (typeof item !== 'object' || item === null) continue;
      const file = item as Partial<TransferHistoryFile>;
      if (typeof file.name !== 'string' || !finiteNonNegative(file.size)) continue;
      files.push({
        name: file.name.slice(0, 255),
        size: file.size,
        type: typeof file.type === 'string' ? file.type.slice(0, 255) : '',
      });
    }
  }
  return {
    id: candidate.id,
    direction: candidate.direction,
    peerName,
    peerIdentityId: candidate.peerIdentityId,
    peerTrusted: candidate.peerTrusted === true,
    status: candidate.status as HistoryStatus,
    fileCount: candidate.fileCount,
    files,
    totalBytes: candidate.totalBytes,
    error: typeof candidate.error === 'string' ? candidate.error.slice(0, 160) : null,
    createdAt: candidate.createdAt,
    finishedAt: candidate.finishedAt,
  };
}

export function sortHistoryEntries(entries: TransferHistoryEntry[]): TransferHistoryEntry[] {
  return [...entries].sort((a, b) => b.finishedAt - a.finishedAt);
}

export function pruneHistoryEntries(
  entries: TransferHistoryEntry[],
  maxEntries = MAX_HISTORY_ENTRIES,
): TransferHistoryEntry[] {
  return sortHistoryEntries(entries).slice(0, maxEntries);
}
