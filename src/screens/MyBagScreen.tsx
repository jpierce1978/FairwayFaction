import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SavedNotice } from '@/components/round/SavedNotice';
import { ShotRow } from '@/components/round/ShotCards';
import { Button, Card, ErrorState, LoadingState, Screen, SelectRow, Text } from '@/components/ui';
import {
  clubDistances,
  CLUBS,
  clubsIn,
  MIN_SHOTS_FOR_TYPICAL,
  type ClubDistances,
  type ClubId,
} from '@/domains/rounds/clubs';
import { useSaves } from '@/hooks/useSaves';
import { shotChanges } from '@/hooks/useShots';
import type { BagShot } from '@/infrastructure/database/sqlite/repositories/shotRepository';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';

const RECENT_SHOTS = 10;

/** How far the golfer really hits each club, from the shots they tracked, and which clubs they carry. */
export function MyBagScreen() {
  const { shots } = useServices();
  const { session } = useAuth();
  const userId = session?.user.id;
  const saves = useSaves();
  const [loaded, setLoaded] = useState<{ shots: BagShot[]; bag: ClubId[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [openClub, setOpenClub] = useState<ClubId | null>(null);
  const [choosing, setChoosing] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      setLoaded({ shots: await shots.forUser(userId), bag: await shots.bag(userId) });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [shots, userId]);
  useFocusEffect(useCallback(() => void load(), [load]));

  if (failed) {
    return (
      <Screen topInset={false}>
        <ErrorState
          title="Couldn't open your bag"
          message="Your shots are safe on this phone. Please try again."
          onRetry={() => void load()}
        />
      </Screen>
    );
  }
  if (!loaded || !userId) {
    return (
      <Screen scroll={false} topInset={false}>
        <LoadingState label="Opening your bag…" />
      </Screen>
    );
  }

  const { bag } = loaded;
  const toggle = (club: (typeof CLUBS)[number]) => {
    const next = bag.includes(club.id) ? bag.filter((id) => id !== club.id) : [...bag, club.id];
    saves.run(async () => {
      await shots.saveBag(userId, next);
      return {
        text: `${club.name} ${next.length > bag.length ? 'added' : 'taken out'}`,
        undo: () => shots.saveBag(userId, bag),
      };
    }, load);
  };

  return (
    <Screen topInset={false}>
      <Text tone="muted">
        From shots you track on the GPS tab during a round. Distances run in a straight line from
        where you hit to where the ball stopped, so they include roll.
      </Text>
      <SavedNotice saves={saves} />
      <Card className="gap-1">
        {clubDistances(loaded.shots, bag).map((distances) => (
          <ClubRow
            key={distances.club.id}
            distances={distances}
            open={openClub === distances.club.id}
            onToggle={() =>
              setOpenClub((was) => (was === distances.club.id ? null : distances.club.id))
            }
          >
            {loaded.shots
              .filter((s) => s.shot.club === distances.club.id)
              .slice(0, RECENT_SHOTS)
              .map((saved) => (
                <ShotRow
                  key={saved.shot.id}
                  saved={saved}
                  title={`${saved.courseName}, hole ${saved.holeNumber}`}
                  detail={new Date(saved.shot.savedAtMs).toLocaleDateString()}
                  bag={clubsIn([...bag, distances.club.id])}
                  corrections={shotChanges(shots, saves, load)}
                />
              ))}
          </ClubRow>
        ))}
      </Card>
      <Button
        label={choosing ? 'Done' : 'Choose My Clubs'}
        variant="secondary"
        onPress={() => setChoosing((was) => !was)}
      />
      {choosing
        ? CLUBS.map((club) => (
            <SelectRow
              key={club.id}
              title={club.name}
              selected={bag.includes(club.id)}
              choose="many"
              onPress={() => toggle(club)}
            />
          ))
        : null}
    </Screen>
  );
}

function describe({ shots, typical, shortest, longest }: ClubDistances): string {
  if (shots === 0) return 'No shots yet';
  const count = `${shots} ${shots === 1 ? 'shot' : 'shots'}`;
  const range = shortest === longest ? `${longest} yd` : `${shortest} to ${longest} yd`;
  return typical === null
    ? `${count}, ${range}. Typical distance after ${MIN_SHOTS_FOR_TYPICAL}`
    : `${count}, ${range}`;
}

function ClubRow({
  distances,
  open,
  onToggle,
  children,
}: {
  distances: ClubDistances;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode[];
}) {
  const { club, typical } = distances;
  const detail = describe(distances);
  return (
    <View className="gap-1 border-b border-border py-1">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${club.name}, ${typical === null ? '' : `typically ${typical} yards, `}${detail}`}
        accessibilityState={{ expanded: open, disabled: children.length === 0 }}
        disabled={children.length === 0}
        onPress={onToggle}
        className="min-h-touch flex-row items-center justify-between gap-2 active:opacity-80"
      >
        <View className="flex-1">
          <Text variant="label">{club.name}</Text>
          <Text variant="caption" tone="muted">
            {detail}
          </Text>
        </View>
        <Text variant="title">{typical ?? '–'}</Text>
      </Pressable>
      {open ? <View className="gap-1 pl-3">{children}</View> : null}
    </View>
  );
}
