import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Button, EmptyState, Screen, Text } from '@/components/ui';
import { describeSource } from '@/domains/courses/catalog';
import { parOf, type CourseDetails } from '@/domains/courses/setup';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { ParsForm } from './ParsForm';
import { StartRoundGate } from './StartRoundGate';

/** The pars of the course picked for this round, before it starts. */
export function PickedCourseParsScreen() {
  const router = useRouter();
  return (
    <StartRoundGate>
      {(state) =>
        state.setup.course ? (
          <Pars state={state} picked={state.setup.course} />
        ) : (
          <Screen topInset={false}>
            <EmptyState
              title="No course yet."
              message="Choose a course first."
              actionLabel="Choose a Course"
              onAction={() => router.replace('/start-round/course')}
            />
          </Screen>
        )
      }
    </StartRoundGate>
  );
}

function Pars({ state, picked }: { state: StartRoundReady; picked: CourseDetails }) {
  const router = useRouter();
  const [pars, setPars] = useState(() => picked.holes.map(parOf));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { course, holes } = picked;
  const saved = state.findCourses('').saved.find((c) => c.course.id === course.id);
  const source = describeSource(course.catalogKey);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await state.setPars(pars);
      router.dismissTo('/start-round');
    } catch {
      setError("The pars weren't saved. What you entered is still here. Please try again.");
      setBusy(false);
    }
  };
  return (
    <Screen topInset={false}>
      <Text variant="heading" accessibilityRole="header">
        {course.name}
      </Text>
      {source ? <Text tone="muted">{source}</Text> : null}
      <ParsForm
        pars={pars}
        locked={holes.map((hole) => saved?.parsLocked === true && !hole.parIsGuess)}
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
