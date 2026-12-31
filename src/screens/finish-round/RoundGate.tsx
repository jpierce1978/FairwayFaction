import type { ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { useRound, type LoadedRound } from '@/hooks/useRound';
import type { RoundId } from '@/types/ids';

/** Loading, missing and failed states shared by Round Check and Results. */
export function RoundGate({
  roundId,
  children,
}: {
  roundId: RoundId;
  children: (round: LoadedRound, reload: () => void) => ReactNode;
}) {
  const router = useRouter();
  const state = useRound(roundId);
  switch (state.status) {
    case 'loading':
      return (
        <Screen scroll={false} topInset={false}>
          <LoadingState label="Opening the round…" />
        </Screen>
      );
    case 'error':
      return (
        <Screen topInset={false}>
          <ErrorState
            title="Couldn't open this round"
            message="Its scores are safe on this phone. Please try again."
            onRetry={state.reload}
          />
        </Screen>
      );
    case 'notFound':
      return (
        <Screen topInset={false}>
          <EmptyState
            title="This round isn't on this phone."
            message="Go back Home and open the round from there."
            actionLabel="Go Home"
            onAction={() => router.dismissTo('/')}
          />
        </Screen>
      );
    case 'ready':
      return children(state.round, state.reload);
  }
}
