import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Screen, Text, TextField } from '@/components/ui';
import { noPars, validateNewCourse, type Par } from '@/domains/courses/setup';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { ParsForm } from './ParsForm';
import { StartRoundGate } from './StartRoundGate';

export function AddCourseScreen() {
  return <StartRoundGate>{(state) => <CourseForm state={state} />}</StartRoundGate>;
}

/** A name and, from the scorecard, each hole's par. Pars can be left for later. */
function CourseForm({ state }: { state: StartRoundReady }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [numberOfHoles, setNumberOfHoles] = useState<9 | 18>(18);
  const [allPars, setAllPars] = useState<Par[]>(() => noPars(18));
  const [nameError, setNameError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pars = allPars.slice(0, numberOfHoles);

  const save = async () => {
    const input = { name, numberOfHoles, pars };
    const validation = validateNewCourse(input);
    setNameError(validation.valid ? null : (validation.issues[0]?.message ?? null));
    if (!validation.valid) return;
    setSaveError(null);
    setBusy(true);
    try {
      await state.addCourse(input);
      router.dismissTo('/start-round');
    } catch {
      setSaveError("The course wasn't saved. What you entered is still here. Please try again.");
      setBusy(false);
    }
  };

  return (
    <Screen topInset={false}>
      <TextField
        label="Course name"
        value={name}
        onChangeText={setName}
        error={nameError}
        autoCapitalize="words"
      />
      <View className="flex-row gap-2">
        {([18, 9] as const).map((count) => (
          <Button
            key={count}
            className="flex-1 border-2 border-primary"
            label={`${count} holes`}
            variant={count === numberOfHoles ? 'primary' : 'secondary'}
            accessibilityState={{ selected: count === numberOfHoles }}
            onPress={() => setNumberOfHoles(count)}
          />
        ))}
      </View>
      <ParsForm
        pars={pars}
        onChange={(next) => setAllPars((all) => [...next, ...all.slice(next.length)])}
      />
      {nameError ? (
        <Text tone="danger" accessibilityRole="alert">
          {nameError}
        </Text>
      ) : null}
      {saveError ? (
        <Text tone="danger" accessibilityRole="alert">
          {saveError}
        </Text>
      ) : null}
      <Button label="Save Course" loading={busy} onPress={() => void save()} />
    </Screen>
  );
}
