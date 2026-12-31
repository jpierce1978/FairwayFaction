import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Screen,
  StatusPill,
  Text,
} from '@/components/ui';
import {
  otherScores,
  scoreName,
  type HoleOption,
  type PlayerEntry,
  type ScoreEntryViewModel,
  type ScoringGroup,
} from '@/domains/scoring/entry';
import type { GameStatusLine } from '@/domains/games/status';
import { useScoreEntry, type ScoreEntryReady } from '@/hooks/useScoreEntry';
import { useThemeColors } from '@/hooks/useThemeColors';
import { asId, type HoleId, type RoundId, type RoundPlayerId } from '@/types/ids';

/** Large type still fits five buttons across a phone; labels elsewhere scale freely. */
const BUTTON_FONT_SCALE = 1.4;

/** Live Score (UX_SPEC §19, SCREEN_CONTRACTS §9). Back and the Round tab both lead out to Home. */
export function ScoreScreen() {
  const { roundId } = useLocalSearchParams<{ roundId: string }>();
  return <LiveScore key={roundId} roundId={asId<'RoundId'>(roundId) as RoundId} />;
}

function LiveScore({ roundId }: { roundId: RoundId }) {
  const router = useRouter();
  const state = useScoreEntry(roundId);
  const goHome = () => router.replace('/');

  // Round Check links to the hole and player that need a score. Used once, then forgotten.
  const { player, hole } = useLocalSearchParams<{ player?: string; hole?: string }>();
  const openPlayerHole = state.status === 'ready' ? state.openPlayerHole : null;
  useEffect(() => {
    if (!openPlayerHole || !player || !hole) return;
    openPlayerHole(asId<'RoundPlayerId'>(player), asId<'HoleId'>(hole));
    router.setParams({ player: undefined, hole: undefined });
  }, [hole, openPlayerHole, player, router]);

  switch (state.status) {
    case 'loading':
      return (
        <Screen scroll={false}>
          <LoadingState label="Opening your scorecard…" />
        </Screen>
      );
    case 'error':
      return (
        <Screen>
          <ErrorState
            title="Couldn't open this round"
            message="Scores you already entered are safe on this phone. Please try again."
            onRetry={state.retry}
          />
        </Screen>
      );
    case 'notFound':
      return (
        <Screen>
          <EmptyState
            title="This round isn't on this phone."
            message="Go back Home and open the round from there."
            actionLabel="Go Home"
            onAction={goHome}
          />
        </Screen>
      );
    case 'empty':
      return (
        <Screen>
          <EmptyState
            title="Not ready to score yet."
            message="This round needs at least one player and a course with its holes set up."
            actionLabel="Go Home"
            onAction={goHome}
          />
        </Screen>
      );
    case 'ready':
      return (
        <Scorecard
          state={state}
          onOpenGames={() => router.navigate(`/round/${roundId}/games`)}
          onFinish={() => router.push(`/round-check/${roundId}`)}
        />
      );
  }
}

function Scorecard({
  state,
  onOpenGames,
  onFinish,
}: {
  state: ScoreEntryReady;
  onOpenGames: () => void;
  onFinish: () => void;
}) {
  const { entry } = state;
  const [choosingHole, setChoosingHole] = useState(false);
  const [moreFor, setMoreFor] = useState<RoundPlayerId | null>(null);

  const goToHole = (id: HoleId) => {
    setChoosingHole(false);
    setMoreFor(null);
    state.goToHole(id);
  };

  return (
    <Screen scroll={false} gutters={false}>
      <HoleHeader
        entry={entry}
        choosingHole={choosingHole}
        onToggleHoles={() => setChoosingHole((open) => !open)}
        onGoToHole={goToHole}
      />
      <ScrollView className="flex-1" contentContainerClassName="gap-3 px-4 py-3">
        {state.isPractice ? <StatusPill label="Practice round (sample data)" /> : null}
        {state.groups.length > 1 ? (
          <GroupSwitcher
            groups={state.groups}
            selected={state.groupKey}
            onSelect={(key) => {
              setMoreFor(null);
              state.selectGroup(key);
            }}
          />
        ) : null}
        {entry.readOnlyReason ? <Text tone="muted">{entry.readOnlyReason}</Text> : null}
        {entry.players.map((player) => (
          <PlayerCard
            key={player.id}
            player={player}
            par={entry.hole.par}
            likely={entry.likelyScores}
            moreOpen={moreFor === player.id}
            onToggleMore={() => setMoreFor((open) => (open === player.id ? null : player.id))}
            onScore={(gross) => {
              setMoreFor(null);
              state.recordScore(player.id, gross);
            }}
            onClear={() => {
              setMoreFor(null);
              state.clearScore(player.id);
            }}
          />
        ))}
        {state.games.length > 0 ? <GameStrip games={state.games} onPress={onOpenGames} /> : null}
      </ScrollView>
      <Footer state={state} onNext={() => goToHole(entry.next.id)} onFinish={onFinish} />
    </Screen>
  );
}

