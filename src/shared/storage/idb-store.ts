import { MAX_PENDING_AGE_MS } from '../constants/defaults';
import type { PendingRecording } from '../types/recording';

const DB_NAME = 'ghab-storage-v1';
const DB_VERSION = 1;
const HANDLES_STORE = 'handles';
const PENDING_STORE = 'pending';
const DIRECTORY_HANDLE_KEY = 'default-save-directory';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HANDLES_STORE)) {
        db.createObjectStore(HANDLES_STORE);
      }
      if (!db.objectStoreNames.contains(PENDING_STORE)) {
        db.createObjectStore(PENDING_STORE, { keyPath: 'id' });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function wrapRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

export async function saveDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(HANDLES_STORE, 'readwrite');
  await wrapRequest(tx.objectStore(HANDLES_STORE).put(handle, DIRECTORY_HANDLE_KEY));
}

export async function getDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  const db = await openDatabase();
  const tx = db.transaction(HANDLES_STORE, 'readonly');
  const result = await wrapRequest(tx.objectStore(HANDLES_STORE).get(DIRECTORY_HANDLE_KEY));
  return (result as FileSystemDirectoryHandle | undefined) ?? null;
}

export async function clearDirectoryHandle(): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(HANDLES_STORE, 'readwrite');
  await wrapRequest(tx.objectStore(HANDLES_STORE).delete(DIRECTORY_HANDLE_KEY));
}

export async function savePendingRecording(record: PendingRecording): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(PENDING_STORE, 'readwrite');
  await wrapRequest(tx.objectStore(PENDING_STORE).put(record));
}

export async function getPendingRecording(id: string): Promise<PendingRecording | null> {
  const db = await openDatabase();
  const tx = db.transaction(PENDING_STORE, 'readonly');
  const result = await wrapRequest(tx.objectStore(PENDING_STORE).get(id));
  return (result as PendingRecording | undefined) ?? null;
}

export async function deletePendingRecording(id: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(PENDING_STORE, 'readwrite');
  await wrapRequest(tx.objectStore(PENDING_STORE).delete(id));
}

export async function listPendingRecordings(): Promise<PendingRecording[]> {
  const db = await openDatabase();
  const tx = db.transaction(PENDING_STORE, 'readonly');
  const result = await wrapRequest(tx.objectStore(PENDING_STORE).getAll());
  return (result as PendingRecording[]) ?? [];
}

export async function pruneOldPendingRecordings(maxAgeMs = MAX_PENDING_AGE_MS): Promise<number> {
  const cutoff = Date.now() - maxAgeMs;
  const all = await listPendingRecordings();
  let removed = 0;
  for (const item of all) {
    if (item.createdAt < cutoff) {
      await deletePendingRecording(item.id);
      removed += 1;
    }
  }
  return removed;
}
