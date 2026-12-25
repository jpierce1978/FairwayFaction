import type { ReactNode } from 'react';
import { ErrorState, LoadingState, Screen } from '@/components/ui';
import { useStartRound, type StartRoundReady } from '@/providers/StartRoundProvider';

/** Loading and error states shared by every Start Round screen. */
export function StartRoundGate({ children }: { children: (state: StartRoundReady) => ReactNode }) {
  const state = useStartRound();
  if (state.status === 'loading') {
    return (
      <Screen scroll={false}>
        <LoadingState label="Getting your last round…" />
      </Screen>
    );
  }
  if (state.status === 'error') {
    return (
      <Screen>
        <ErrorState
          title="Couldn't set up a round"
          message="Your saved courses, rounds and scores have not been changed. Please try again."
          onRetry={state.retry}
        />
      </Screen>
    );
  }
  return children(state);
}
