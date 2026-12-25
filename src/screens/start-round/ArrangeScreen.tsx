import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Screen, Text } from '@/components/ui';
import { groupsOf, moveTo, randomize, teamsOf, type Buckets } from '@/domains/rounds/setup';
import { useThemeColors } from '@/hooks/useThemeColors';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { StartRoundGate } from './StartRoundGate';

const KINDS = {
  teams: { label: 'Team', read: teamsOf },
  groups: { label: 'Group', read: groupsOf },
} as const;

type Kind = keyof typeof KINDS;

export function TeamsScreen() {
  return <StartRoundGate>{(state) => <Arrange kind="teams" state={state} />}</StartRoundGate>;
}

export function PlayingGroupsScreen() {
  return <StartRoundGate>{(state) => <Arrange kind="groups" state={state} />}</StartRoundGate>;
}

/** Tap a player, then where they go. Which sizes are allowed is up to the games, not this screen. */
function Arrange({ kind, state }: { kind: Kind; state: StartRoundReady }) {
  const router = useRouter();
  const colors = useThemeColors();
  const [moving, setMoving] = useState<string | null>(null);
  const { label, read } = KINDS[kind];
  const buckets = read(state.setup);
  const nameOf = (key: string) => state.setup.players.find((p) => p.key === key)?.name ?? '';

  const save = (next: Buckets | null) => {
    setMoving(null);
    state.change((s) => ({ ...s, [kind]: next }));
  };

  return (
    <Screen topInset={false}>
      <Text tone="muted">Tap a player to move them.</Text>
      {buckets.map((keys, index) => (
        <Card key={index} className="gap-1">
          <Text variant="label" accessibilityRole="header">
            {label} {index + 1}
          </Text>
          {keys.map((key) => (
            <View key={key} className="gap-2">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${nameOf(key)}, ${label} ${index + 1}. Move`}
                accessibilityState={{ expanded: moving === key }}
                onPress={() => setMoving((m) => (m === key ? null : key))}
                className="min-h-touch flex-row items-center justify-between active:opacity-80"
              >
                <Text>{nameOf(key)}</Text>
                <Ionicons name="swap-vertical" size={22} color={colors.contentMuted} />
              </Pressable>
              {moving === key ? (
                <View className="flex-row flex-wrap gap-2 pb-2">
                  {buckets.map((_, to) =>
                    to === index ? null : (
                      <Button
                        key={to}
                        label={`${label} ${to + 1}`}
                        accessibilityLabel={`Move ${nameOf(key)} to ${label} ${to + 1}`}
                        variant="secondary"
                        onPress={() => save(moveTo(buckets, key, to))}
                      />
                    ),
                  )}
                  {keys.length > 1 ? (
                    <Button
                      label={`New ${label.toLowerCase()}`}
                      accessibilityLabel={`Move ${nameOf(key)} to a new ${label.toLowerCase()}`}
                      variant="secondary"
                      onPress={() => save(moveTo(buckets, key, buckets.length))}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      ))}
      <View className="flex-row gap-2">
        <Button
          className="flex-1"
          label="Randomize"
          variant="secondary"
          onPress={() => save(randomize(buckets))}
        />
        <Button className="flex-1" label="Reset" variant="ghost" onPress={() => save(null)} />
      </View>
      <Button label="Done" onPress={() => router.back()} />
    </Screen>
  );
}