function HoleHeader({
  entry,
  choosingHole,
  onToggleHoles,
  onGoToHole,
}: {
  entry: ScoreEntryViewModel;
  choosingHole: boolean;
  onToggleHoles: () => void;
  onGoToHole: (id: HoleId) => void;
}) {
  const colors = useThemeColors();
  const { hole, handicapIndex, teeLabel, previous, next } = entry;
  const facts = [`Par ${hole.par}`, handicapIndex === null ? null : `HCP ${handicapIndex}`]
    .filter(Boolean)
    .join(' • ');
  return (
    <View className="border-b border-border bg-surface px-2 py-2">
      <View className="flex-row items-center justify-between">
        <HoleStep direction="back" to={previous} onPress={() => onGoToHole(previous.id)} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Hole ${hole.holeNumber}, ${facts}. Choose another hole`}
          accessibilityState={{ expanded: choosingHole }}
          onPress={onToggleHoles}
          className="min-h-touch flex-1 items-center justify-center active:opacity-80"
        >
          <View className="flex-row items-center gap-1">
            <Text variant="title">Hole {hole.holeNumber}</Text>
            <Ionicons
              name={choosingHole ? 'chevron-up' : 'chevron-down'}
              size={20}
              color={colors.contentMuted}
            />
          </View>
          <Text variant="label">{facts}</Text>
          {teeLabel ? (
            <Text variant="caption" tone="muted">
              {teeLabel}
            </Text>
          ) : null}
        </Pressable>
        <HoleStep direction="forward" to={next} onPress={() => onGoToHole(next.id)} />
      </View>
      {choosingHole ? (
        <Grid>
          {entry.holes.map((h) => (
            <Choice
              key={h.id}
              inGrid
              label={`${h.holeNumber}`}
              note={h.complete ? '✓' : undefined}
              accessibilityLabel={`Hole ${h.holeNumber}, ${h.complete ? 'complete' : 'not finished'}`}
              selected={h.id === hole.id}
              onPress={() => onGoToHole(h.id)}
            />
          ))}
        </Grid>
      ) : null}
    </View>
  );
}

function HoleStep({
  direction,
  to,
  onPress,
}: {
  direction: 'back' | 'forward';
  to: HoleOption;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  const back = direction === 'back';
  const icon = (
    <Ionicons name={back ? 'chevron-back' : 'chevron-forward'} size={24} color={colors.primary} />
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Go ${direction} to hole ${to.holeNumber}`}
      onPress={onPress}
      className="min-h-touch min-w-touch flex-row items-center justify-center active:opacity-80"
    >
      {back ? icon : null}
      <Text variant="heading" tone="primary">
        {to.holeNumber}
      </Text>
      {back ? null : icon}
    </Pressable>
  );
}

function GroupSwitcher({
  groups,
  selected,
  onSelect,
}: {
  groups: ScoringGroup[];
  selected: string;
  onSelect: (key: string) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {groups.map((group) => (
        <Button
          key={group.key}
          label={group.label}
          variant={group.key === selected ? 'primary' : 'secondary'}
          accessibilityState={{ selected: group.key === selected }}
          onPress={() => onSelect(group.key)}
        />
      ))}
    </View>
  );
}

function PlayerCard({
  player,
  par,
  likely,
  moreOpen,
  onToggleMore,
  onScore,
  onClear,
}: {
  player: PlayerEntry;
  par: number;
  likely: number[];
  moreOpen: boolean;
  onToggleMore: () => void;
  onScore: (gross: number) => void;
  onClear: () => void;
}) {
  const { gross } = player;
  const unusual = gross !== null && !likely.includes(gross) ? gross : null;
  const option = (score: number, inGrid = false) => (
    <Choice
      key={score}
      inGrid={inGrid}
      label={`${score}`}
      accessibilityLabel={`${player.name}, ${score}, ${scoreName(score, par)}`}
      selected={gross === score}
      onPress={() => onScore(score)}
    />
  );
  return (
    <Card className="gap-2">
      <View className="flex-row items-end justify-between gap-2">
        <View className="flex-1">
          <Text variant="heading" numberOfLines={1}>
            {player.name}
          </Text>
          {player.teeLabel ? (
            <Text variant="caption" tone="muted">
              {player.teeLabel}
            </Text>
          ) : null}
        </View>
        <View className="items-end">
          {gross !== null ? (
            <Text variant="label">
              {gross} • {player.scoreName}
            </Text>
          ) : null}
          <Text variant="caption" tone="muted">
            {player.progress}
          </Text>
        </View>
      </View>
      {player.canScore ? (
        <View className="flex-row gap-2">
          {likely.map((score) => option(score))}
          <Choice
            label={unusual === null ? '+' : `${unusual}`}
            accessibilityLabel={
              unusual === null
                ? `${player.name}, other scores`
                : `${player.name}, ${unusual} entered. Other scores`
            }
            selected={unusual !== null}
            expanded={moreOpen}
            onPress={onToggleMore}
          />
        </View>
      ) : gross === null ? (
        <Text tone="muted">No score on this hole</Text>
      ) : null}
      {player.canScore && moreOpen ? (
        <OtherScores
          par={par}
          option={(score) => option(score, true)}
          onClear={gross === null ? undefined : onClear}
        />
      ) : null}
    </Card>
  );
}

