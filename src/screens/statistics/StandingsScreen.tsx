import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { EmptyState, Screen, Segmented, Text } from '@/components/ui';
import type { FactionDetails } from '@/domains/factions/roster';
import { buildStandings, type StandingsOrder } from '@/domains/statistics/statistics';
import type { StatRound } from '@/domains/statistics/types';
import { FactionGate } from '@/screens/factions/FactionGate';
import { StatisticsGate } from './StatisticsGate';

const ORDERS: { value: StandingsOrder; label: string }[] = [
  { value: 'AVERAGE', label: 'Average' },
  { value: 'WINS', label: 'Wins' },
  { value: 'ROUNDS', label: 'Rounds' },
];

const EXPLAINED: Record<StandingsOrder, string> = {
  AVERAGE: 'Average score to par, lowest first. Only rounds with a score on every hole count.',
  WINS: 'Games won, alone or with a team. Ties are left out.',
  ROUNDS: 'Finished rounds with at least one score.',
};

/**
 * Everyone in the golfer's finished rounds, or one saved group in the rounds that count for it,
 * ranked how they choose (UX_SPEC §35).
 */
export function StandingsScreen() {
  const { faction: factionId } = useLocalSearchParams<{ faction?: string }>();
  const view = (group?: FactionDetails) => (
    <StatisticsGate>
      {(rounds, userId) => <StandingsView rounds={rounds} me={userId} group={group} />}
    </StatisticsGate>
  );
  return factionId ? <FactionGate factionId={factionId}>{view}</FactionGate> : view();
}

function StandingsView({
  rounds: allRounds,
  me,
  group,
}: {
  rounds: StatRound[];
  me: string;
  group?: FactionDetails;
}) {
  const router = useRouter();
  const [order, setOrder] = useState<StandingsOrder>('AVERAGE');
  const [chosenLength, setChosenLength] = useState<number>();
  const rounds = group ? allRounds.filter((r) => r.factionId === group.faction.id) : allRounds;
  const {
    lengths,
    rows,
    rounds: total,
  } = buildStandings(rounds, order, chosenLength, group && new Set(group.roster.map((g) => g.key)));
  const length = chosenLength ?? lengths[0];

  if (rows.length === 0) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title="No scores yet."
          message={
            group
              ? `Standings start with the first finished round that counts for ${group.faction.name}.`
              : 'Standings start with the first finished round that has scores.'
          }
        />
      </Screen>
    );
  }
  return (
    <Screen topInset={false}>
      <View>
        <Text variant="title" accessibilityRole="header">
          {group?.faction.name ?? 'Golfers you play with'}
        </Text>
        <Text tone="muted">{`${total} finished ${total === 1 ? 'round' : 'rounds'} on this phone`}</Text>
      </View>
      <Segmented label="Rank by" options={ORDERS} selected={order} onSelect={setOrder} />
      {order === 'AVERAGE' && lengths.length > 1 && length !== undefined ? (
        <Segmented
          label="Round length"
          options={[18, 9].map((value) => ({ value, label: `${value} holes` }))}
          selected={length}
          onSelect={setChosenLength}
        />
      ) : null}
      <Text variant="caption" tone="muted">
        {EXPLAINED[order]}
        {group ? ' Only golfers in the group are ranked.' : ''}
      </Text>
      <View className="gap-2">
        {rows.map((row) => {
          const name = row.personId === me ? `${row.name} (you)` : row.name;
          const place = row.position === null ? 'Not ranked' : `${row.position}`;
          return (
            <Pressable
              key={row.personId}
              accessibilityRole="button"
              accessibilityLabel={`${place}, ${name}, ${row.value}, ${row.detail}`}
              onPress={() =>
                router.push(
                  group
                    ? `/statistics/${row.personId}?faction=${group.faction.id}`
                    : row.personId === me
                      ? '/statistics'
                      : `/statistics/${row.personId}`,
                )
              }
              className={`min-h-touch flex-row items-center gap-3 rounded-2xl border bg-surface px-4 py-3 active:opacity-80 ${row.personId === me ? 'border-primary' : 'border-border'}`}
            >
              <Text variant="heading" tone="muted" className="min-w-8">
                {row.position ?? '–'}
              </Text>
              <View className="flex-1">
                <Text variant="label">{name}</Text>
                <Text variant="caption" tone="muted">
                  {row.detail}
                </Text>
              </View>
              <Text variant="heading">{row.value}</Text>
            </Pressable>
          );
        })}
      </View>
    </Screen>
  );
}
