import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Screen, Text } from '@/components/ui';
import { describeCourse } from '@/domains/courses/setup';
import {
  GROUP_SIZE,
  groupsOf,
  needsTeams,
  teamsOf,
  type Buckets,
  type RoundSetup,
} from '@/domains/rounds/setup';
import { PARS_NEEDED } from '@/games/core/competitions';
import { useThemeColors } from '@/hooks/useThemeColors';
import type { StartRoundReady } from '@/providers/StartRoundProvider';
import { StartRoundGate } from './StartRoundGate';

/** One summary with everything editable, and one button to start (UX_SPEC §13 and §14). */
export function StartRoundScreen() {
  return <StartRoundGate>{(state) => <Summary state={state} />}</StartRoundGate>;
}

function describeBuckets(setup: RoundSetup, buckets: Buckets, label: string): string {
  const names = new Map(setup.players.map((p) => [p.key, p.name] as const));
  return buckets
    .map((keys, i) => `${label} ${i + 1}: ${keys.map((k) => names.get(k)).join(', ')}`)
    .join('\n');
}

function Summary({ state }: { state: StartRoundReady }) {
  const router = useRouter();
  const { setup, games, registry, issues, isRepeat, startedFrom, factions } = state;
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      const roundId = await state.start();
      router.replace(`/round/${roundId}/score`);
    } catch {
      setStartError(
        "The round didn't start, and nothing was saved. Your choices are still here. Please try again.",
      );
      setStarting(false);
    }
  };

  const parsNeeded = issues.some((issue) => issue.code === PARS_NEEDED);
  const names = setup.players.map((p) => p.name).join(', ');
  const gameNames = setup.games
    .map(({ key }) => games.find((g) => g.module.key === key)?.module.name)
    .filter(Boolean)
    .join(', ');

  return (
    <Screen>
      <View className="flex-row items-center justify-between gap-2">
        <Text variant="title" accessibilityRole="header" className="flex-1">
          Start Round
        </Text>
        <Button
          label="Cancel"
          variant="ghost"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/play'))}
        />
      </View>
      {isRepeat ? <Text tone="muted">Same as last time. Anything different today?</Text> : null}
      {startedFrom ? (
        <Text tone="muted">{`${startedFrom.faction.name}. Anything different today?`}</Text>
      ) : null}
      <Button
        label="Tell Bogey"
        accessibilityHint="Pick players and teams by voice"
        variant="secondary"
        onPress={() => router.push('/start-round/bogey')}
      />
      <View className="gap-2">
        {factions.length > 0 ? (
          <SetupRow
            label="Counts for"
            value={
              factions.find((f) => f.faction.id === setup.factionId)?.faction.name ?? 'No group'
            }
            onPress={() => router.push('/start-round/faction')}
          />
        ) : null}
        <SetupRow
          label="Course"
          value={setup.course?.course.name ?? 'Choose a course'}
          detail={setup.course ? describeCourse(setup.course) : undefined}
          onPress={() => router.push('/start-round/course')}
        />
        {setup.course?.holes.some((hole) => hole.parIsGuess) ? (
          <SetupRow
            label="Pars"
            value={parsNeeded ? 'Needed for this game' : 'Not set'}
            detail={parsNeeded ? undefined : 'Optional. Add them now, while playing, or later.'}
            onPress={() => router.push('/start-round/pars')}
          />
        ) : null}
        <SetupRow
          label="Players"
          value={setup.players.length === 1 ? '1 player' : `${setup.players.length} players`}
          detail={names || 'Nobody selected'}
          onPress={() => router.push('/start-round/players')}
        />
        {setup.players.length > GROUP_SIZE || groupsOf(setup).length > 1 ? (
          <SetupRow
            label="Playing groups"
            value={`${groupsOf(setup).length} groups`}
            detail={describeBuckets(setup, groupsOf(setup), 'Group')}
            onPress={() => router.push('/start-round/groups')}
          />
        ) : null}
        <SetupRow
          label="Games"
          value={gameNames || 'No game, just scores'}
          detail="Gross scores"
          onPress={() => router.push('/start-round/games')}
        />
        {needsTeams(setup, registry) ? (
          <SetupRow
            label="Teams"
            value={`${teamsOf(setup).length} teams`}
            detail={describeBuckets(setup, teamsOf(setup), 'Team')}
            onPress={() => router.push('/start-round/teams')}
          />
        ) : null}
      </View>
      {issues.map((issue) => (
        <Text key={`${issue.code}:${issue.path}`} tone="muted" accessibilityLiveRegion="polite">
          • {issue.message}
        </Text>
      ))}
      {startError ? (
        <Text tone="danger" accessibilityRole="alert">
          {startError}
        </Text>
      ) : null}
      <Button
        label="Start Round"
        disabled={issues.length > 0}
        loading={starting}
        onPress={() => void start()}
      />
      <Text variant="caption" tone="muted" className="text-center">
        Works without a signal. The round is saved on this phone.
      </Text>
    </Screen>
  );
}

function SetupRow({
  label,
  value,
  detail,
  onPress,
}: {
  label: string;
  value: string;
  detail?: string;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}${detail ? `. ${detail}` : ''}. Change`}
      onPress={onPress}
      className="min-h-touch flex-row items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-3 active:opacity-80"
    >
      <View className="flex-1">
        <Text variant="caption" tone="muted">
          {label}
        </Text>
        <Text variant="label">{value}</Text>
        {detail ? (
          <Text variant="caption" tone="muted">
            {detail}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={22} color={colors.contentMuted} />
    </Pressable>
  );
}
