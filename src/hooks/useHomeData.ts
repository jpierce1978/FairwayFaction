import { useMemo } from 'react';
import { buildHomeViewModel, type HomeViewModel } from '@/domains/rounds/home';
import { useAuth } from '@/providers/AuthProvider';
import { describeFaction } from '@/domains/factions/roster';
import { useFactions } from './useFactions';
import { useRecentRounds } from './useRecentRounds';
import { useRoundsInProgress } from './useRoundsInProgress';

/**
 * The golfer, rounds and groups are real. Nothing can be scheduled yet, so there is no next round.
 */
export function useHomeData(): { viewModel: HomeViewModel } {
  const { profile } = useAuth();
  const { rounds, currentHole } = useRoundsInProgress();
  const recentRounds = useRecentRounds();
  const { factions } = useFactions();
  const displayName = profile?.displayName ?? 'Golfer';
  const newest = rounds[0];
  const viewModel = useMemo(
    () =>
      buildHomeViewModel({
        currentUser: { displayName },
        activeRound: newest
          ? {
              roundId: newest.id,
              factionName: newest.factionName,
              courseName: newest.courseName,
              currentHole,
            }
          : null,
        nextRound: null,
        factions: factions.map((details) => ({
          id: details.faction.id,
          name: details.faction.name,
          subtitle: describeFaction(details),
        })),
        recentRounds,
        lastUpdated: new Date().toISOString(),
      }),
    [currentHole, displayName, factions, newest, recentRounds],
  );
  return { viewModel };
}
