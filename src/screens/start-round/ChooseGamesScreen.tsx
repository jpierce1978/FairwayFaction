import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Screen, SelectRow, Text } from '@/components/ui';
import { chooseOption, toggleGame } from '@/domains/rounds/setup';
import { StartRoundGate } from './StartRoundGate';

/** Pick any number of games; only a chosen game shows its settings (UX_SPEC §17). */
export function ChooseGamesScreen() {
  const router = useRouter();
  return (
    <StartRoundGate>
      {({ setup, games, change }) => (
        <Screen topInset={false}>
          <Text tone="muted">
            Scores are entered once and count for every game. With no game, the app just keeps
            score.
          </Text>
          {games.map((game) => {
            const { key, name, description } = game.module;
            const chosen = setup.games.find((g) => g.key === key);
            return (
              <View key={key} className="gap-2">
                <SelectRow
                  choose="many"
                  title={name}
                  detail={description}
                  selected={chosen !== undefined}
                  onPress={() => change((s) => toggleGame(s, game))}
                />
                {chosen && game.options.length > 1 ? (
                  <View className="gap-2 pl-6" accessibilityRole="radiogroup">
                    {game.options.map((option) => (
                      <SelectRow
                        key={option.id}
                        choose="one"
                        title={option.label}
                        detail={option.detail}
                        selected={option.id === chosen.optionId}
                        onPress={() => change((s) => chooseOption(s, key, option.id))}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
          <Button label="Done" onPress={() => router.back()} />
        </Screen>
      )}
    </StartRoundGate>
  );
}
