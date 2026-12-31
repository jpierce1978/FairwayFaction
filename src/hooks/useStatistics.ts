import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { StatRound } from '@/domains/statistics/types';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import type { UserId } from '@/types/ids';

type Loaded =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; rounds: StatRound[]; userId: UserId };
export type StatisticsState = Loaded & { reload(): void };

/** Finished rounds on this phone, read again whenever the screen is shown, so a corrected round counts. */
export function useStatistics(): StatisticsState {
  const { statistics } = useServices();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });

  const reload = useCallback(() => {
    if (!userId) return;
    let active = true;
    void statistics.loadRounds(userId).then(
      (rounds) => {
        if (active) setLoaded({ status: 'ready', rounds, userId });
      },
      () => {
        if (active) setLoaded({ status: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [statistics, userId]);

  useFocusEffect(reload);
  return { ...loaded, reload };
}
