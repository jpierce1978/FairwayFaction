import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { HoleStep } from '@/components/round/HoleStep';
import { SavedNotice } from '@/components/round/SavedNotice';
import { HoleShotsCard, ShotInPlayCard } from '@/components/round/ShotCards';
import { Button, Card, Screen, StatusPill, Text } from '@/components/ui';
import type { LocationFix } from '@/domains/courses/gps';
import {
  GREEN_KINDS,
  measureHole,
  POINT_NAMES,
  readSignal,
  type CoursePoint,
  type GreenDistance,
  type PointKind,
  type Signal,
} from '@/domains/courses/holeDistances';
import {
  MAP_ATTRIBUTION,
  MAP_LICENSE_URL,
  mappedCourseNear,
  NO_MAP,
} from '@/domains/courses/mappedGreens';
import type { Hole } from '@/domains/courses/types';
import { defaultGroup, resumeHole, scoringGroups, sortedHoles } from '@/domains/scoring/entry';
import { isPracticeRound } from '@/dev/practiceRound';
import { isRoundOpenForScoring } from '@/domains/scoring/access';
import { useCoursePoints } from '@/hooks/useCoursePoints';
import { useSaves } from '@/hooks/useSaves';
import { useShots } from '@/hooks/useShots';
import { useLiveLocation, type LiveLocation } from '@/hooks/useLiveLocation';
import type { RoundContext } from '@/games/core/types';
import { useAuth } from '@/providers/AuthProvider';
import { useRoundId, useSelectedHole } from '@/providers/RoundIdProvider';
import { asId, type HoleId } from '@/types/ids';
import { RoundGate } from './finish-round/RoundGate';

/** Distances for the hole being played (UX_SPEC §27, SCREEN_CONTRACTS §13). Scoring never depends on it. */
export function GpsScreen() {
  const roundId = useRoundId();
  return (
    <RoundGate key={roundId} roundId={roundId}>
      {({ context }) => <RoundGps context={context} />}
    </RoundGate>
  );
}

function RoundGps({ context }: { context: RoundContext }) {
  const { session } = useAuth();
  const { holeId, selectHole } = useSelectedHole();
  const holes = sortedHoles(context);
  const scorer = { userId: asId<'UserId'>(session?.user.id ?? ''), factionRole: null };
  const openAt =
    holeId ?? resumeHole(context, defaultGroup(scoringGroups(context, scorer))?.players ?? []);
  const index = holes.findIndex((h) => h.id === openAt);
  const hole = holes[index];
  if (!hole) {
    return (
      <Screen>
        <Text variant="title">GPS</Text>
        <Text tone="muted">This course has no holes set up, so there is nothing to measure.</Text>
      </Screen>
    );
  }
  const step = (by: number) => holes[(index + by + holes.length) % holes.length]!;
  return (
    <HoleGps
      context={context}
      hole={hole}
      previous={step(-1)}
      next={step(1)}
      onGoToHole={selectHole}
    />
  );
}

