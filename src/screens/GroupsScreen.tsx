import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, EmptyState, ErrorState, LinkRow, Screen, Text } from '@/components/ui';
import { describeFaction } from '@/domains/factions/roster';
import { useFactions } from '@/hooks/useFactions';

/** Saved groups first, then everyone this golfer has played with. */
export function GroupsScreen() {
  const router = useRouter();
  const { status, factions, reload } = useFactions();
  const newGroup = () => router.push('/faction/new');
  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        Groups
      </Text>
      {status === 'error' ? (
        <ErrorState
          title="Couldn't load your groups"
          message="Your groups and rounds are safe on this phone. Please try again."
          onRetry={reload}
        />
      ) : null}
      {status === 'ready' && factions.length === 0 ? (
        <Card>
          <EmptyState
            title="No groups yet."
            message="Save the golfers you play with once. Then start a round with all of them in a couple of taps."
            actionLabel="New Group"
            onAction={newGroup}
          />
        </Card>
      ) : null}
      {factions.length > 0 ? (
        <View className="gap-2">
          {factions.map((details) => (
            <LinkRow
              key={details.faction.id}
              title={details.faction.name}
              detail={describeFaction(details)}
              onPress={() => router.push(`/faction/${details.faction.id}`)}
            />
          ))}
          <Button label="New Group" variant="secondary" onPress={newGroup} />
        </View>
      ) : null}
      <Card className="gap-2">
        <Text variant="heading">Golfers you play with</Text>
        <Text tone="muted">Averages, wins and rounds from all your finished rounds.</Text>
        <Button
          label="View Standings"
          variant="secondary"
          onPress={() => router.push('/statistics/standings')}
        />
      </Card>
    </Screen>
  );
}
