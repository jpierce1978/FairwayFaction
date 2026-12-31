import { useRouter } from 'expo-router';
import { Button, Card, ErrorState, LinkRow, Screen, Text } from '@/components/ui';
import { describeFaction, startableFactions } from '@/domains/factions/roster';
import { useFactions } from '@/hooks/useFactions';
import { useRoundsInProgress } from '@/hooks/useRoundsInProgress';

/** Groups are listed with the latest to play first; the rest are one tap further, in Groups. */
const GROUPS_SHOWN = 3;

export function PlayScreen() {
  const router = useRouter();
  const { rounds, practice, failed, reload } = useRoundsInProgress();
  const groups = startableFactions(useFactions().factions).slice(0, GROUPS_SHOWN);
  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        Play
      </Text>
      {failed ? (
        <ErrorState
          title="Couldn't check for rounds in progress"
          message="Your rounds and scores are safe on this phone. Please try again."
          onRetry={reload}
        />
      ) : null}
      {rounds.map((round) => (
        <Card key={round.id} className="gap-2 border-primary">
          <Text variant="label" tone="primary">
            ROUND IN PROGRESS
          </Text>
          <Text variant="heading">{round.courseName}</Text>
          {round.factionName ? <Text>{round.factionName}</Text> : null}
          <Text tone="muted">
            {round.startedAt ? `${startedLabel(round.startedAt)} • ` : ''}
            {round.playerNames.join(', ')}
          </Text>
          <Button
            label="Return to Round"
            accessibilityLabel={`Return to round at ${round.courseName}`}
            onPress={() => router.push(`/round/${round.id}/score`)}
          />
        </Card>
      ))}
      <Card className="gap-3">
        <Text variant="heading">Start Round</Text>
        {groups.map((details) => (
          <LinkRow
            key={details.faction.id}
            title={details.faction.name}
            detail={describeFaction(details)}
            accessibilityLabel={`Start a round with ${details.faction.name}`}
            onPress={() => router.push(`/start-round?faction=${details.faction.id}`)}
          />
        ))}
        <Text tone="muted">Pick the course, players and games, then keep score.</Text>
        <Button
          label="Start Round"
          variant={rounds.length > 0 ? 'secondary' : 'primary'}
          onPress={() => router.push('/start-round')}
        />
      </Card>
      <Card className="gap-3">
        <Text variant="heading">What are we playing today?</Text>
        <Text tone="muted">Discover golf games, learn the rules and see how to score them.</Text>
        <Button label="Explore Games" variant="secondary" onPress={() => router.push('/games')} />
      </Card>
      {practice ? (
        <Card className="gap-2">
          <Text variant="heading">Practice Round</Text>
          <Text tone="muted">
            Sample course and players from an early test build. Your scores in it are kept, and it
            doesn&apos;t count in your statistics.
          </Text>
          <Button
            label="Open Practice Round"
            variant="secondary"
            onPress={() => router.push(`/round/${practice.id}/score`)}
          />
        </Card>
      ) : null}
      <Card className="gap-2">
        <Text variant="label">Coming in a later milestone</Text>
        {['Upcoming', 'Round History', 'Courses'].map((l) => (
          <Text key={l} variant="caption">
            • {l}
          </Text>
        ))}
      </Card>
    </Screen>
  );
}

function startedLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