function HoleGps({
  context,
  hole,
  previous,
  next,
  onGoToHole,
}: {
  context: RoundContext;
  hole: Hole;
  previous: Hole;
  next: Hole;
  onGoToHole: (id: HoleId) => void;
}) {
  const router = useRouter();
  const { course } = context;
  const { session } = useAuth();
  const userId = session?.user.id;
  const player = context.players.find((p) => p.userId === userId && p.status === 'ACTIVE');
  // Only the golfer's own shots, and only while the round is really being played.
  const me =
    userId && player && isRoundOpenForScoring(context.round) && !isPracticeRound(context.round.id)
      ? { userId, roundId: context.round.id, playerId: player.id }
      : null;
  const saves = useSaves();
  const points = useCoursePoints(course, saves);
  const shots = useShots(me, saves);
  const { live, now, turnOn, retry } = useLiveLocation();
  const [marking, setMarking] = useState(false);

  const fix = live.status === 'on' ? live.fix : null;
  const signal = readSignal(fix, now);
  const marked = points.marked.filter((p) => p.holeId === hole.id);
  const distances = measureHole(signal, marked, points.mapped?.greens[hole.holeNumber - 1] ?? null);
  const usesMap = GREEN_KINDS.some((kind) => distances.green[kind].source === 'MAP');
  const { inPlay } = shots;
  const shotHole = context.holes.find((h) => h.id === inPlay?.context.holeId);
  const holeShots = shots.saved.filter((s) => s.shot.context.holeId === hole.id);
  const nearby = signal.at && !points.mapped ? mappedCourseNear(course, signal.at) : null;

  return (
    <Screen scroll={false} gutters={false}>
      <View className="flex-row items-center justify-between border-b border-border bg-surface px-2 py-2">
        <HoleStep direction="back" to={previous} onPress={() => onGoToHole(previous.id)} />
        <View className="flex-1 items-center">
          <Text variant="title" accessibilityRole="header">
            Hole {hole.holeNumber}
          </Text>
          <Text variant="label">{hole.parIsGuess ? 'Par not set' : `Par ${hole.par}`}</Text>
        </View>
        <HoleStep direction="forward" to={next} onPress={() => onGoToHole(next.id)} />
      </View>

      <ScrollView className="flex-1" contentContainerClassName="gap-3 px-4 py-3">
        <LocationStatus live={live} signal={signal} onTurnOn={turnOn} onRetry={retry} />

        {points.status === 'error' ? (
          <Card className="gap-2">
            <Text accessibilityRole="alert" tone="danger">
              {"Couldn't open the points saved for this course. Your scores are safe."}
            </Text>
            <Button label="Try Again" variant="secondary" onPress={points.reload} />
          </Card>
        ) : null}

        {/* First, so the clubs are in reach without scrolling. */}
        {inPlay && shotHole ? (
          <ShotInPlayCard
            result={fix && shots.measure(hole.id, fix, now)}
            startedOn={shotHole.holeNumber}
            isThisHole={shotHole.id === hole.id}
            bag={shots.bag}
            onPick={(club) => {
              if (fix) shots.finish(hole.id, fix, club, now);
            }}
            onGoToHole={() => onGoToHole(shotHole.id)}
            onCancel={shots.cancel}
          />
        ) : null}
        {distances.hasPoints ? <GreenCard green={distances.green} /> : null}
        {distances.isAway ? (
          <Text tone="muted">
            {
              "You're too far from this hole to measure. Distances appear when you're at the course."
            }
          </Text>
        ) : null}
        {distances.others.length > 0 ? (
          <Card className="gap-2">
            {distances.others.map((point) => (
              <View
                key={point.id}
                accessible
                accessibilityLabel={spoken(point.name, point.yards)}
                className="flex-row items-center justify-between"
              >
                <Text variant="heading">{point.name}</Text>
                <Text variant="title">{point.yards ?? '–'}</Text>
              </View>
            ))}
          </Card>
        ) : null}

        {holeShots.length > 0 ? (
          <HoleShotsCard shots={holeShots} bag={shots.bag} corrections={shots} />
        ) : null}

        {nearby ? (
          <Card className="gap-3">
            <Text variant="heading">Are you at {nearby.name}?</Text>
            <Text>Its greens are already mapped, so distances can start right away.</Text>
            <Button label="Use Mapped Greens" onPress={() => points.chooseMap(nearby.key)} />
          </Card>
        ) : null}

        {points.status === 'ready' && !distances.hasPoints && !nearby ? (
          <Card className="gap-2">
            <Text variant="heading">No green points for this hole yet</Text>
            <Text tone="muted">
              When you reach the green, mark it here. It is saved on this phone, so next time you
              play this course the distance is ready.
            </Text>
          </Card>
        ) : null}

        {live.status === 'on' ? (
          <MarkCard
            open={marking}
            onToggle={() => setMarking((open) => !open)}
            signal={signal}
            fix={fix}
            hole={hole}
            marked={marked}
            points={points}
          />
        ) : null}

        {usesMap ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Green points ${MAP_ATTRIBUTION}. Open the map license`}
            onPress={() => void Linking.openURL(MAP_LICENSE_URL).catch(() => undefined)}
            className="min-h-touch justify-center active:opacity-80"
          >
            <Text variant="caption" tone="muted">
              Green points: {MAP_ATTRIBUTION}. Not checked on the course yet. The pin may be
              anywhere on the green.
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View className="gap-2 border-t border-border bg-surface px-4 py-2">
        <SavedNotice saves={saves} />
        <View className="flex-row gap-2">
          {me && live.status === 'on' && shots.status === 'ready' && !shots.inPlay ? (
            <Button
              label="Track Shot"
              className="flex-1"
              disabled={signal.quality !== 'good'}
              accessibilityHint="Tap at your ball before you hit"
              onPress={() => {
                if (fix) shots.start(hole.id, fix, now);
              }}
            />
          ) : null}
          <Button
            label="Enter Score"
            className="flex-1"
            variant="secondary"
            onPress={() => {
              onGoToHole(hole.id);
              router.navigate(`/round/${context.round.id}/score`);
            }}
          />
        </View>
      </View>
    </Screen>
  );
}

const spoken = (name: string, yards: number | null) =>
  yards === null ? `${name}, no distance` : `${name}, ${yards} yards`;

/** The center is the number most golfers want, so it is by far the largest. */
function GreenCard({ green }: { green: Record<(typeof GREEN_KINDS)[number], GreenDistance> }) {
  // Three wide numbers overlap at full size on a narrow phone.
  const narrow = useWindowDimensions().width < 390;
  const [center, edge] = narrow ? [60, 32] : [76, 40];
  return (
    <Card className="gap-1">
      <Text variant="label" tone="muted" className="text-center">
        YARDS TO THE GREEN
      </Text>
      <View className="flex-row items-end justify-between">
        <GreenNumber distance={green.FRONT} label="Front" size={edge} />
        <GreenNumber distance={green.CENTER} label="Center" size={center} />
        <GreenNumber distance={green.BACK} label="Back" size={edge} />
      </View>
    </Card>
  );
}

function GreenNumber({
  distance,
  label,
  size,
}: {
  distance: GreenDistance;
  label: string;
  size: number;
}) {
  return (
    <View
      accessible
      accessibilityLabel={spoken(POINT_NAMES[distance.kind], distance.yards)}
      className="items-center"
    >
      <Text
        variant="display"
        style={{ fontSize: size, lineHeight: size * 1.15 }}
        maxFontSizeMultiplier={1.2}
      >
        {distance.yards ?? '–'}
      </Text>
      <Text variant="label">{label}</Text>
      <Text variant="caption" tone="muted">
        {distance.source === null
          ? 'Not marked'
          : distance.source === 'MARKED'
            ? 'Your mark'
            : 'Map'}
      </Text>
    </View>
  );
}

function LocationStatus({
  live,
  signal,
  onTurnOn,
  onRetry,
}: {
  live: LiveLocation;
  signal: Signal;
  onTurnOn: () => void;
  onRetry: () => void;
}) {
  const openSettings = () => void Linking.openSettings().catch(() => undefined);
  switch (live.status) {
    case 'checking':
      return <StatusPill label="Checking GPS…" />;
    case 'ask':
      return (
        <Card className="gap-3">
          <Text variant="heading">See your distances</Text>
          <Text>
            GPS runs only while this screen is open. Your position stays on this phone and is never
            shared.
          </Text>
          <Button label="Turn On GPS" onPress={onTurnOn} />
        </Card>
      );
    case 'denied':
      // A web page cannot open the phone's settings, and one inside another page may never be allowed.
      if (Platform.OS === 'web') {
        return (
          <Card className="gap-2">
            <Text variant="heading">This browser is not sharing your location</Text>
            <Text>
              Distances may only work in the app itself. You can keep scoring here without them.
            </Text>
          </Card>
        );
      }
      return (
        <Card className="gap-3">
          <Text variant="heading">Location is not allowed</Text>
          <Text>
            {"Allow location for this app in your phone's settings, then come back. You can keep "}
            scoring without it.
          </Text>
          <Button label="Open Settings" onPress={openSettings} />
        </Card>
      );
    case 'switchedOff':
      return (
        <Card className="gap-3">
          <Text variant="heading">Location is switched off</Text>
          <Text>
            {"Turn on Location Services in your phone's settings, then come back. You can keep "}
            scoring without it.
          </Text>
          <Button label="Try Again" variant="secondary" onPress={onRetry} />
        </Card>
      );
    case 'failed':
      return (
        <Card className="gap-3">
          <Text variant="heading">{"GPS isn't answering"}</Text>
          <Text>Move into the open and try again. You can keep scoring without it.</Text>
          <Button label="Try Again" variant="secondary" onPress={onRetry} />
        </Card>
      );
    case 'on':
      if (!live.precise) {
        return (
          <Card className="gap-3">
            <Text variant="heading">Your phone is sharing only a rough area</Text>
            <Text>Turn on Precise Location for this app in settings to see distances.</Text>
            <Button label="Open Settings" onPress={openSettings} />
          </Card>
        );
      }
      return (
        <StatusPill
          label={signalText(signal)}
          tone={signal.quality === 'good' ? 'success' : 'warning'}
        />
      );
  }
}

function signalText({ quality, within }: Signal): string {
  const range = within === null ? '' : ` (within ${within} yards)`;
  switch (quality) {
    case 'waiting':
      return 'Finding your position…';
    case 'stale':
      return 'Position is out of date. Waiting for a new one…';
    case 'weak':
      return `GPS signal is too weak${range}. Move into the open`;
    case 'approximate':
      return `Distances are approximate${range}`;
    case 'good':
      return `GPS is good${range}`;
  }
}

const MARK_CHOICES: PointKind[] = ['FRONT', 'CENTER', 'BACK', 'BUNKER', 'WATER', 'TARGET'];

/** Stand on it, tap what it is. Works on any course, with no map and no connection. */
function MarkCard({
  open,
  onToggle,
  signal,
  fix,
  hole,
  marked,
  points,
}: {
  open: boolean;
  onToggle: () => void;
  signal: Signal;
  fix: LocationFix | null;
  hole: Hole;
  marked: CoursePoint[];
  points: ReturnType<typeof useCoursePoints>;
}) {
  const where = `on hole ${hole.holeNumber}`;
  const accuracyMeters = fix?.horizontalAccuracyMeters ?? null;
  const canMark = signal.quality === 'good' && accuracyMeters !== null;
  if (!open) return <Button label="Mark Where I'm Standing" variant="ghost" onPress={onToggle} />;
  return (
    <Card className="gap-3">
      <Text variant="heading">Where are you standing?</Text>
      <Text tone="muted">
        {canMark
          ? `Stand on the spot, then tap what it is. It is saved for hole ${hole.holeNumber} on this phone.`
          : 'Marking needs a good GPS signal. Wait a moment in the open.'}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {MARK_CHOICES.map((kind) => (
          <Button
            key={kind}
            label={POINT_NAMES[kind]}
            variant="secondary"
            disabled={!canMark}
            onPress={() => {
              if (!signal.at || accuracyMeters === null) return;
              points.mark(
                { holeId: hole.id, kind, point: signal.at, accuracyMeters },
                `${POINT_NAMES[kind]} marked ${where}`,
              );
              onToggle();
            }}
          />
        ))}
      </View>
      {marked.length > 0 ? <Text variant="label">Marked {where}</Text> : null}
      {marked.map((point) => (
        <View key={point.id} className="flex-row items-center justify-between">
          <Text>{POINT_NAMES[point.kind]}</Text>
          <Button
            label="Remove"
            accessibilityLabel={`Remove ${POINT_NAMES[point.kind]}`}
            variant="ghost"
            onPress={() => points.remove(point, `${POINT_NAMES[point.kind]} removed ${where}`)}
          />
        </View>
      ))}
      {points.mapped ? (
        <Button
          label="Stop Using Mapped Greens"
          variant="ghost"
          onPress={() => points.chooseMap(NO_MAP)}
        />
      ) : null}
      <Button label="Close" variant="ghost" onPress={onToggle} />
    </Card>
  );
}
