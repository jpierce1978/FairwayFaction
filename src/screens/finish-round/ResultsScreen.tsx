import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, EmptyState, Screen, Text } from '@/components/ui';
import { buildRoundResults } from '@/domains/rounds/finish';
import type { LoadedRound } from '@/hooks/useRound';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import { asId, type RoundId } from '@/types/ids';
import { RoundGate } from './RoundGate';

/** Results of a finished round (UX_SPEC §32, SCREEN_CONTRACTS §16). */
export function ResultsScreen() {
  const params = useLocalSearchParams<{ roundId: string }>();
  const roundId: RoundId = asId<'RoundId'>(params.roundId);
  return (
    <RoundGate key={roundId} roundId={roundId}>
      {(round) => <Results round={round} />}
    </RoundGate>
  );
}

function Results({ round }: { round: LoadedRound }) {
  const router = useRouter();
  const { registry, rounds } = useServices();
  const { session } = useAuth();
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const { context, instances, canFinish } = round;
  const { id: roundId, status } = context.round;
  const openScores = () => router.dismissTo(`/round/${roundId}/score`);

  if (status !== 'COMPLETE') {
    return (
      <Screen topInset={false}>
        <EmptyState
          title="This round isn't finished yet."
          message="Results appear here once the round is finished."
          actionLabel="Return to Round"
          onAction={openScores}
        />
      </Screen>
    );
  }

  const reopen = async () => {
    if (busy.current || !session) return;
    busy.current = true;
    setFailed(false);
    try {
      await rounds.reopenRound(roundId, session.user.id);
      openScores();
    } catch {
      setFailed(true);
      busy.current = false;
    }
  };

  const results = buildRoundResults(registry, context, instances);
  return (
    <Screen topInset={false}>
      <View>
        <Text variant="label" tone="primary">
          ROUND COMPLETE
        </Text>
        <Text variant="title" accessibilityRole="header">
          {results.courseName}
        </Text>
        {results.playedAt ? (
          <Text tone="muted">
            {new Date(results.playedAt).toLocaleDateString('en-US', {
              weekday: 'long',
              month: 'long',
              day: 'numeric',
            })}
          </Text>
        ) : null}
      </View>

      <Card className="gap-2">
        <Text variant="label" tone="muted">
          SCORES
        </Text>
        {results.players.map((player) => (
          <View key={player.id} className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text variant="label">{player.name}</Text>
              {player.note || player.putts ? (
                <Text variant="caption" tone="muted">
                  {[player.note, player.putts].filter(Boolean).join(' • ')}
                </Text>
              ) : null}
            </View>
            <Text variant="heading">{player.score}</Text>
          </View>
        ))}
        {results.parsMissing ? (
          <>
            <Text variant="caption" tone="muted">
              Pars are missing, so scores to par and par statistics are left out.
            </Text>
            {canFinish ? (
              <Button
                label="Set Pars"
                variant="secondary"
                onPress={() => router.push(`/round-pars/${roundId}`)}
              />
            ) : null}
          </>
        ) : null}
      </Card>

      {results.games.map((game) => (
        <Card key={game.id} className="gap-1">
          <Text variant="label" tone="muted">
            {game.name.toUpperCase()}
          </Text>
          <Text variant="heading">{game.headline}</Text>
          {game.lines.map((line) => (
            <Text key={line}>{line}</Text>
          ))}
          {game.notes.map((note) => (
            <Text key={note} variant="caption" tone="muted">
              {note}
            </Text>
          ))}
        </Card>
      ))}

      {results.teams.length > 0 ? (
        <Card className="gap-1">
          <Text variant="label" tone="muted">
            TEAMS
          </Text>
          {results.teams.map((team) => (
            <Text key={team}>{team}</Text>
          ))}
        </Card>
      ) : null}

      <Button label="Done" onPress={() => router.dismissTo('/')} />
      <Button label="View Scores" variant="secondary" onPress={openScores} />
      {canFinish ? (
        <Button label="Reopen to Fix a Score" variant="ghost" onPress={() => void reopen()} />
      ) : null}
      {failed ? (
        <Text tone="danger" accessibilityRole="alert">
          {"The round wasn't reopened, and nothing changed. Please try again."}
        </Text>
      ) : null}
    </Screen>
  );
}
