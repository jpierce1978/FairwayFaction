import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { EmptyState, Screen, Segmented, Text } from '@/components/ui';
import { buildStandings, type StandingsOrder } from '@/domains/statistics/statistics';
import type { StatRound } from '@/domains/statistics/types';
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

/** Everyone in the golfer's finished rounds, ranked how they choose (UX_SPEC §35). */
export function StandingsScreen() {
  return (
    <StatisticsGate>
      {(rounds, userId) => <StandingsView rounds={rounds} me={userId} />}
    </StatisticsGate>
  );
}

function StandingsView({ rounds, me }: { rounds: StatRound[]; me: string }) {
  const router = useRouter();
  const [order, setOrder] = useState<StandingsOrder>('AVERAGE');
  const [chosenLength, setChosenLength] = useState<number>();
  const { lengths, rows, rounds: total } = buildStandings(rounds, order, chosenLength);
  const length = chosenLength ?? lengths[0];

  if (rows.length === 0) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title="No scores yet."
          message="Standings start with the first finished round that has scores."
        />
      </Screen>
    );
  }
  return (
    <Screen topInset={false}>
      <View>
        <Text variant="title" accessibilityRole="header">
          Golfers you play with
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
                router.push(row.personId === me ? '/statistics' : `/statistics/${row.personId}`)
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
