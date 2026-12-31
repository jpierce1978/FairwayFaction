import { useCallback, useRef, useState } from 'react';
import { confirmHaptic } from '@/utils/haptics';

export interface Saved {
  /** What the golfer is told, e.g. "Bunker marked on hole 4". */
  text: string;
  undo: () => Promise<void>;
}

/**
 * Changes on one screen, whatever they are about: saved before they show, one at a time, with
 * one Undo for the latest. A tap while another change is being saved does nothing, so a double
 * tap never saves twice.
 */
export function useSaves() {
  const [last, setLast] = useState<{ saved: Saved; reload: () => Promise<void> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const run = useCallback((work: () => Promise<Saved | null>, reload: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      try {
        const saved = await work();
        setLast(saved && { saved, reload });
        setError(null);
        confirmHaptic();
        await reload();
      } catch {
        setError("Couldn't save that. Please try again.");
      } finally {
        busy.current = false;
      }
    })();
  }, []);

  const undo = useCallback(() => {
    if (!last) return;
    run(async () => {
      await last.saved.undo();
      return null;
    }, last.reload);
  }, [last, run]);

  return { run, undo, error, lastSaved: last?.saved.text ?? null };
}

export type Saves = ReturnType<typeof useSaves>;
