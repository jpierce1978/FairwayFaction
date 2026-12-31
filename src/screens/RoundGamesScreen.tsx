import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, EmptyState, Screen, Text } from '@/components/ui';
import { buildRoundGames } from '@/domains/rounds/finish';
import { useRoundId } from '@/providers/RoundIdProvider';
import { useServices } from '@/providers/ServicesProvider';
import { RoundGate } from './finish-round/RoundGate';

/** Live standings of every game in the round (SCREEN_CONTRACTS §12). Shows results, never works them out. */
export function RoundGamesScreen() {
  const roundId = useRoundId();
  const router = useRouter();
  const { registry } = useServices();
  return (
    <RoundGate key={roundId} roundId={roundId}>
      {({ context, instances }) =>
        instances.length === 0 ? (
          <Screen>
            <EmptyState
              title="No games in this round."
              message="The app is just keeping score. Choose games when you start the next round."
              actionLabel="Back to Scores"
              onAction={() => router.navigate(`/round/${roundId}/score`)}
            />
          </Screen>
        ) : (
          <Screen>
            <View>
              <Text variant="title" accessibilityRole="header">
                Games
              </Text>
              <Text tone="muted">Updated from the scores and points you enter.</Text>
            </View>
            {buildRoundGames(registry, context, instances).map((game) => (
              <Card key={game.id} className="gap-1">
                <Text variant="label" tone="muted">
                  {game.name.toUpperCase()}
                </Text>
                {game.rules ? (
                  <Text variant="caption" tone="muted">
                    {game.rules}
                  </Text>
                ) : null}
                <Text variant="heading">{game.headline}</Text>
                {game.lines.map((line) => (
                  <Text key={line}>{line}</Text>
                ))}
              </Card>
            ))}
          </Screen>
        )
      }
    </RoundGate>
  );
}
