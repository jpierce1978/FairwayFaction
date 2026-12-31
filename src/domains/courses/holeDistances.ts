import type { HoleId } from '@/types/ids';
import { classifyLocationFix, distanceBetween, type GpsPoint, type LocationFix } from './gps';
import type { GreenPoints } from './mappedGreens';

export const GREEN_KINDS = ['FRONT', 'CENTER', 'BACK'] as const;
export type GreenKind = (typeof GREEN_KINDS)[number];
export type PointKind = GreenKind | 'BUNKER' | 'WATER' | 'TARGET';

export const POINT_NAMES: Record<PointKind, string> = {
  FRONT: 'Front of green',
  CENTER: 'Center of green',
  BACK: 'Back of green',
  BUNKER: 'Bunker',
  WATER: 'Water',
  TARGET: 'Target',
};

/** A spot the golfer stood on and marked. A hole has one of each green point, and any number of others. */
export interface CoursePoint {
  id: string;
  holeId: HoleId;
  kind: PointKind;
  point: GpsPoint;
  accuracyMeters: number;
  markedAt: string;
}

export const isGreenKind = (kind: PointKind): kind is GreenKind =>
  GREEN_KINDS.some((green) => green === kind);

const MAX_AGE_MS = 15_000;
/** A phone's clock and the satellites' can disagree a little, which is not an old position. */
const CLOCK_SKEW_MS = 15_000;
/** Beyond this no yardage is shown at all. */
const MAX_ACCURACY_METERS = 25;
/** Within this a yardage is shown plainly, and a point may be marked. */
const GOOD_ACCURACY_METERS = 10;
/** Farther than this the golfer is not playing the hole. */
const NEARBY_METERS = 3000;

export type SignalQuality = 'waiting' | 'stale' | 'weak' | 'approximate' | 'good';

export interface Signal {
  quality: SignalQuality;
  /** How far off the phone says the position may be, in yards. */
  within: number | null;
  /** Null unless the position is good enough to measure from. */
  at: GpsPoint | null;
}

/** Dates a position from a slightly fast clock as now, so that it is not taken for an old one. */
export function settleClock(fix: LocationFix, nowMs: number): LocationFix {
  const ahead = fix.measuredAtMs - nowMs;
  return ahead > 0 && ahead <= CLOCK_SKEW_MS ? { ...fix, measuredAtMs: nowMs } : fix;
}

export function readSignal(fix: LocationFix | null, nowMs: number): Signal {
  if (!fix) return { quality: 'waiting', within: null, at: null };
  const quality = classifyLocationFix(
    settleClock(fix, nowMs),
    nowMs,
    MAX_AGE_MS,
    MAX_ACCURACY_METERS,
  );
  const accuracy = fix.horizontalAccuracyMeters;
  // Rounded up, so the screen never claims to be closer than the phone does.
  const within = accuracy === null ? null : Math.ceil(accuracy * 1.0936132983);
  if (quality === 'stale') return { quality, within, at: null };
  if (quality !== 'good' || accuracy === null) return { quality: 'weak', within, at: null };
  return {
    quality: accuracy <= GOOD_ACCURACY_METERS ? 'good' : 'approximate',
    within,
    at: fix.point,
  };
}

export interface GreenDistance {
  kind: GreenKind;
  /** Where the point came from; null when nobody has one, so no number is ever guessed. */
  source: 'MARKED' | 'MAP' | null;
  yards: number | null;
}

export interface HoleDistances {
  green: Record<GreenKind, GreenDistance>;
  /** Bunkers, water and targets, nearest first. */
  others: { id: string; name: string; yards: number | null }[];
  hasPoints: boolean;
  /** There is a good position, but every point is too far away to be this hole. */
  isAway: boolean;
}

/** Straight-line distances from the golfer to every known point on a hole. A golfer's own mark beats the map. */
export function measureHole(
  signal: Signal,
  marked: readonly CoursePoint[],
  mapped: GreenPoints | null,
): HoleDistances {
  const yardsTo = (point: GpsPoint): number | null =>
    signal.at && distanceBetween(signal.at, point, 'meters') <= NEARBY_METERS
      ? Math.round(distanceBetween(signal.at, point))
      : null;
  const green = (kind: GreenKind, fromMap: GpsPoint | undefined): GreenDistance => {
    const mine = marked.find((p) => p.kind === kind)?.point;
    const point = mine ?? fromMap;
    return point
      ? { kind, source: mine ? 'MARKED' : 'MAP', yards: yardsTo(point) }
      : { kind, source: null, yards: null };
  };
  const distances = {
    FRONT: green('FRONT', mapped?.front),
    CENTER: green('CENTER', mapped?.center),
    BACK: green('BACK', mapped?.back),
  };
  const others = marked
    .filter((p) => !isGreenKind(p.kind))
    .map((p) => ({ id: p.id, name: POINT_NAMES[p.kind], yards: yardsTo(p.point) }))
    .sort((a, b) => (a.yards ?? Infinity) - (b.yards ?? Infinity) || a.id.localeCompare(b.id));
  const known = [...Object.values(distances).filter((d) => d.source !== null), ...others];
  return {
    green: distances,
    others,
    hasPoints: known.length > 0,
    isAway: signal.at !== null && known.length > 0 && known.every((d) => d.yards === null),
  };
}
