import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, LinkRow, Screen, Text } from '@/components/ui';
import type { FactionDetails } from '@/domains/factions/roster';
import { can, resolveCapabilities } from '@/domains/permissions';
import { buildStandings } from '@/domains/statistics/statistics';
import { useRoundsInProgress } from '@/hooks/useRoundsInProgress';
import { useStatistics } from '@/hooks/useStatistics';
import { FactionGate } from './FactionGate';

const PREVIEW = 3;

/** The home of a saved group (UX_SPEC §9): play first, then standings, then who is in it. */
export function FactionHomeScreen() {
  const { factionId } = useLocalSearchParams<{ factionId: string }>();
  return (
    <FactionGate factionId={factionId}>
      {(details) => <FactionHome details={details} />}
    </FactionGate>
  );
}

function FactionHome({ details }: { details: FactionDetails }) {
  const router = useRouter();
  const { faction, role, roster, homeCourseName } = details;
  const caps = resolveCapabilities({ factionRole: role });
  const inProgress = useRoundsInProgress().rounds.filter((r) => r.factionId === faction.id);

  return (
    <Screen topInset={false}>
      <View>
        <Text variant="title" accessibilityRole="header">
          {faction.name}
        </Text>
        {homeCourseName ? <Text tone="muted">{homeCourseName}</Text> : null}
      </View>

      {inProgress.map((round) => (
        <Card key={round.id} className="gap-2 border-primary">
          <Text variant="label" tone="primary">
            ROUND IN PROGRESS
          </Text>
          <Text variant="heading">{round.courseName}</Text>
          <Text tone="muted">{round.playerNames.join(', ')}</Text>
          <Button label="Return to Round" onPress={() => router.push(`/round/${round.id}/score`)} />
        </Card>
      ))}
      {can(caps, 'round.start') ? (
        <Button
          label="Start Round"
          variant={inProgress.length > 0 ? 'secondary' : 'primary'}
          onPress={() => router.push(`/start-round?faction=${faction.id}`)}
        />
      ) : null}

      <Played details={details} />

      <Card className="gap-2">
        <Text variant="label" tone="muted" accessibilityRole="header">
          {`GOLFERS (${roster.length})`}
        </Text>
        <Text>{roster.map((g) => g.name).join(', ')}</Text>
        {can(caps, 'faction.manage') ? (
          <Button
            label="Edit Group"
            variant="secondary"
            onPress={() => router.push(`/faction/edit/${faction.id}`)}
          />
        ) : null}
      </Card>
    </Screen>
  );
}

/** Standings and the last round, once the group has finished one. */
function Played({ details: { faction, roster } }: { details: FactionDetails }) {
  const router = useRouter();
  const statistics = useStatistics();
  if (statistics.status === 'loading') return null;
  if (statistics.status === 'error') {
    return (
      <Card className="gap-2">
        <Text>{"Couldn't load this group's rounds. They are safe on this phone."}</Text>
        <Button label="Try Again" variant="secondary" onPress={statistics.reload} />
      </Card>
    );
  }
  const rounds = statistics.rounds.filter((r) => r.factionId === faction.id);
  const [last] = rounds;
  if (!last) {
    return (
      <Card className="gap-1">
        <Text variant="label" tone="muted" accessibilityRole="header">
          STANDINGS
        </Text>
        <Text>
          {
            "They start with this group's first finished round. To count one you already played, open its Results."
          }
        </Text>
      </Card>
    );
  }
  const standings = buildStandings(rounds, 'AVERAGE', undefined, new Set(roster.map((g) => g.key)));
  return (
    <>
      <Card className="gap-2">
        <Text variant="label" tone="muted" accessibilityRole="header">
          STANDINGS
        </Text>
        {standings.rows.slice(0, PREVIEW).map((row) => (
          <View
            key={row.personId}
            accessible
            accessibilityLabel={`${row.position ?? 'Not ranked'}, ${row.name}, ${row.value}`}
            className="flex-row gap-3"
          >
            <Text variant="label" tone="muted" className="min-w-8">
              {row.position ?? '–'}
            </Text>
            <Text className="flex-1">{row.name}</Text>
            <Text variant="label">{row.value}</Text>
          </View>
        ))}
        <Text variant="caption" tone="muted">
          Average to par
        </Text>
        <Button
          label="View Standings"
          variant="secondary"
          onPress={() => router.push(`/statistics/standings?faction=${faction.id}`)}
        />
      </Card>
      <View className="gap-2">
        <Text variant="label" tone="muted" accessibilityRole="header">
          LAST ROUND
        </Text>
        <LinkRow
          title={last.courseName}
          detail={`${new Date(last.playedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} • ${last.players.length} ${last.players.length === 1 ? 'player' : 'players'}`}
          onPress={() => router.push(`/round-results/${last.id}`)}
        />
      </View>
    </>
  );
}
