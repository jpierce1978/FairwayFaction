import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { LocationFix } from '@/domains/courses/gps';
import { settleClock } from '@/domains/courses/holeDistances';
import { clubName, clubsIn, type Club, type SavedShot } from '@/domains/rounds/clubs';
import {
  beginShot,
  previewShot,
  saveShot,
  type ActiveShot,
  type ShotContext,
  type ShotMeasurement,
  type ShotResult,
} from '@/domains/rounds/shotTracking';
import { useServices } from '@/providers/ServicesProvider';
import type { HoleId, RoundId, RoundPlayerId, UserId } from '@/types/ids';
import type { Saves } from './useSaves';

/** The golfer's own shots in this round. Scores never depend on them, and they never change one. */
export function useShots(
  me: { userId: UserId; roundId: RoundId; playerId: RoundPlayerId } | null,
  saves: Saves,
) {
  const { shots } = useServices();
  const [inPlay, setInPlay] = useState<ActiveShot | null>(null);
  const [saved, setSaved] = useState<SavedShot[]>([]);
  const [bag, setBag] = useState<Club[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const userId = me?.userId;
  const roundId = me?.roundId;
  const playerId = me?.playerId;

  const load = useCallback(async () => {
    if (!userId || !playerId) return;
    try {
      const mine = await shots.forPlayer(playerId);
      const clubs = clubsIn(await shots.bag(userId));
      setInPlay(mine.inPlay);
      setSaved(mine.saved);
      setBag(clubs);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }, [playerId, shots, userId]);
  // My Bag can change the clubs and the shots.
  useFocusEffect(useCallback(() => void load(), [load]));

  const contextFor = (holeId: HoleId): ShotContext | null =>
    roundId && playerId ? { roundId, roundPlayerId: playerId, holeId } : null;

  return {
    status,
    inPlay: me ? inPlay : null,
    saved,
    bag,
    start: (holeId: HoleId, fix: LocationFix, now: number) => {
      const context = contextFor(holeId);
      if (!context || inPlay) return;
      const begun = beginShot(shots.generateId(), context, settleClock(fix, now), now);
      if (!begun.ok) return;
      saves.run(async () => {
        await shots.putInPlay(begun.value);
        // The shot card shows it, with its own Cancel.
        return null;
      }, load);
    },
    measure: (
      holeId: HoleId,
      fix: LocationFix,
      now: number,
    ): ShotResult<ShotMeasurement> | null => {
      const context = contextFor(holeId);
      return context && inPlay ? previewShot(inPlay, context, settleClock(fix, now), now) : null;
    },
    finish: (holeId: HoleId, fix: LocationFix, club: Club, now: number) => {
      const context = contextFor(holeId);
      if (!context || !inPlay) return;
      const result = saveShot(inPlay, context, settleClock(fix, now), club.id, now);
      if (!result.ok) return;
      saves.run(async () => {
        await shots.save({ shot: result.value, counts: true });
        return {
          text: `${club.name}: ${Math.round(result.value.distanceYards)} yards`,
          // Back to standing at the ball, so another club can be picked.
          undo: () => shots.putInPlay(inPlay),
        };
      }, load);
    },
    cancel: () => {
      if (!inPlay) return;
      saves.run(async () => {
        await shots.remove(inPlay.id);
        return { text: 'Shot cancelled', undo: () => shots.putInPlay(inPlay) };
      }, load);
    },
    ...shotChanges(shots, saves, load),
  };
}

/** Corrections to a saved shot, the same in a round and in My Bag. */
export function shotChanges(
  shots: ReturnType<typeof useServices>['shots'],
  saves: Saves,
  reload: () => Promise<void>,
) {
  const replace = (before: SavedShot, after: SavedShot, text: string) =>
    saves.run(async () => {
      await shots.save(after);
      return { text, undo: () => shots.save(before) };
    }, reload);
  return {
    changeClub: (saved: SavedShot, club: Club) =>
      replace(saved, { ...saved, shot: { ...saved.shot, club: club.id } }, `Now ${club.name}`),
    setCounts: (saved: SavedShot, counts: boolean) =>
      replace(
        saved,
        { ...saved, counts },
        `${clubName(saved.shot.club)} shot ${counts ? 'counts again' : 'left out'}`,
      ),
    remove: (saved: SavedShot) =>
      saves.run(async () => {
        await shots.remove(saved.shot.id);
        return {
          text: `${clubName(saved.shot.club)} shot deleted`,
          undo: () => shots.save(saved),
        };
      }, reload),
  };
}
