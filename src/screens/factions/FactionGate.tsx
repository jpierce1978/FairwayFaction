import type { ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import type { FactionDetails } from '@/domains/factions/roster';
import { useFactions } from '@/hooks/useFactions';

/** Loading, missing and failed states shared by the screens about one group. */
export function FactionGate({
  factionId,
  children,
}: {
  factionId: string;
  children: (details: FactionDetails, all: FactionDetails[]) => ReactNode;
}) {
  const router = useRouter();
  const { status, factions, reload } = useFactions();
  const details = factions.find((f) => f.faction.id === factionId);
  if (details) return children(details, factions);
  if (status === 'loading') {
    return (
      <Screen scroll={false} topInset={false}>
        <LoadingState label="Opening the group…" />
      </Screen>
    );
  }
  return (
    <Screen topInset={false}>
      {status === 'error' ? (
        <ErrorState
          title="Couldn't open this group"
          message="Your groups and rounds are safe on this phone. Please try again."
          onRetry={reload}
        />
      ) : (
        <EmptyState
          title="This group isn't on this phone."
          message="Go to Groups to see the ones you have."
          actionLabel="Go to Groups"
          onAction={() => router.dismissTo('/groups')}
        />
      )}
    </Screen>
  );
}
