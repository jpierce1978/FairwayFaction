import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { isPracticeData } from '@/dev/practiceRound';
import { defaultGroup, resumeHole, scoringGroups, sortedHoles } from '@/domains/scoring/entry';
import type { RoundInProgress } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { loadRoundContext } from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';

export interface RoundsInProgress {
  /** Newest first. */
  rounds: RoundInProgress[];
  /** The sample round from an early test build, if this phone has it. */
  practice: RoundInProgress | null;
  /** The hole the newest round picks up at. */
  currentHole: number;
  failed: boolean;
  reload(): void;
}

/** Unfinished rounds on this phone, refreshed whenever the screen is shown. */
export function useRoundsInProgress(): RoundsInProgress {
  const { db, rounds: repository } = useServices();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<Omit<RoundsInProgress, 'reload'>>({
    rounds: [],
    practice: null,
    currentHole: 1,
    failed: false,
  });

  const load = useCallback(() => {
    if (!userId) return;
    let active = true;
    void (async () => {
      try {
        const all = await repository.listInProgress(userId);
        const rounds = all.filter((r) => !isPracticeData(r.id));
        const practice = all.find((r) => isPracticeData(r.id)) ?? null;
        const context = rounds[0] ? await loadRoundContext(db, rounds[0].id) : null;
        let currentHole = 1;
        if (context) {
          const group = defaultGroup(scoringGroups(context, { userId, factionRole: null }));
          const holeId = resumeHole(context, group?.players ?? []);
          currentHole = sortedHoles(context).find((h) => h.id === holeId)?.holeNumber ?? 1;
        }
        if (active) setState({ rounds, practice, currentHole, failed: false });
      } catch {
        if (active) setState((previous) => ({ ...previous, failed: true }));
      }
    })();
    return () => {
      active = false;
    };
  }, [db, repository, userId]);

  useFocusEffect(load);
  return { ...state, reload: load };
}
