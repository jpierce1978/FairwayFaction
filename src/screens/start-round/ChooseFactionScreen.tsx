import { useRouter } from 'expo-router';
import { Screen, Text } from '@/components/ui';
import { FactionChoices } from '@/screens/factions/FactionChoices';
import { StartRoundGate } from './StartRoundGate';

/** Changes only what the round counts for. The course, players and games already picked stay. */
export function ChooseFactionScreen() {
  const router = useRouter();
  return (
    <StartRoundGate>
      {({ factions, setup, change }) => (
        <Screen topInset={false}>
          <Text tone="muted">{"The round appears in that group's standings."}</Text>
          <FactionChoices
            factions={factions}
            selected={setup.factionId}
            onSelect={(factionId) => {
              change((s) => ({ ...s, factionId }));
              router.back();
            }}
          />
        </Screen>
      )}
    </StartRoundGate>
  );
}
