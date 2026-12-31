import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { isPracticeRound } from '@/dev/practiceRound';
import type { GameInstance } from '@/domains/games/types';
import { canFinishRound } from '@/domains/rounds/finish';
import type { RoundContext } from '@/games/core/types';
import {
  loadFactionRole,
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { loadParsLocked } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import type { RoundId } from '@/types/ids';

export interface LoadedRound {
  context: RoundContext;
  instances: GameInstance[];
  /** Development practice rounds never sync, so they are never finished either. */
  isPractice: boolean;
  canFinish: boolean;
  /** A finished round used this course's pars. Unset ones can still be filled in. */
  parsLocked: boolean;
}

export type RoundState =
  | { status: 'loading' | 'notFound' | 'error'; reload(): void }
  | { status: 'ready'; round: LoadedRound; reload(): void };

/** One round from this phone, read again whenever the screen is shown. */
export function useRound(roundId: RoundId): RoundState {
  const { db } = useServices();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [status, setStatus] = useState<'loading' | 'notFound' | 'error'>('loading');
  const [round, setRound] = useState<LoadedRound | null>(null);

  const reload = useCallback(() => {
    if (!userId) return;
    let active = true;
    void (async () => {
      try {
        const context = await loadRoundContext(db, roundId);
        const instances = await loadGameInstances(db, roundId);
        const parsLocked = context !== null && (await loadParsLocked(db, context.course.id));
        const role = await loadFactionRole(db, context?.round.factionId ?? null, userId);
        if (!active) return;
        const isPractice = isPracticeRound(roundId);
        setStatus('notFound');
        setRound(
          context && {
            context,
            instances,
            isPractice,
            parsLocked,
            canFinish: !isPractice && canFinishRound(context.round, userId, role),
          },
        );
      } catch {
        if (!active) return;
        setRound(null);
        setStatus('error');
      }
    })();
    return () => {
      active = false;
    };
  }, [db, roundId, userId]);

  useFocusEffect(reload);
  return round ? { status: 'ready', round, reload } : { status, reload };
}
