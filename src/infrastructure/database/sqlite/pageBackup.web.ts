import type { CopyStore } from './backedUpStore';

/** The part of the hosting page's private storage that this app uses. */
interface PageDoc {
  get(): Promise<{
    exists: boolean;
    data(): Record<string, unknown> | undefined;
    metadata: { fromCache: boolean };
  }>;
  set(data: Record<string, unknown>): Promise<void>;
}
interface PageHost {
  use(name: 'db'): Promise<{ doc(path: string): PageDoc } | null>;
  use(name: 'user'): Promise<{ id(): Promise<string | null> } | null>;
}

const host = () => (globalThis as { claude?: PageHost }).claude;

export const isHosted = () => typeof host()?.use === 'function';

async function through(file: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const piped = new Blob([file as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

function toText(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}
const toBytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The backup did not answer.')), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/** Keeps the copy in storage that only the signed-in viewer can read. */
export function pageBackup(): CopyStore {
  let found: PageDoc | null = null;
  const open = async (): Promise<PageDoc> => {
    if (found) return found;
    const [db, user] = await Promise.all([host()!.use('db'), host()!.use('user')]);
    const id = await user?.id();
    if (!db || !id) throw new Error('The backup is not available. Reload the page.');
    return (found = db.doc(`data/users/${id}/fairwayfaction`));
  };
  return {
    read: () =>
      within(
        20_000,
        open().then(async (doc) => {
          const snap = await doc.get();
          if (snap.metadata.fromCache) throw new Error('No signal to check the backup.');
          if (!snap.exists) return null;
          const { rev, file, by } = snap.data() as { rev: number; file: string; by?: string };
          return { rev, by, file: await through(toBytes(file), new DecompressionStream('gzip')) };
        }),
      ),
    write: ({ rev, file, by }) =>
      within(
        20_000,
        open().then(async (doc) => {
          const packed = toText(await through(file, new CompressionStream('gzip')));
          await doc.set({
            rev,
            file: packed,
            ...(by ? { by } : {}),
            savedAt: new Date().toISOString(),
          });
        }),
      ),
  };
}
