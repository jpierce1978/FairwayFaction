import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Screen, Text, TextField } from '@/components/ui';
import { GAME_GUIDES, searchGameGuides, type GameCategory } from '@/games/catalog/gameGuides';

type Filter = 'all' | GameCategory;
const filters: readonly { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'individual', label: 'Individual' },
  { key: 'team', label: 'Team' },
  { key: 'side', label: 'Side Games' },
];

/** Offline-capable rule discovery. Browsing is not the same as activating a scoring module. */
export function GamesLibraryScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const games = useMemo(
    () => searchGameGuides(query, filter === 'all' ? undefined : filter),
    [query, filter],
  );

  return (
    <Screen>
      <Button
        label="← Back"
        variant="ghost"
        className="self-start"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/play'))}
      />
      <View className="gap-1">
        <Text variant="title" accessibilityRole="header">
          Games Library
        </Text>
        <Text tone="muted">
          Not sure what to play? Find a game and learn the rules before your round.
        </Text>
      </View>
      <TextField
        label="Search golf games"
        placeholder="Try Skins, Stableford, Wolf…"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        returnKeyType="search"
      />
      <View
        className="flex-row flex-wrap gap-2"
        accessibilityRole="radiogroup"
        accessibilityLabel="Game categories"
      >
        {filters.map(({ key, label }) => (
          <Pressable
            key={key}
            className={`min-h-touch justify-center rounded-xl border px-4 ${filter === key ? 'border-primary bg-primary' : 'border-border bg-surface'}`}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: filter === key }}
            onPress={() => setFilter(key)}
          >
            <Text variant="label" tone={filter === key ? 'onPrimary' : 'default'}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text variant="caption" tone="muted">
        {games.length} of {GAME_GUIDES.length} games
      </Text>
      {games.length === 0 ? (
        <Card className="gap-2">
          <Text variant="heading">No games found</Text>
          <Text tone="muted">Try a different name or category.</Text>
        </Card>
      ) : (
        games.map((game) => (
          <Pressable
            key={game.id}
            accessibilityRole="button"
            accessibilityLabel={`Learn ${game.title} rules`}
            onPress={() =>
              router.push({ pathname: '/games/[gameId]', params: { gameId: game.id } })
            }
            className="min-h-touch rounded-2xl border border-border bg-surface p-4 active:opacity-80"
          >
            <View className="gap-2">
              <View className="flex-row items-start justify-between gap-2">
                <Text variant="heading" className="flex-1">
                  {game.title}
                </Text>
                <Text variant="caption" tone="primary">
                  View rules ›
                </Text>
              </View>
              <Text>{game.shortDescription}</Text>
              <Text variant="caption" tone="muted">
                Players: {game.suggestedPlayers} ·{' '}
                {game.category === 'side'
                  ? 'Side game'
                  : game.category === 'team'
                    ? 'Team game'
                    : 'Individual'}
              </Text>
              <Text variant="caption" tone="muted">
                {game.calculationMode === 'automatic-from-strokes'
                  ? 'Uses normal hole scores'
                  : 'Additional game rules or events required'}
              </Text>
            </View>
          </Pressable>
        ))
      )}
      <Card className="gap-2">
        <Text variant="label">More games coming</Text>
        <Text variant="caption" tone="muted">
          Guides work offline. Game scoring and adding games to live rounds will be enabled as their
          engines are tested.
        </Text>
      </Card>
    </Screen>
  );
}
