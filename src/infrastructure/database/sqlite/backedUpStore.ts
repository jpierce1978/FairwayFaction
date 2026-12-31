import type { FileStore } from './browserAdapter';

/** One saved copy of the whole database. The higher `rev` is the newer one. */
export interface SavedFile {
  rev: number;
  file: Uint8Array;
  /** The open page that made this copy. */
  by?: string;
}

/** A place that keeps one SavedFile. `read` returns null only when it is sure nothing is stored. */
export interface CopyStore {
  read(): Promise<SavedFile | null>;
  write(copy: SavedFile): Promise<void>;
}

export interface BackupStore extends CopyStore {
  /** Which copy is stored, without fetching the file itself. */
  peek(): Promise<Pick<SavedFile, 'rev' | 'by'> | null>;
}

/** `elsewhere`: a newer copy was backed up from another window or phone, so this one stopped. */
export type BackupState = 'saved' | 'waiting' | 'elsewhere';

interface Options {
  /** How long to wait for the backup when this browser already has the rounds. */
  patienceMs?: number;
  retryMs?: number;
  onState?: (state: BackupState) => void;
}

const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Safari deletes what an embedded page stored once the browser quits, so the browser copy alone
 * would lose a round. Every change is stored in the browser first, which needs no signal, and then
 * copied to the backup as soon as there is one. Opening takes whichever copy is newer.
 */
export function backedUpStore(
  local: CopyStore,
  backup: BackupStore,
  { patienceMs = 4000, retryMs = 5000, onState = () => undefined }: Options = {},
): FileStore & { retryNow(): void } {
  /** Tells this page's own copies from another window's. New every time the app is opened. */
  const me = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let rev = 0;
  /** The newest backup this copy is known to include. */
  let base = 0;
  let newest: SavedFile | null = null;
  let copying = false;
  let stopped = false;
  let wake: () => void = () => undefined;

  const copyUp = async () => {
    if (copying || stopped) return;
    copying = true;
    while (newest && !stopped) {
      const copy = newest;
      try {
        const there = await backup.peek();
        // With weak signal our own copy can arrive while its answer is lost, or land late.
        if (there && there.rev > base && there.by !== me) {
          stopped = true;
          onState('elsewhere');
          break;
        }
        await backup.write(copy);
        base = copy.rev;
        if (newest === copy) {
          newest = null;
          onState('saved');
        }
      } catch {
        onState('waiting');
        await Promise.race([after(retryMs), new Promise<void>((resolve) => (wake = resolve))]);
      }
    }
    copying = false;
  };

  return {
    async load() {
      const mine = await local.read();
      const asked = backup.read();
      let theirs: SavedFile | null = null;
      if (mine) {
        theirs = await Promise.race([asked.catch(() => null), after(patienceMs).then(() => null)]);
      } else {
        // Starting empty here could hide saved rounds, so not knowing is an error, not "none".
        theirs = await asked;
      }
      const found = theirs && theirs.rev > (mine?.rev ?? 0) ? theirs : mine;
      if (!found) return null;
      rev = base = found.rev;
      if (found === theirs) await local.write(found);
      else {
        newest = found;
        void copyUp();
      }
      return found.file;
    },
    async save(file) {
      const copy = { rev: rev + 1, file, by: me };
      await local.write(copy);
      rev = copy.rev;
      newest = copy;
      void copyUp();
    },
    retryNow: () => wake(),
  };
}
