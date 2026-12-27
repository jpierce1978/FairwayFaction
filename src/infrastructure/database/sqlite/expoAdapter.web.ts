import initSqlJs from 'sql.js/dist/sql-asm.js';
import { openBrowserDatabase, type FileStore } from './browserAdapter';
import type { SqlDatabase } from './types';

export const DATABASE_NAME = 'fairwayfaction.db';
const STORE = 'files';

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function fileStore(idb: IDBDatabase): FileStore {
  return {
    load: () =>
      new Promise((resolve, reject) => {
        const request = idb.transaction(STORE).objectStore(STORE).get(DATABASE_NAME);
        request.onsuccess = () => resolve((request.result as Uint8Array | undefined) ?? null);
        request.onerror = () => reject(request.error);
      }),
    save: (file) =>
      new Promise((resolve, reject) => {
        const tx = idb.transaction(STORE, 'readwrite', { durability: 'strict' });
        tx.objectStore(STORE).put(file, DATABASE_NAME);
        // Only `complete` means the file is stored, not the request's own success.
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Browser storage failed.'));
      }),
  };
}

let owned: Promise<void> | null = null;
/** Two tabs would each save their own copy over the other's scores, so only one may be open. */
function claimOnlyTab(): Promise<void> {
  if (!('locks' in navigator)) return Promise.resolve();
  owned ??= new Promise<void>((resolve, reject) => {
    // The wait lets the previous page finish closing after a reload.
    navigator.locks
      .request(DATABASE_NAME, { signal: AbortSignal.timeout(3000) }, () => {
        resolve();
        return new Promise(() => undefined);
      })
      .catch(() => {
        owned = null;
        reject(new Error('FairwayFaction is open in another tab. Close it, then try again.'));
      });
  });
  return owned;
}

/** Browser beta only (DECISIONS D-50). Phones use expoAdapter.ts and real SQLite files. */
export async function openExpoDatabase(): Promise<SqlDatabase> {
  await claimOnlyTab();
  const [sqlite, idb] = await Promise.all([initSqlJs(), openStore()]);
  // Asks the browser not to clear the scores to save space. It may refuse.
  void navigator.storage?.persist?.().catch(() => false);
  return openBrowserDatabase(sqlite, fileStore(idb));
}
