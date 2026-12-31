import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { describeRecentRound, type HomeData } from '@/domains/rounds/home';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';

const SHOWN_ON_HOME = 5;

/** The latest finished rounds on this phone, refreshed whenever the screen is shown. */
export function useRecentRounds(): HomeData['recentRounds'] {
  const { rounds: repository } = useServices();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [recent, setRecent] = useState<HomeData['recentRounds']>([]);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let active = true;
      void repository.listFinished(userId, SHOWN_ON_HOME).then(
        (rounds) => {
          if (active) setRecent(rounds.map(describeRecentRound));
        },
        // Home still works without its history; whatever was showing stays.
        () => undefined,
      );
      return () => {
        active = false;
      };
    }, [repository, userId]),
  );
  return recent;
}
