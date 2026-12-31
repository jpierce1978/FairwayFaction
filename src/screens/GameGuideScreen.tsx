import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Screen, Text } from '@/components/ui';
import { isPlayable } from '@/games';
import { findGameGuide } from '@/games/catalog/gameGuides';

function GuideSection({ title, children }: { title: string; children: readonly string[] }) {
  return (
    <Card className="gap-2">
      <Text variant="heading">{title}</Text>
      {children.map((line, index) => (
        <Text key={index}>
          {index + 1}. {line}
        </Text>
      ))}
    </Card>
  );
}

/** Explain game setup and scoring; do not pretend guide-only entries are playable. */
export function GameGuideScreen() {
  const router = useRouter();
  const { gameId } = useLocalSearchParams<{ gameId: string }>();
  // A guide opened directly has no history, so Back still has to lead to the library.
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/games'));
  const guide = findGameGuide(typeof gameId === 'string' ? gameId : '');

  if (!guide) {
    return (
      <Screen>
        <Text variant="heading" accessibilityRole="header">
          Game not found
        </Text>
        <Text tone="muted">This game guide may have moved.</Text>
        <Button label="Back to Games" onPress={goBack} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Button label="← All Games" variant="ghost" onPress={goBack} />
      <View className="gap-2">
        <Text variant="title" accessibilityRole="header">
          {guide.title}
        </Text>
        <Text variant="heading">{guide.shortDescription}</Text>
        <Text tone="muted">Suggested players: {guide.suggestedPlayers}</Text>
        <Text>{guide.summary}</Text>
      </View>
      <GuideSection title="Set it up">{guide.setup}</GuideSection>
      <GuideSection title="How to play">{guide.howToPlay}</GuideSection>
      <Card className="gap-2">
        <Text variant="heading">How scoring works</Text>
        <Text>{guide.scoring}</Text>
      </Card>
      <Card className="gap-2">
        <Text variant="heading">How to win</Text>
        <Text>{guide.winning}</Text>
      </Card>
      <Card className="gap-2">
        <Text variant="heading">Example</Text>
        <Text>{guide.example}</Text>
      </Card>
      <GuideSection title="Popular variations">{guide.variations}</GuideSection>
      {guide.caveat ? (
        <Card className="gap-2">
          <Text variant="label">Important rule</Text>
          <Text>{guide.caveat}</Text>
        </Card>
      ) : null}
      <Card className="gap-2">
        <Text variant="label">App scoring availability</Text>
        <Text tone="muted">
          {isPlayable(guide.id)
            ? 'You can play this now. Add it under Games when you start a round, on its own or beside other games.'
            : guide.calculationMode === 'automatic-from-strokes'
              ? 'This game can be calculated from hole strokes once its scoring module is available.'
              : 'This game needs extra rules, choices, or events that cannot always be inferred from a stroke scorecard.'}
        </Text>
      </Card>
    </Screen>
  );
}
