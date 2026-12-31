import { useRef, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, ErrorState, LoadingState, Screen, Text } from '@/components/ui';
import { startableFactions } from '@/domains/factions/roster';
import { useFactions } from '@/hooks/useFactions';
import type { LoadedRound } from '@/hooks/useRound';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import { RoundGate } from '@/screens/finish-round/RoundGate';
import { asId, type FactionId } from '@/types/ids';
import { FactionChoices } from './FactionChoices';

/** Counts a round already played toward a group, or saves its golfers as a new one. */
export function RoundFactionScreen() {
  const { roundId } = useLocalSearchParams<{ roundId: string }>();
  return (
    <RoundGate roundId={asId<'RoundId'>(roundId)}>
      {(round) => <ChooseFaction round={round} />}
    </RoundGate>
  );
}

function ChooseFaction({ round: { context, canFinish } }: { round: LoadedRound }) {
  const router = useRouter();
  const { rounds } = useServices();
  const { session } = useAuth();
  const { status, factions, reload } = useFactions();
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const { id: roundId, factionId } = context.round;

  const choose = async (next: FactionId | null) => {
    if (busy.current || !session) return;
    busy.current = true;
    setFailed(false);
    try {
      await rounds.setFaction(roundId, session.user.id, next);
      router.back();
    } catch {
      setFailed(true);
    }
    busy.current = false;
  };

  if (status === 'loading') {
    return (
      <Screen scroll={false} topInset={false}>
        <LoadingState label="Getting your groups…" />
      </Screen>
    );
  }
  if (status === 'error') {
    return (
      <Screen topInset={false}>
        <ErrorState
          title="Couldn't load your groups"
          message="Your groups and rounds are safe on this phone. Please try again."
          onRetry={reload}
        />
      </Screen>
    );
  }
  if (!canFinish) {
    return (
      <Screen topInset={false}>
        <Text>Only the organizer can change which group this round counts for.</Text>
      </Screen>
    );
  }
  return (
    <Screen topInset={false}>
      <Text variant="heading" accessibilityRole="header">
        Which group does this round count for?
      </Text>
      <FactionChoices
        factions={startableFactions(factions)}
        selected={factionId}
        onSelect={(next) => void choose(next)}
      />
      {failed ? (
        <Text tone="danger" accessibilityRole="alert">
          Nothing was changed. Please try again.
        </Text>
      ) : null}
      <Button
        label="New Group from These Golfers"
        variant="secondary"
        onPress={() => router.push(`/faction/new?round=${roundId}`)}
      />
    </Screen>
  );
}
