import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Card, Text } from '@/components/ui';
import { clubName, type Club, type SavedShot } from '@/domains/rounds/clubs';
import type { ShotFailure, ShotMeasurement, ShotResult } from '@/domains/rounds/shotTracking';

/** One tap picks a club. Always in bag order, so a club stays where the golfer last found it. */
export function ClubGrid({
  bag,
  selected,
  action,
  onPick,
}: {
  bag: readonly Club[];
  selected?: string;
  /** Read out before the club, e.g. "Save as". */
  action: string;
  onPick: (club: Club) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {bag.map((club) => {
        const on = club.id === selected;
        return (
          <Pressable
            key={club.id}
            accessibilityRole="button"
            accessibilityLabel={`${action} ${club.name}`}
            accessibilityState={{ selected: on }}
            onPress={() => onPick(club)}
            className={`min-h-touch basis-[22%] items-center justify-center rounded-xl border-2 active:opacity-80 ${on ? 'border-content bg-primary' : 'border-border bg-surface'}`}
          >
            <Text variant="label" tone={on ? 'onPrimary' : 'default'} maxFontSizeMultiplier={1.3}>
              {club.short}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const WAITING: Partial<Record<ShotFailure, string>> = {
  'uncertain-distance': 'Go to your ball. The distance shows once you are clear of where you hit.',
  imprecise: 'Waiting for a better GPS signal. Your starting spot is saved.',
  'unknown-accuracy': 'Waiting for a better GPS signal. Your starting spot is saved.',
  stale: 'Waiting for a new position. Your starting spot is saved.',
};

/** From the tee or the last lie to wherever the golfer is now. */
export function ShotInPlayCard({
  result,
  startedOn,
  isThisHole,
  bag,
  onPick,
  onGoToHole,
  onCancel,
}: {
  /** Null while there is no position. */
  result: ShotResult<ShotMeasurement> | null;
  startedOn: number;
  isThisHole: boolean;
  bag: readonly Club[];
  onPick: (club: Club) => void;
  onGoToHole: () => void;
  onCancel: () => void;
}) {
  if (!isThisHole) {
    return (
      <Card className="gap-2">
        <Text variant="heading">You started a shot on hole {startedOn}</Text>
        <Button label={`Back to Hole ${startedOn}`} onPress={onGoToHole} />
        <Button label="Cancel Shot" variant="ghost" onPress={onCancel} />
      </Card>
    );
  }
  const yards = result?.ok ? Math.round(result.value.distanceYards) : null;
  return (
    <Card className="gap-2">
      <View className="flex-row items-center justify-between">
        <Text variant="label" tone="muted">
          YOUR SHOT
        </Text>
        <Button label="Cancel Shot" variant="ghost" onPress={onCancel} />
      </View>
      {yards === null ? (
        <Text>
          {(result && !result.ok && WAITING[result.reason]) ??
            'Waiting for your position. Your starting spot is saved.'}
        </Text>
      ) : (
        <>
          <Text variant="title" accessibilityLabel={`${yards} yards so far`}>
            {yards} yards
          </Text>
          <Text tone="muted">At your ball? Tap the club you hit to save it.</Text>
          <ClubGrid bag={bag} action="Save as" onPick={onPick} />
        </>
      )}
    </Card>
  );
}

export interface ShotCorrections {
  changeClub: (shot: SavedShot, club: Club) => void;
  setCounts: (shot: SavedShot, counts: boolean) => void;
  remove: (shot: SavedShot) => void;
}

/** A saved shot. Tapping it opens its corrections. */
export function ShotRow({
  saved,
  title,
  detail,
  bag,
  corrections,
}: {
  saved: SavedShot;
  title: string;
  detail?: string;
  bag: readonly Club[];
  corrections: ShotCorrections;
}) {
  const [open, setOpen] = useState(false);
  const yards = Math.round(saved.shot.distanceYards);
  const note = [detail, saved.counts ? null : 'Left out of club distances']
    .filter(Boolean)
    .join(' • ');
  const done = (change: () => void) => () => {
    setOpen(false);
    change();
  };
  return (
    <View className="gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${yards} yards${note ? `, ${note}` : ''}. Change`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((was) => !was)}
        className="min-h-touch flex-row items-center justify-between gap-2 active:opacity-80"
      >
        <View className="flex-1">
          <Text variant="label">{title}</Text>
          {note ? (
            <Text variant="caption" tone="muted">
              {note}
            </Text>
          ) : null}
        </View>
        <Text variant="heading">{yards} yd</Text>
      </Pressable>
      {open ? (
        <View className="gap-2">
          <ClubGrid
            bag={bag}
            selected={saved.shot.club}
            action="Change to"
            onPick={(club) => done(() => corrections.changeClub(saved, club))()}
          />
          <Button
            label={saved.counts ? 'Mishit or Penalty: Leave Out' : 'Count This Shot'}
            variant="secondary"
            onPress={done(() => corrections.setCounts(saved, !saved.counts))}
          />
          <Button
            label="Delete Shot"
            variant="ghost"
            onPress={done(() => corrections.remove(saved))}
          />
        </View>
      ) : null}
    </View>
  );
}

export function HoleShotsCard({
  shots,
  bag,
  corrections,
}: {
  shots: readonly SavedShot[];
  bag: readonly Club[];
  corrections: ShotCorrections;
}) {
  return (
    <Card className="gap-1">
      <Text variant="label" tone="muted">
        YOUR SHOTS ON THIS HOLE
      </Text>
      {shots.map((saved, i) => (
        <ShotRow
          key={saved.shot.id}
          saved={saved}
          title={`${i + 1}. ${clubName(saved.shot.club)}`}
          bag={bag}
          corrections={corrections}
        />
      ))}
    </Card>
  );
}
