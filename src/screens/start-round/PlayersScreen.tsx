import { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Screen, SelectRow, Text, TextField } from '@/components/ui';
import { isPlaying, togglePlayer, type SetupPlayer } from '@/domains/rounds/setup';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { StartRoundGate } from './StartRoundGate';

export function PlayersScreen() {
  return <StartRoundGate>{(state) => <Players state={state} />}</StartRoundGate>;
}

/** Large rows, no dropdowns (UX_SPEC §15). A guest needs only a name. */
function Players({ state }: { state: StartRoundReady }) {
  const router = useRouter();
  const { setup, people, change } = state;
  const [guest, setGuest] = useState('');
  const [error, setError] = useState<string | null>(null);

  const addGuest = () => {
    const problem = state.addGuests(guest);
    setError(problem);
    if (!problem) setGuest('');
  };
  const count = setup.players.length;
  const group = state.factions.find((f) => f.faction.id === setup.factionId);
  const describe = (person: SetupPlayer) => {
    if (person.key === state.myKey) return 'You';
    if (group?.roster.some((g) => g.key === person.key)) return group.faction.name;
    return person.userId ? 'Member' : 'Guest';
  };

  return (
    <Screen topInset={false}>
      <View className="gap-2">
        {people.map((person) => (
          <SelectRow
            key={person.key}
            choose="many"
            title={person.name}
            detail={describe(person)}
            selected={isPlaying(setup, person.key)}
            onPress={() => change((s) => togglePlayer(s, person))}
          />
        ))}
      </View>
      <TextField
        label="Add guests"
        value={guest}
        onChangeText={(text) => {
          setGuest(text);
          setError(null);
        }}
        error={error}
        placeholder="Paul, Leah, Sam"
        autoCapitalize="words"
        autoCorrect={false}
        submitBehavior="submit"
        returnKeyType="done"
        onSubmitEditing={addGuest}
      />
      <Button label="Add Guests" variant="secondary" onPress={addGuest} />
      <Text variant="label" className="text-center" accessibilityLiveRegion="polite">
        {count === 0
          ? 'Select at least one player.'
          : `${count} ${count === 1 ? 'player' : 'players'} selected`}
      </Text>
      <Button label="Done" disabled={count === 0} onPress={() => router.back()} />
    </Screen>
  );
}
