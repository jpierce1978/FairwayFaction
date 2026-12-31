import type { ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import type { StatRound } from '@/domains/statistics/types';
import { useStatistics } from '@/hooks/useStatistics';
import type { UserId } from '@/types/ids';

/** Loading, empty and failed states shared by the statistics screens. */
export function StatisticsGate({
  children,
}: {
  children: (rounds: StatRound[], userId: UserId) => ReactNode;
}) {
  const router = useRouter();
  const state = useStatistics();
  if (state.status === 'loading') {
    return (
      <Screen scroll={false} topInset={false}>
        <LoadingState label="Adding up your rounds…" />
      </Screen>
    );
  }
  if (state.status === 'error') {
    return (
      <Screen topInset={false}>
        <ErrorState
          title="Couldn't load statistics"
          message="Your rounds and scores are safe on this phone. Please try again."
          onRetry={state.reload}
        />
      </Screen>
    );
  }
  if (state.rounds.length === 0) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title="No finished rounds yet."
          message="Statistics start with the first round you finish."
          actionLabel="Start Round"
          onAction={() => router.push('/start-round')}
        />
      </Screen>
    );
  }
  return children(state.rounds, state.userId);
}
