import { useMemo } from 'react';
import { buildHomeViewModel, type HomeViewModel } from '@/domains/rounds/home';
import { createMockHomeData } from '@/dev/mockData';
import { useRoundsInProgress } from './useRoundsInProgress';

/**
 * The active round is real, from local SQLite. Everything else is still development mock data
 * until groups and history exist; the screen consumes only the HomeViewModel, so swapping in
 * more repositories changes this hook, not the UI.
 */
export function useHomeData(options: { withActiveRound?: boolean } = {}): {
  viewModel: HomeViewModel;
} {
  const { withActiveRound = false } = options;
  const { rounds, currentHole } = useRoundsInProgress();
  const newest = rounds[0];
  const viewModel = useMemo(() => {
    const data = createMockHomeData(new Date(), withActiveRound);
    if (newest && !withActiveRound) {
      data.activeRound = {
        roundId: newest.id,
        factionName: null,
        courseName: newest.courseName,
        currentHole,
      };
    }
    return buildHomeViewModel(data);
  }, [currentHole, newest, withActiveRound]);
  return { viewModel };
}
