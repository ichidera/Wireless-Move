// Minimal Promise wrapper around the browser's IndexedDB. Every operation
// resolves to a fallback-friendly value instead of throwing so private-mode
// or blocked-storage environments can still use the app in memory.

export const DB_NAME = 'wireless-move';
export const DB_VERSION = 1;

export const DB_STORE = {
  identity: 'identity',
  trustedDevices: 'trustedDevices',
  transferHistory: 'transferHistory',
} as const;

export type DbStoreName = (typeof DB_STORE)[keyof typeof DB_STORE];

function ensureStores(db: IDBDatabase): void {
  if (!db.objectStoreNames.contains(DB_STORE.identity)) {
    db.createObjectStore(DB_STORE.identity, { keyPath: 'key' });
  }
  if (!db.objectStoreNames.contains(DB_STORE.trustedDevices)) {
    db.createObjectStore(DB_STORE.trustedDevices, { keyPath: 'identityId' });
  }
  if (!db.objectStoreNames.contains(DB_STORE.transferHistory)) {
    db.createObjectStore(DB_STORE.transferHistory, { keyPath: 'id' });
  }
}

/** Opens (and upgrades) the local app database, or resolves null when unavailable. */
export function openAppDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (db: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      resolve(db);
    };

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      finish(null);
      return;
    }

    request.onupgradeneeded = () => {
      try {
        ensureStores(request.result);
      } catch {
        // If the schema cannot be created the open handler below resolves null.
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      finish(db);
    };
    request.onerror = () => finish(null);
    request.onblocked = () => finish(null);
  });
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Storage request failed'));
  });
}

export async function dbGet<T>(db: IDBDatabase, store: DbStoreName, key: IDBValidKey): Promise<T | undefined> {
  try {
    const tx = db.transaction(store, 'readonly');
    return (await requestResult(tx.objectStore(store).get(key))) as T | undefined;
  } catch {
    return undefined;
  }
}

export async function dbGetAll<T>(db: IDBDatabase, store: DbStoreName): Promise<T[]> {
  try {
    const tx = db.transaction(store, 'readonly');
    const result = await requestResult(tx.objectStore(store).getAll());
    return result as T[];
  } catch {
    return [];
  }
}

/** Writes a record and waits for the transaction to commit. */
export async function dbPut(db: IDBDatabase, store: DbStoreName, value: unknown): Promise<boolean> {
  try {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    return await transactionDone(tx);
  } catch {
    return false;
  }
}

export async function dbDelete(db: IDBDatabase, store: DbStoreName, key: IDBValidKey): Promise<boolean> {
  try {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    return await transactionDone(tx);
  } catch {
    return false;
  }
}

export async function dbClear(db: IDBDatabase, store: DbStoreName): Promise<boolean> {
  try {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    return await transactionDone(tx);
  } catch {
    return false;
  }
}

function transactionDone(tx: IDBTransaction): Promise<boolean> {
  return new Promise((resolve) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => resolve(false);
    tx.onabort = () => resolve(false);
  });
}
