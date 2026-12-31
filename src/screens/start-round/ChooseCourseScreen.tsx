import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Screen, SelectRow, Text, TextField } from '@/components/ui';
import { COURSE_CATALOG, describeSource, type CatalogCourse } from '@/domains/courses/catalog';
import {
  describeCourse,
  quickRoundName,
  totalPar,
  validateNewCourse,
} from '@/domains/courses/setup';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { StartRoundGate } from './StartRoundGate';

export function ChooseCourseScreen() {
  return <StartRoundGate>{(state) => <ChooseCourse state={state} />}</StartRoundGate>;
}

function ChooseCourse({ state }: { state: StartRoundReady }) {
  const router = useRouter();
  const { courses, setup, change } = state;
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const readyMade = COURSE_CATALOG.filter(
    (entry) =>
      !courses.some(
        ({ course }) =>
          course.numberOfHoles === entry.pars.length &&
          course.name.trim().toLowerCase() === entry.name.toLowerCase(),
      ),
  );
  const pickReadyMade = async ({ name, pars }: CatalogCourse) => {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      await state.addCourse({ name, pars, numberOfHoles: pars.length === 9 ? 9 : 18 });
      router.dismissTo('/start-round');
    } catch {
      setFailed(true);
      busy.current = false;
    }
  };
  return (
    <Screen topInset={false}>
      <QuickRound state={state} />
      {courses.length > 0 ? (
        <View className="gap-2" accessibilityRole="radiogroup">
          <Text variant="label" tone="muted" accessibilityRole="header">
            YOUR COURSES
          </Text>
          {courses.map((details) => (
            <SelectRow
              key={details.course.id}
              choose="one"
              title={details.course.name}
              detail={describeCourse(details)}
              selected={details.course.id === setup.course?.course.id}
              onPress={() => {
                change((s) => ({ ...s, course: details }));
                router.back();
              }}
            />
          ))}
        </View>
      ) : null}
      {readyMade.length > 0 ? (
        <View className="gap-2" accessibilityRole="radiogroup">
          <Text variant="label" tone="muted" accessibilityRole="header">
            READY-MADE COURSES
          </Text>
          {readyMade.map((entry) => (
            <SelectRow
              key={entry.key}
              choose="one"
              title={entry.name}
              detail={`${entry.pars.length} holes • Par ${totalPar(entry.pars)}. ${describeSource(entry.key)}`}
              selected={false}
              onPress={() => void pickReadyMade(entry)}
            />
          ))}
          {failed ? (
            <Text tone="danger" accessibilityRole="alert">
              {"That course wasn't saved. Please try again."}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Button
        label="Add a Course"
        accessibilityHint="Enter every par from the scorecard"
        variant="secondary"
        onPress={() => router.push('/start-round/new-course')}
      />
    </Screen>
  );
}

/** Starts scoring without a scorecard. Every hole is a par 4 until it is changed while playing. */
function QuickRound({ state }: { state: StartRoundReady }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const choose = async (numberOfHoles: 9 | 18) => {
    if (busy.current) return;
    const input = {
      name: name.trim() || quickRoundName(new Date()),
      numberOfHoles,
      pars: Array<number>(numberOfHoles).fill(4),
    };
    const validation = validateNewCourse(input);
    if (!validation.valid) {
      setError(validation.issues[0]?.message ?? null);
      return;
    }
    busy.current = true;
    try {
      await state.addCourse(input);
      router.dismissTo('/start-round');
    } catch {
      setError("That wasn't saved. Please try again.");
      busy.current = false;
    }
  };

  return (
    <Card className="gap-3">
      <Text variant="heading" accessibilityRole="header">
        Quick Round
      </Text>
      <TextField
        label="Course name (optional)"
        value={name}
        onChangeText={(text) => {
          setName(text);
          setError(null);
        }}
        error={error}
        autoCapitalize="words"
      />
      <View className="flex-row gap-2">
        {([18, 9] as const).map((count) => (
          <Button
            key={count}
            className="flex-1"
            label={`${count} holes`}
            accessibilityLabel={`Quick Round, ${count} holes`}
            onPress={() => void choose(count)}
          />
        ))}
      </View>
      <Text tone="muted">
        Every hole starts as a par 4. Tap the hole number while scoring to change its par.
      </Text>
    </Card>
  );
}
