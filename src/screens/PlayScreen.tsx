import { useRouter } from 'expo-router';
import { Button, Card, Screen, StatusPill, Text } from '@/components/ui';

export function PlayScreen() {
  const router = useRouter();
  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        Play
      </Text>
      <Card className="gap-3">
        <Text variant="heading">What are we playing today?</Text>
        <Text tone="muted">Discover golf games, learn the rules and see how to score them.</Text>
        <Button label="Explore Games" onPress={() => router.push('/games')} />
      </Card>
      <StatusPill label="Round scoring in development" tone="warning" />
      <Card className="gap-2">
        <Text variant="label">Coming next</Text>
        {['Start Round (Quick Start and New Round)', 'Upcoming', 'Round History', 'Courses'].map(
          (label) => (
            <Text key={label} variant="caption">
              • {label}
            </Text>
          ),
        )}
      </Card>
    </Screen>
  );
}
