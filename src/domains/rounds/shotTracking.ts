import { classifyLocationFix, distanceMeters } from '../courses/gps';
import type { FixQuality, LocationFix } from '../courses/gps';

/** Local, explicit GPS capture. Never increments a score or represents a team's shot. */
export type ShotContext = Readonly<{
  roundId: string;
  roundPlayerId: string;
  holeId: string;
}>;

export type ActiveShot = Readonly<{
  id: string;
  context: ShotContext;
  start: LocationFix;
}>;

export type ShotMeasurement = Readonly<{
  /** Straight-line horizontal displacement, not airborne carry. */
  distanceYards: number;
  /** Sum of the reported horizontal accuracy radii, in meters (not a confidence interval). */
  endpointAccuracySumMeters: number;
  end: LocationFix;
}>;

export type RecordedShot = Readonly<
  ActiveShot & ShotMeasurement & { club: string; savedAtMs: number }
>;

export type ShotFailure =
  | 'invalid-input'
  | 'stale'
  | 'imprecise'
  | 'unknown-accuracy'
  | 'wrong-context'
  | 'end-before-start'
  | 'uncertain-distance'
  | 'select-club';

export type ShotResult<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; reason: ShotFailure }>;

/** Conservative prototype capture thresholds, subject to field testing. */
export const SHOT_MAX_FIX_AGE_MS = 15_000;
export const SHOT_MAX_ACCURACY_METERS = 10;
const YARDS_PER_METER = 1.0936132983;

function fail(reason: ShotFailure): ShotResult<never> {
  return { ok: false, reason };
}

function captureQuality(fix: LocationFix, nowMs: number): FixQuality | 'invalid-input' {
  try {
    return classifyLocationFix(fix, nowMs, SHOT_MAX_FIX_AGE_MS, SHOT_MAX_ACCURACY_METERS);
  } catch {
    return 'invalid-input';
  }
}

function copyFix(fix: LocationFix): LocationFix {
  return { ...fix, point: { ...fix.point } };
}

function sameContext(a: ShotContext, b: ShotContext): boolean {
  return a.roundId === b.roundId && a.roundPlayerId === b.roundPlayerId && a.holeId === b.holeId;
}

/** Capture only after the player explicitly taps Track shot. No club required yet. */
export function beginShot(
  id: string,
  context: ShotContext,
  fix: LocationFix,
  nowMs: number,
): ShotResult<ActiveShot> {
  if (![id, context.roundId, context.roundPlayerId, context.holeId].every((v) => v.trim())) {
    return fail('invalid-input');
  }
  const quality = captureQuality(fix, nowMs);
  if (quality !== 'good') return fail(quality);
  return { ok: true, value: { id, context: { ...context }, start: copyFix(fix) } };
}

/**
 * Live candidate measurement at the ball's new location.
 * The saved start fix does not expire while the golfer walks or rides to the ball.
 */
export function previewShot(
  shot: ActiveShot,
  context: ShotContext,
  end: LocationFix,
  nowMs: number,
): ShotResult<ShotMeasurement> {
  if (!sameContext(shot.context, context)) return fail('wrong-context');
  if (end.measuredAtMs < shot.start.measuredAtMs) return fail('end-before-start');
  const quality = captureQuality(end, nowMs);
  if (quality !== 'good') return fail(quality);
  // Validate the locked start fix (at its own capture timestamp, not the current time).
  const startQuality = captureQuality(shot.start, shot.start.measuredAtMs);
  if (startQuality !== 'good') return fail(startQuality);
  const meters = distanceMeters(shot.start.point, end.point);
  const startAccuracy = shot.start.horizontalAccuracyMeters;
  const endAccuracy = end.horizontalAccuracyMeters;
  if (startAccuracy === null || endAccuracy === null) return fail('unknown-accuracy');
  const accuracySum = startAccuracy + endAccuracy;
  // Do not claim a reliable numeric shot distance indistinguishable from location error.
  if (meters <= accuracySum) return fail('uncertain-distance');
  return {
    ok: true,
    value: {
      distanceYards: meters * YARDS_PER_METER,
      endpointAccuracySumMeters: accuracySum,
      end: copyFix(end),
    },
  };
}

/**
 * Explicit save. The caller must enforce player ownership and persist by the stable shot ID
 * idempotently. This pure function does not write storage, update scores, or synchronize.
 */
export function saveShot(
  shot: ActiveShot,
  context: ShotContext,
  end: LocationFix,
  club: string,
  nowMs: number,
): ShotResult<RecordedShot> {
  if (!club.trim()) return fail('select-club');
  const measurement = previewShot(shot, context, end, nowMs);
  if (!measurement.ok) return measurement;
  return {
    ok: true,
    value: {
      ...shot,
      context: { ...shot.context },
      start: copyFix(shot.start),
      ...measurement.value,
      club: club.trim(),
      savedAtMs: nowMs,
    },
  };
}
