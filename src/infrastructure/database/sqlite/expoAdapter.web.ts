import initSqlJs from 'sql.js/dist/sql-asm.js';
import { backedUpStore, type CopyStore, type SavedFile } from './backedUpStore';
import { backupStatus } from './backupStatus';
import { openBrowserDatabase, type FileStore } from './browserAdapter';
import { isHosted, pageBackup } from './pageBackup.web';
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

function browserCopy(idb: IDBDatabase): CopyStore {
  return {
    read: () =>
      new Promise((resolve, reject) => {
        const request = idb.transaction(STORE).objectStore(STORE).get(DATABASE_NAME);
        request.onsuccess = () => resolve((request.result as SavedFile | undefined) ?? null);
        request.onerror = () => reject(request.error);
      }),
    write: (copy) =>
      new Promise((resolve, reject) => {
        const tx = idb.transaction(STORE, 'readwrite', { durability: 'strict' });
        tx.objectStore(STORE).put(copy, DATABASE_NAME);
        // Only `complete` means the file is stored, not the request's own success.
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Browser storage failed.'));
      }),
  };
}

/** Without a host (a developer's own browser) there is nowhere to back up to. */
function browserOnly(copies: CopyStore): FileStore {
  return {
    load: async () => (await copies.read())?.file ?? null,
    save: (file) => copies.write({ rev: 0, file }),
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

/** Browser beta only (DECISIONS D-100). Phones use expoAdapter.ts and real SQLite files. */
export async function openExpoDatabase(): Promise<SqlDatabase> {
  await claimOnlyTab();
  const [sqlite, idb] = await Promise.all([initSqlJs(), openStore()]);
  // Asks the browser not to clear the scores to save space. It may refuse.
  void navigator.storage?.persist?.().catch(() => false);
  const copies = browserCopy(idb);
  if (!isHosted()) return openBrowserDatabase(sqlite, browserOnly(copies));
  const store = backedUpStore(copies, pageBackup(), { onState: backupStatus.set });
  window.addEventListener('online', store.retryNow);
  document.addEventListener('visibilitychange', store.retryNow);
  return openBrowserDatabase(sqlite, store);
}
