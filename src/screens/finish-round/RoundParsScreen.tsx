import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, EmptyState, Screen, Text, TextField } from '@/components/ui';
import { parOf } from '@/domains/courses/setup';
import type { LoadedRound } from '@/hooks/useRound';
import {
  InvalidCourseError,
  ParsLockedError,
} from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import { ParsForm } from '@/screens/start-round/ParsForm';
import { asId } from '@/types/ids';
import { RoundGate } from './RoundGate';

/** Fills in the pars, and the name, that a Quick Round started without. */
export function RoundParsScreen() {
  const params = useLocalSearchParams<{ roundId: string }>();
  const roundId = asId<'RoundId'>(params.roundId);
  return (
    <RoundGate key={roundId} roundId={roundId}>
      {(round) => <RoundPars round={round} />}
    </RoundGate>
  );
}

function RoundPars({ round }: { round: LoadedRound }) {
  const router = useRouter();
  const { courses } = useServices();
  const { session } = useAuth();
  const { course, holes } = round.context;
  const [pars, setPars] = useState(() => holes.map(parOf));
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const goBack = () =>
    router.canGoBack() ? router.back() : router.replace(`/round/${round.context.round.id}/score`);

  if (!round.canFinish || !session) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title="You can't change these pars."
          message="Only the organizer of a real round can."
          actionLabel="Go Back"
          onAction={goBack}
        />
      </Screen>
    );
  }
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await courses.change(course.id, { pars, name, changedBy: session.user.id });
      goBack();
    } catch (e) {
      setError(
        e instanceof ParsLockedError
          ? "A finished round used one of these pars, so it can't change. Go back and open this again."
          : e instanceof InvalidCourseError
            ? e.message
            : "The pars weren't saved. What you entered is still here. Please try again.",
      );
      setBusy(false);
    }
  };
  return (
    <Screen topInset={false}>
      <Text variant="heading" accessibilityRole="header">
        {course.name}
      </Text>
      {course.isQuick ? (
        <TextField
          label="Course name (optional)"
          value={name}
          onChangeText={setName}
          placeholder="Name it to use it again"
          autoCapitalize="words"
        />
      ) : null}
      <ParsForm
        pars={pars}
        locked={holes.map((hole) => round.parsLocked && !hole.parIsGuess)}
        onChange={setPars}
      />
      {error ? (
        <Text tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Button label="Save Pars" loading={busy} onPress={() => void save()} />
    </Screen>
  );
}
