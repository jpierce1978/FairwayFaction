import { useMemo } from 'react';
import { buildHomeViewModel, type HomeData, type HomeViewModel } from '@/domains/rounds/home';
import { createMockHomeData } from '@/dev/mockData';
import { useAuth } from '@/providers/AuthProvider';
import { useRecentRounds } from './useRecentRounds';
import { useRoundsInProgress } from './useRoundsInProgress';

/** Anyone testing a real build must never see made-up groups or tee times. */
const emptyHomeData = (now: Date, displayName: string): HomeData => ({
  currentUser: { displayName },
  activeRound: null,
  nextRound: null,
  factions: [],
  recentRounds: [],
  lastUpdated: now.toISOString(),
});

/**
 * The active and recent rounds are real, from local SQLite. Everything else is still development
 * mock data, in development builds only, until groups exist; the screen consumes only the HomeViewModel, so swapping in
 * more repositories changes this hook, not the UI.
 */
export function useHomeData(options: { withActiveRound?: boolean } = {}): {
  viewModel: HomeViewModel;
} {
  const { withActiveRound = false } = options;
  const { rounds, currentHole } = useRoundsInProgress();
  const recentRounds = useRecentRounds();
  const { profile } = useAuth();
  const displayName = profile?.displayName ?? 'Golfer';
  const newest = rounds[0];
  const viewModel = useMemo(() => {
    const now = new Date();
    const base = __DEV__
      ? createMockHomeData(now, withActiveRound)
      : emptyHomeData(now, displayName);
    const data = { ...base, recentRounds };
    if (newest && !withActiveRound) {
      data.activeRound = {
        roundId: newest.id,
        factionName: null,
        courseName: newest.courseName,
        currentHole,
      };
    }
    return buildHomeViewModel(data);
  }, [currentHole, displayName, newest, recentRounds, withActiveRound]);
  return { viewModel };
}
