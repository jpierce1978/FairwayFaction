import { useMemo } from 'react';
import { buildHomeViewModel, type HomeViewModel } from '@/domains/rounds/home';
import { createMockHomeData } from '@/dev/mockData';
import { useRecentRounds } from './useRecentRounds';
import { useRoundsInProgress } from './useRoundsInProgress';

/**
 * The active and recent rounds are real, from local SQLite. Everything else is still development
 * mock data until groups exist; the screen consumes only the HomeViewModel, so swapping in
 * more repositories changes this hook, not the UI.
 */
export function useHomeData(options: { withActiveRound?: boolean } = {}): {
  viewModel: HomeViewModel;
} {
  const { withActiveRound = false } = options;
  const { rounds, currentHole } = useRoundsInProgress();
  const recentRounds = useRecentRounds();
  const newest = rounds[0];
  const viewModel = useMemo(() => {
    const data = { ...createMockHomeData(new Date(), withActiveRound), recentRounds };
    if (newest && !withActiveRound) {
      data.activeRound = {
        roundId: newest.id,
        factionName: null,
        courseName: newest.courseName,
        currentHole,
      };
    }
    return buildHomeViewModel(data);
  }, [currentHole, newest, recentRounds, withActiveRound]);
  return { viewModel };
}
