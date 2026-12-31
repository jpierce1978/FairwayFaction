import type { BackupState } from './backedUpStore';

/** Null while there is no backup to talk about, as in the installed app. */
let current: BackupState | null = null;
const listeners = new Set<() => void>();

export const backupStatus = {
  get: () => current,
  set(next: BackupState) {
    if (next === current) return;
    current = next;
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
