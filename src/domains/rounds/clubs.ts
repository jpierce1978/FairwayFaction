import type { RecordedShot } from './shotTracking';

/** Every club a golfer can carry, longest first. No putter: a putt is shorter than GPS can measure. */
export const CLUBS = [
  { id: 'driver', name: 'Driver', short: 'Driver' },
  { id: '3-wood', name: '3 Wood', short: '3W' },
  { id: '5-wood', name: '5 Wood', short: '5W' },
  { id: '7-wood', name: '7 Wood', short: '7W' },
  { id: '3-hybrid', name: '3 Hybrid', short: '3H' },
  { id: '4-hybrid', name: '4 Hybrid', short: '4H' },
  { id: '5-hybrid', name: '5 Hybrid', short: '5H' },
  { id: '3-iron', name: '3 Iron', short: '3i' },
  { id: '4-iron', name: '4 Iron', short: '4i' },
  { id: '5-iron', name: '5 Iron', short: '5i' },
  { id: '6-iron', name: '6 Iron', short: '6i' },
  { id: '7-iron', name: '7 Iron', short: '7i' },
  { id: '8-iron', name: '8 Iron', short: '8i' },
  { id: '9-iron', name: '9 Iron', short: '9i' },
  { id: 'pitching-wedge', name: 'Pitching Wedge', short: 'PW' },
  { id: 'gap-wedge', name: 'Gap Wedge', short: 'GW' },
  { id: 'sand-wedge', name: 'Sand Wedge', short: 'SW' },
  { id: 'lob-wedge', name: 'Lob Wedge', short: 'LW' },
] as const;

export type Club = (typeof CLUBS)[number];
export type ClubId = Club['id'];

/** A common set, so tracking works before anyone opens My Bag. */
export const DEFAULT_BAG: readonly ClubId[] = [
  'driver',
  '3-wood',
  '5-wood',
  '4-hybrid',
  '5-iron',
  '6-iron',
  '7-iron',
  '8-iron',
  '9-iron',
  'pitching-wedge',
  'gap-wedge',
  'sand-wedge',
  'lob-wedge',
];

export const clubName = (id: string): string => CLUBS.find((c) => c.id === id)?.name ?? id;

/** Bag order, whatever order the clubs were saved in. Unknown ids are dropped. */
export const clubsIn = (bag: readonly string[]): Club[] => CLUBS.filter((c) => bag.includes(c.id));

/** A saved shot, and whether it says something about the club. A mishit is kept but left out. */
export interface SavedShot {
  shot: RecordedShot;
  counts: boolean;
}

/** Below this a "typical" distance would mostly be luck. */
export const MIN_SHOTS_FOR_TYPICAL = 5;

export interface ClubDistances {
  club: Club;
  inBag: boolean;
  /** Shots that count. */
  shots: number;
  /** The middle shot in yards, which one mishit or lucky bounce barely moves. Null until there are enough. */
  typical: number | null;
  shortest: number | null;
  longest: number | null;
}

function median(sorted: readonly number[]): number {
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Every club in the bag, and any other club that has shots. */
export function clubDistances(
  shots: readonly SavedShot[],
  bag: readonly string[],
): ClubDistances[] {
  return CLUBS.flatMap((club) => {
    const all = shots.filter((s) => s.shot.club === club.id);
    const inBag = bag.includes(club.id);
    if (!inBag && all.length === 0) return [];
    const yards = all
      .filter((s) => s.counts)
      .map((s) => s.shot.distanceYards)
      .sort((a, b) => a - b);
    return {
      club,
      inBag,
      shots: yards.length,
      typical: yards.length >= MIN_SHOTS_FOR_TYPICAL ? Math.round(median(yards)) : null,
      shortest: yards.length > 0 ? Math.round(yards[0]!) : null,
      longest: yards.length > 0 ? Math.round(yards.at(-1)!) : null,
    };
  });
}
