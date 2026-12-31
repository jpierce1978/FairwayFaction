import { useMemo } from 'react';
import { buildHomeViewModel, type HomeViewModel } from '@/domains/rounds/home';
import { MOCK_GROUPS } from '@/dev/mockData';
import { useAuth } from '@/providers/AuthProvider';
import { useRecentRounds } from './useRecentRounds';
import { useRoundsInProgress } from './useRoundsInProgress';

/**
 * The golfer, active round and recent rounds are real. Nothing can be scheduled yet, so there is
 * no next round. Groups are still made up, in development builds only; saved groups replace them here, not in the screen.
 */
export function useHomeData(): { viewModel: HomeViewModel } {
  const { profile } = useAuth();
  const { rounds, currentHole } = useRoundsInProgress();
  const recentRounds = useRecentRounds();
  const displayName = profile?.displayName ?? 'Golfer';
  const newest = rounds[0];
  const viewModel = useMemo(
    () =>
      buildHomeViewModel({
        currentUser: { displayName },
        activeRound: newest
          ? {
              roundId: newest.id,
              factionName: null,
              courseName: newest.courseName,
              currentHole,
            }
          : null,
        nextRound: null,
        factions: __DEV__ ? MOCK_GROUPS : [],
        recentRounds,
        lastUpdated: new Date().toISOString(),
      }),
    [currentHole, displayName, newest, recentRounds],
  );
  return { viewModel };
}