/** Behind "+". Mounted only while open, so it always starts with the shorter list. */
function OtherScores({
  par,
  option,
  onClear,
}: {
  par: number;
  option: (score: number) => ReactNode;
  onClear?: () => void;
}) {
  const [includeHigh, setIncludeHigh] = useState(false);
  return (
    <View className="gap-2">
      <Grid>{otherScores(par, includeHigh).map(option)}</Grid>
      <View className="flex-row flex-wrap gap-2">
        {includeHigh ? null : (
          <Button label="Higher" variant="ghost" onPress={() => setIncludeHigh(true)} />
        )}
        {onClear ? <Button label="Clear Score" variant="ghost" onPress={onClear} /> : null}
      </View>
    </View>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <View className="flex-row flex-wrap gap-2 py-2">{children}</View>;
}

/** A big number button. The selected one is filled, outlined and announced, never color alone. */
function Choice({
  label,
  note,
  accessibilityLabel,
  selected,
  expanded,
  inGrid = false,
  onPress,
}: {
  label: string;
  note?: string;
  accessibilityLabel: string;
  selected: boolean;
  expanded?: boolean;
  /** Five to a row and all one width, instead of sharing a single row. */
  inGrid?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected, expanded }}
      onPress={onPress}
      className={`min-h-touch ${inGrid ? 'basis-[17%]' : 'flex-1'} flex-row items-center justify-center rounded-xl border-2 active:opacity-80 ${selected ? 'border-content bg-primary' : 'border-border bg-surface'}`}
    >
      <Text
        variant="heading"
        tone={selected ? 'onPrimary' : 'default'}
        maxFontSizeMultiplier={BUTTON_FONT_SCALE}
      >
        {label}
      </Text>
      {note ? (
        <Text variant="caption" tone={selected ? 'onPrimary' : 'muted'}>
          {note}
        </Text>
      ) : null}
    </Pressable>
  );
}

function GameStrip({ games, onPress }: { games: GameStatusLine[]; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Game status. ${games.map((g) => `${g.name}: ${g.status}`).join('. ')}. Open Games`}
      onPress={onPress}
      className="min-h-touch gap-1 rounded-2xl border border-border bg-surface p-3 active:opacity-80"
    >
      <Text variant="label" tone="muted">
        GAME STATUS
      </Text>
      {games.map((game) => (
        <View key={game.id} className="flex-row flex-wrap justify-between gap-x-3">
          <Text variant="label">{game.name}</Text>
          <Text>{game.status}</Text>
        </View>
      ))}
    </Pressable>
  );
}

function Footer({
  state,
  onNext,
  onFinish,
}: {
  state: ScoreEntryReady;
  onNext: () => void;
  onFinish: () => void;
}) {
  const { entry } = state;
  const progress = entry.roundComplete
    ? 'All holes scored'
    : entry.holeComplete
      ? 'Hole complete'
      : null;
  return (
    <View className="gap-2 border-t border-border bg-surface px-4 py-2">
      {state.saveError ? (
        <Text tone="danger" accessibilityRole="alert">
          {state.saveError}
        </Text>
      ) : null}
      {state.lastSaved ? (
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-1" accessibilityLiveRegion="polite">
            <Text variant="label">{state.lastSaved}</Text>
            <Text variant="caption" tone="muted">
              Saved on this phone
            </Text>
          </View>
          {state.canUndo ? <Button label="Undo" variant="ghost" onPress={state.undo} /> : null}
        </View>
      ) : null}
      {progress || state.isOffline ? (
        <View className="flex-row flex-wrap gap-2">
          {progress ? <StatusPill label={progress} tone="success" /> : null}
          {state.isOffline ? <StatusPill label="Offline • Scores saved" tone="warning" /> : null}
        </View>
      ) : null}
      {state.readyToFinish ? <Button label="Finish Round" onPress={onFinish} /> : null}
      <Button
        label={`Next Hole (${entry.next.holeNumber})`}
        variant={entry.holeComplete && !state.readyToFinish ? 'primary' : 'secondary'}
        onPress={onNext}
      />
    </View>
  );
}
