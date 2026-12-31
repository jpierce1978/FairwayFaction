import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { GameStandingsCard, PuttingCard } from '@/components/round/Standings';
import { Card, EmptyState, Screen, StatusPill, Text } from '@/components/ui';
import { buildRoundGames } from '@/domains/rounds/finish';
import { puttingBoard } from '@/domains/scoring/putts';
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
      {({ context, instances, isPractice }) => (
        <Screen>
          <View>
            <Text variant="title" accessibilityRole="header">
              Games
            </Text>
            <Text tone="muted">Updated from the scores and points you enter.</Text>
            {isPractice ? <StatusPill label="Practice round (sample data)" /> : null}
          </View>
          {instances.length === 0 ? (
            <Card>
              <EmptyState
                title="No games in this round."
                message="The app is just keeping score. Choose games when you start the next round."
                actionLabel="Back to Scores"
                onAction={() => router.navigate(`/round/${roundId}/score`)}
              />
            </Card>
          ) : null}
          {buildRoundGames(registry, context, instances).map((game) => (
            <GameStandingsCard key={game.id} game={game} live />
          ))}
          <PuttingCard board={puttingBoard(context)} />
        </Screen>
      )}
    </RoundGate>
  );
}
