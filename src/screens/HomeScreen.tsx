import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, EmptyState, Screen, Text } from '@/components/ui';
import { useHomeData } from '@/hooks/useHomeData';

/**
 * Home answers "What do I need to care about right now?" (UX_SPEC §11).
 * Layout and priority come from the HomeViewModel; this component holds no business logic.
 * Rounds are real; the groups are still development mock data.
 */
export function HomeScreen() {
  const router = useRouter();
  const { viewModel: vm } = useHomeData();

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        {vm.greeting}
      </Text>

      {vm.staleSince ? (
        <Text variant="caption" tone="muted">
          Last updated {new Date(vm.staleSince).toLocaleString()}
        </Text>
      ) : null}

      {vm.hero.kind === 'ACTIVE_ROUND' ? (
        <Card className="gap-3 border-primary">
          <Text variant="label" tone="primary">
            ROUND IN PROGRESS
          </Text>
          <Text variant="heading">{vm.hero.title}</Text>
          <Text>{vm.hero.subtitle}</Text>
          <Button
            label="Return to Round"
            onPress={() =>
              router.push(`/round/${vm.hero.kind === 'ACTIVE_ROUND' ? vm.hero.roundId : ''}/score`)
            }
          />
        </Card>
      ) : vm.hero.kind === 'UPCOMING_ROUND' ? (
        <Card className="gap-2">
          <Text variant="label" tone="muted">
            NEXT ROUND
          </Text>
          <Text variant="heading">{vm.hero.title}</Text>
          <Text>{vm.hero.whenLabel}</Text>
          <Text>{vm.hero.courseName}</Text>
          <Text tone="muted">{vm.hero.playerCount} Players</Text>
          <Button
            label="View Round"
            className="mt-2"
            onPress={() =>
              router.push(
                `/round-preview/${vm.hero.kind === 'UPCOMING_ROUND' ? vm.hero.scheduledRoundId : ''}`,
              )
            }
          />
        </Card>
      ) : (
        <Card>
          <EmptyState
            title={vm.recentRounds.length > 0 ? 'Ready for another round?' : 'No rounds yet.'}
            message="Pick the course, players and games, then keep score."
            actionLabel="Start Round"
            onAction={() => router.push('/start-round')}
          />
        </Card>
      )}

      {vm.factions.length > 0 ? (
        <View className="gap-2">
          <Text variant="label" tone="muted">
            YOUR GROUPS
          </Text>
          {vm.factions.map((f) => (
            <Pressable
              key={f.id}
              accessibilityRole="button"
              accessibilityLabel={`${f.name}, ${f.subtitle}`}
              onPress={() => router.push(`/faction/${f.id}`)}
              className="min-h-touch justify-center rounded-2xl border border-border bg-surface px-4 py-3 active:opacity-80"
            >
              <Text variant="label">{f.name}</Text>
              <Text variant="caption" tone="muted">
                {f.subtitle}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {vm.recentRounds.length > 0 ? (
        <View className="gap-2">
          <Text variant="label" tone="muted">
            RECENT
          </Text>
          {vm.recentRounds.map((r) => (
            <Pressable
              key={r.roundId}
              accessibilityRole="button"
              accessibilityLabel={`Results, ${r.courseName}, ${shortDate(r.date)}${r.gross === null ? '' : `, ${r.gross}`}, ${r.summary}`}
              onPress={() => router.push(`/round-results/${r.roundId}`)}
              className="min-h-touch rounded-2xl border border-border bg-surface p-4 active:opacity-80"
            >
              <Text variant="label">{shortDate(r.date)}</Text>
              <Text>
                {r.gross !== null ? `${r.gross} • ` : ''}
                {r.courseName}
              </Text>
              <Text variant="caption" tone="muted">
                {r.summary}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
