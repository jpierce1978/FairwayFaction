import { useMemo } from 'react';
import { buildHomeViewModel, type HomeViewModel } from '@/domains/rounds/home';
import { createMockHomeData } from '@/dev/mockData';
import { describeFaction } from '@/domains/factions/roster';
import { useFactions } from './useFactions';
import { useRecentRounds } from './useRecentRounds';
import { useRoundsInProgress } from './useRoundsInProgress';

/**
 * The active and recent rounds and the groups are real, from local SQLite. Everything else is
 * still development mock data; the screen consumes only the HomeViewModel, so swapping in
 * more repositories changes this hook, not the UI.
 */
export function useHomeData(options: { withActiveRound?: boolean } = {}): {
  viewModel: HomeViewModel;
} {
  const { withActiveRound = false } = options;
  const { rounds, currentHole } = useRoundsInProgress();
  const recentRounds = useRecentRounds();
  const { factions } = useFactions();
  const newest = rounds[0];
  const viewModel = useMemo(() => {
    const data = {
      ...createMockHomeData(new Date(), withActiveRound),
      recentRounds,
      factions: factions.map((details) => ({
        id: details.faction.id,
        name: details.faction.name,
        subtitle: describeFaction(details),
      })),
    };
    if (newest && !withActiveRound) {
      data.activeRound = {
        roundId: newest.id,
        factionName: newest.factionName,
        courseName: newest.courseName,
        currentHole,
      };
    }
    return buildHomeViewModel(data);
  }, [currentHole, factions, newest, recentRounds, withActiveRound]);
  return { viewModel };
}
