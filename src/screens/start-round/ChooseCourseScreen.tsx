import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Screen, SelectRow, Text, TextField } from '@/components/ui';
import { describeSource } from '@/domains/courses/catalog';
import {
  describeCourse,
  sameCourseName,
  totalPar,
  validateCourseName,
  type SavedCourse,
} from '@/domains/courses/setup';
import { useThemeColors } from '@/hooks/useThemeColors';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { StartRoundGate } from './StartRoundGate';

/** Until something is typed, only the likeliest courses are listed, so Quick Round stays in view. */
const SHOWN = 4;

export function ChooseCourseScreen() {
  return <StartRoundGate>{(state) => <ChooseCourse state={state} />}</StartRoundGate>;
}

/** Search, favorites and recent courses, or a Quick Round at wherever this is. */
function ChooseCourse({ state }: { state: StartRoundReady }) {
  const router = useRouter();
  const { setup, change } = state;
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const name = typed.trim();
  const { saved, readyMade } = state.findCourses(typed);
  const shown = name ? saved : saved.slice(0, SHOWN);
  const alreadyHere = [...saved.map((c) => c.course), ...readyMade].some((c) =>
    sameCourseName(c.name, name),
  );

  const quickRound = (numberOfHoles: 9 | 18) => {
    const valid = name ? validateCourseName(name) : null;
    if (valid && !valid.valid) return setError(valid.issues[0]?.message ?? null);
    state.quickRound(numberOfHoles, name);
    router.dismissTo('/start-round');
  };
  const favorite = (course: SavedCourse) =>
    state
      .setFavorite(course, !course.isFavorite)
      .catch(() => setError("That favorite wasn't saved. Please try again."));

  return (
    <Screen topInset={false}>
      <TextField
        label="Course name"
        value={typed}
        onChangeText={(text) => {
          setTyped(text);
          setError(null);
        }}
        error={error}
        placeholder="Search or type a name"
        autoCapitalize="words"
        autoCorrect={false}
      />
      {shown.length + readyMade.length > 0 ? (
        <View className="gap-2" accessibilityRole="radiogroup">
          {shown.map((details) => (
            <View key={details.course.id} className="flex-row gap-2">
              <View className="flex-1">
                <SelectRow
                  choose="one"
                  title={details.course.name}
                  detail={describeCourse(details)}
                  selected={details.course.id === setup.course?.course.id}
                  onPress={() => {
                    const { course, holes } = details;
                    change((s) => ({ ...s, course: { course, holes } }));
                    router.dismissTo('/start-round');
                  }}
                />
              </View>
              <FavoriteButton course={details} onPress={() => void favorite(details)} />
            </View>
          ))}
          {readyMade.map((entry) => (
            <SelectRow
              key={entry.key}
              choose="one"
              title={entry.name}
              detail={`${entry.pars.length} holes • Par ${totalPar(entry.pars)}. ${describeSource(entry.key)}`}
              selected={entry.key === setup.course?.course.catalogKey}
              onPress={() => {
                state.pickReadyMade(entry);
                router.dismissTo('/start-round');
              }}
            />
          ))}
          {shown.length < saved.length ? (
            <Text variant="caption" tone="muted">
              {`${saved.length - shown.length} more. Type a name to find them.`}
            </Text>
          ) : null}
        </View>
      ) : null}
      {name && alreadyHere ? null : (
        <Card className="gap-3">
          <Text variant="heading" accessibilityRole="header">
            {name ? `Quick Round at ${name}` : 'Quick Round'}
          </Text>
          <View className="flex-row gap-2">
            {([18, 9] as const).map((count) => (
              <Button
                key={count}
                className="flex-1"
                label={`${count} holes`}
                accessibilityLabel={`Quick Round, ${count} holes`}
                onPress={() => quickRound(count)}
              />
            ))}
          </View>
          <Text tone="muted">
            Start scoring right away. Pars can be added while you play, or later.
          </Text>
        </Card>
      )}
      <Button
        label="Add a Course"
        accessibilityHint="Enter the pars from the scorecard"
        variant="ghost"
        onPress={() => router.push('/start-round/new-course')}
      />
    </Screen>
  );
}

function FavoriteButton({ course, onPress }: { course: SavedCourse; onPress: () => void }) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Favorite ${course.course.name}`}
      accessibilityState={{ selected: course.isFavorite }}
      onPress={onPress}
      className="min-h-touch min-w-touch items-center justify-center active:opacity-80"
    >
      <Ionicons
        name={course.isFavorite ? 'star' : 'star-outline'}
        size={26}
        color={colors.primary}
      />
    </Pressable>
  );
}
