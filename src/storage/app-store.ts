import {
  createHistoryEntry,
  normalizeHistoryEntry,
  pruneHistoryEntries,
  sortHistoryEntries,
  type HistoryMeta,
  type TransferHistoryEntry,
} from '../transfer/history';
import type { TransferBatchView } from '../transfer/transfer-manager';
import {
  createDeviceIdentityRecord,
  identityFromRecord,
  restoreDeviceIdentity,
  type DeviceIdentity,
  type StoredDeviceIdentity,
} from '../trust/identity';
import {
  normalizeTrustedDeviceRecord,
  sortTrustedDevices,
  type TrustedDeviceRecord,
} from '../trust/trust';
import {
  DB_STORE,
  dbClear,
  dbDelete,
  dbGet,
  dbGetAll,
  dbPut,
  openAppDatabase,
} from './db';

const IDENTITY_LOCK_NAME = 'wireless-move-identity';
const IDENTITY_KEY = 'local';

interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

function identityLockManager(): LockManagerLike | null {
  if (typeof navigator === 'undefined') return null;
  const locks = (navigator as Navigator & { locks?: LockManagerLike }).locks;
  return locks && typeof locks.request === 'function' ? locks : null;
}

/**
 * Persists device identity, trusted-device tokens and transfer history in
 * IndexedDB. Falls back to in-memory storage when IndexedDB is unavailable or
 * blocked, so every feature still works for the current session.
 */
export class AppPersistence {
  private readonly db: IDBDatabase | null;
  private readonly trusted = new Map<string, TrustedDeviceRecord>();
  private historyEntries: TransferHistoryEntry[] = [];
  private memoryIdentity: DeviceIdentity | null = null;

  private constructor(db: IDBDatabase | null) {
    this.db = db;
  }

  static async open(): Promise<AppPersistence> {
    const persistence = new AppPersistence(await openAppDatabase());
    await persistence.loadTrust();
    await persistence.loadHistoryFromDisk();
    return persistence;
  }

  get isPersistent(): boolean {
    return this.db !== null;
  }

  // ---------------------------------------------------------------------------
  // Identity

  async loadOrCreateIdentity(): Promise<DeviceIdentity> {
    if (!this.db) {
      this.memoryIdentity ??= identityFromRecord(await createDeviceIdentityRecord());
      return this.memoryIdentity;
    }

    const load = async (): Promise<DeviceIdentity> => {
      const stored = await dbGet<StoredDeviceIdentity>(this.db!, DB_STORE.identity, IDENTITY_KEY);
      const restored = await restoreDeviceIdentity(stored);
      if (restored) return restored;

      const record = await createDeviceIdentityRecord();
      await dbPut(this.db!, DB_STORE.identity, record);
      return identityFromRecord(record);
    };

    const locks = identityLockManager();
    try {
      return locks ? await locks.request(IDENTITY_LOCK_NAME, load) : await load();
    } catch {
      this.memoryIdentity ??= identityFromRecord(await createDeviceIdentityRecord());
      return this.memoryIdentity;
    }
  }

  // ---------------------------------------------------------------------------
  // Trusted devices

  private async loadTrust(): Promise<void> {
    if (!this.db) return;
    const records = await dbGetAll<unknown>(this.db, DB_STORE.trustedDevices);
    for (const raw of records) {
      const record = normalizeTrustedDeviceRecord(raw);
      if (record) this.trusted.set(record.identityId, record);
    }
  }

  getTrustedDevices(): TrustedDeviceRecord[] {
    return sortTrustedDevices([...this.trusted.values()]);
  }

  getTrustedDevice(identityId: string): TrustedDeviceRecord | undefined {
    return this.trusted.get(identityId);
  }

  async saveTrustedDevice(record: TrustedDeviceRecord): Promise<void> {
    this.trusted.set(record.identityId, record);
    if (this.db) await dbPut(this.db, DB_STORE.trustedDevices, record);
  }

  async deleteTrustedDevice(identityId: string): Promise<void> {
    this.trusted.delete(identityId);
    if (this.db) await dbDelete(this.db, DB_STORE.trustedDevices, identityId);
  }

  // ---------------------------------------------------------------------------
  // Transfer history

  private async loadHistoryFromDisk(): Promise<void> {
    if (!this.db) return;
    const raw = await dbGetAll<unknown>(this.db, DB_STORE.transferHistory);
    const entries: TransferHistoryEntry[] = [];
    for (const item of raw) {
      const entry = normalizeHistoryEntry(item);
      if (entry) entries.push(entry);
    }
    this.historyEntries = pruneHistoryEntries(entries);
  }

  getHistory(): TransferHistoryEntry[] {
    return [...this.historyEntries];
  }

  /** Records a finished batch once and trims the oldest entries past the cap. */
  recordBatch(batch: TransferBatchView, meta: HistoryMeta): TransferHistoryEntry | null {
    const entry = createHistoryEntry(batch, meta);
    if (!entry) return null;
    if (this.historyEntries.some((existing) => existing.id === entry.id)) return null;
    const before = this.historyEntries;
    const after = pruneHistoryEntries([entry, ...before]);
    this.historyEntries = after;
    if (this.db) {
      void dbPut(this.db, DB_STORE.transferHistory, entry);
      const kept = new Set(after.map((item) => item.id));
      for (const removed of before) {
        if (!kept.has(removed.id)) void dbDelete(this.db, DB_STORE.transferHistory, removed.id);
      }
    }
    return entry;
  }

  async clearHistory(): Promise<void> {
    this.historyEntries = [];
    if (this.db) await dbClear(this.db, DB_STORE.transferHistory);
  }
}

// Re-exported for callers that only need the sorted snapshot helper.
export { sortHistoryEntries };
