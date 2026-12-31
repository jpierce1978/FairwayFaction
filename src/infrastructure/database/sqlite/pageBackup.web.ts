import type { BackupStore } from './backedUpStore';

/** The part of the hosting page's private storage that this app uses. */
interface PageDoc {
  get(): Promise<{
    exists: boolean;
    data(): Record<string, unknown> | undefined;
    metadata: { fromCache: boolean };
  }>;
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  collection(path: string): { doc(id: string): PageDoc };
}

/** Text saved as several documents, named `<id>-0`, `<id>-1` and so on. */
interface PartSet {
  id: string;
  count: number;
}
interface Saved {
  rev: number;
  by?: string;
  /** The whole file, when it fits in one document. */
  file?: string;
  parts?: PartSet;
  /** Parts of earlier copies that are still to be deleted. */
  old?: PartSet[];
}

/** The page's storage refuses a document over 256 KiB. A few rounds of golf are bigger than that. */
const PART_LENGTH = 200_000;
/** A save that timed out can still land. Until this long after, the parts it names must exist. */
const KEEP_OLD_MS = 120_000;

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
export function pageBackup(): BackupStore {
  let found: PageDoc | null = null;
  /** What the main document last held. Undefined until it has been read. */
  let seen: Saved | null | undefined;
  /** Parts this page has replaced or given up on, and when. */
  const replaced = new Map<string, { set: PartSet; at: number }>();

  const open = async (): Promise<PageDoc> => {
    if (found) return found;
    const [db, user] = await Promise.all([host()!.use('db'), host()!.use('user')]);
    const id = await user?.id();
    if (!db || !id) throw new Error('The backup is not available. Reload the page.');
    return (found = db.doc(`data/users/${id}/fairwayfaction`));
  };
  /** Each step has its own time limit, so a big backup on a slow signal still gets through. */
  const step = <T>(work: (main: PageDoc) => Promise<T>) => within(20_000, open().then(work));

  const partsOf = (main: PageDoc, { id, count }: PartSet) =>
    Array.from({ length: count }, (_, i) => main.collection('parts').doc(`${id}-${i}`));

  const readDoc = async (doc: PageDoc) => {
    const snap = await doc.get();
    if (snap.metadata.fromCache) throw new Error('No signal to check the backup.');
    return snap.exists ? snap.data() : null;
  };
  const readMain = async () => (seen = (await step(readDoc)) as Saved | null);

  const readText = async ({ file, parts }: Saved): Promise<string> => {
    if (!parts) return file!;
    const texts: string[] = [];
    for (let i = 0; i < parts.count; i++) {
      const part = await step((main) => readDoc(partsOf(main, parts)[i]!));
      if (!part) throw new Error('Part of the backup is missing.');
      texts.push(part.text as string);
    }
    return texts.join('');
  };

  const deleteReplaced = async () => {
    for (const [id, { set, at }] of replaced) {
      if (Date.now() - at < KEEP_OLD_MS) continue;
      await step((main) => Promise.all(partsOf(main, set).map((part) => part.delete())));
      replaced.delete(id);
    }
  };

  return {
    peek: async () => {
      const saved = await readMain();
      return saved && { rev: saved.rev, by: saved.by };
    },
    read: async () => {
      const saved = await readMain();
      if (!saved) return null;
      const file = await through(toBytes(await readText(saved)), new DecompressionStream('gzip'));
      return { rev: saved.rev, by: saved.by, file };
    },
    write: async ({ rev, file, by }) => {
      const text = toText(await through(file, new CompressionStream('gzip')));
      const before = seen === undefined ? await readMain() : seen;
      // Left by an earlier visit, so no save of ours can still be on its way to them.
      for (const set of before?.old ?? [])
        if (!replaced.has(set.id)) replaced.set(set.id, { set, at: 0 });

      let parts: PartSet | undefined;
      if (text.length > PART_LENGTH) {
        // A new name every time: the copy being replaced stays whole until this one is complete.
        const id = `${rev}-${Math.random().toString(36).slice(2)}`;
        parts = { id, count: Math.ceil(text.length / PART_LENGTH) };
        replaced.set(id, { set: parts, at: Date.now() }); // forgotten below, once it is in use
        for (let i = 0; i < parts.count; i++) {
          const part = text.slice(i * PART_LENGTH, (i + 1) * PART_LENGTH);
          await step((main) => partsOf(main, parts!)[i]!.set({ text: part }));
        }
      }
      if (before?.parts) replaced.set(before.parts.id, { set: before.parts, at: Date.now() });
      const old = [...replaced.values()].map(({ set }) => set).filter(({ id }) => id !== parts?.id);
      const main: Saved = {
        rev,
        ...(parts ? { parts } : { file: text }),
        ...(old.length ? { old } : {}),
        ...(by ? { by } : {}),
      };
      seen = undefined; // until it answers, either copy could be the one stored
      await step((doc) => doc.set({ ...main, savedAt: new Date().toISOString() }));
      seen = main;
      if (parts) replaced.delete(parts.id);
      // The copy is safe by now, so failing to tidy up is no reason to say otherwise.
      await deleteReplaced().catch(() => undefined);
    },
  };
}
