import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Screen, Text, TextField } from '@/components/ui';
import { PAR_CHOICES, totalPar, validateNewCourse } from '@/domains/courses/setup';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { StartRoundGate } from './StartRoundGate';

export function AddCourseScreen() {
  return <StartRoundGate>{(state) => <CourseForm state={state} />}</StartRoundGate>;
}

/** Only what gross scoring needs: a name and each hole's par, tapped in from the scorecard. */
function CourseForm({ state }: { state: StartRoundReady }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [numberOfHoles, setNumberOfHoles] = useState<9 | 18>(18);
  const [allPars, setAllPars] = useState<number[]>(() => Array<number>(18).fill(4));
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
      <Text tone="muted">Every hole starts as a par 4. Change the ones that are different.</Text>
      <View className="gap-2">
        {pars.map((par, i) => (
          <View key={i} className="flex-row items-center gap-2">
            <Text variant="label" className="w-16">
              Hole {i + 1}
            </Text>
            {PAR_CHOICES.map((choice) => (
              <Button
                key={choice}
                className="flex-1 border-2 border-primary"
                label={`${choice}`}
                accessibilityLabel={`Hole ${i + 1}, par ${choice}`}
                accessibilityState={{ selected: choice === par }}
                variant={choice === par ? 'primary' : 'secondary'}
                onPress={() => setAllPars((all) => all.map((p, hole) => (hole === i ? choice : p)))}
              />
            ))}
          </View>
        ))}
      </View>
      <View accessibilityLiveRegion="polite">
        <Text variant="heading">Total par {totalPar(pars)}</Text>
        <Text tone="muted">Check this against the scorecard before saving.</Text>
      </View>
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
