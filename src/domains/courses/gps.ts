/**
 * Free-first golf GPS calculations.
 *
 * The math is vendor-neutral and works fully offline. Course coordinates must
 * come from a verified, legally usable provider. Never invent a front/back
 * yardage when only a center point is known.
 */
export type GpsPoint = Readonly<{ latitude: number; longitude: number }>;

export type LocationFix = Readonly<{
  point: GpsPoint;
  measuredAtMs: number;
  /** Reported horizontal accuracy radius in meters; null means unknown. */
  horizontalAccuracyMeters: number | null;
}>;

export type GreenTargets = Readonly<{
  center: GpsPoint;
  front?: GpsPoint;
  back?: GpsPoint;
  /** Human-readable source/attribution retained with these coordinates. */
  provenance: string;
}>;

export type DistanceUnit = 'yards' | 'meters';

export type FixQuality = 'good' | 'stale' | 'imprecise' | 'unknown-accuracy';

export type GreenDistances = Readonly<{
  quality: FixQuality;
  source: string;
  center: number;
  /** Absent if no measured front/back points were supplied. */
  front?: number;
  back?: number;
  units: DistanceUnit;
}>;

const EARTH_RADIUS_METERS = 6371008.8;
const YARDS_PER_METER = 1.0936132983;

export function validGpsPoint(point: GpsPoint): boolean {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180
  );
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** Shortest approximate great-circle surface distance, ignoring elevation. */
export function distanceMeters(from: GpsPoint, to: GpsPoint): number {
  if (!validGpsPoint(from) || !validGpsPoint(to)) {
    throw new RangeError('Invalid GPS coordinates');
  }
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);
  const dLat = lat2 - lat1;
  const dLon = toRadians(to.longitude - from.longitude);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function distanceBetween(
  from: GpsPoint,
  to: GpsPoint,
  unit: DistanceUnit = 'yards',
): number {
  const meters = distanceMeters(from, to);
  return unit === 'yards' ? meters * YARDS_PER_METER : meters;
}

/** Initial bearing in degrees clockwise from true north; 0 for equal points. */
export function bearingDegrees(from: GpsPoint, to: GpsPoint): number {
  if (!validGpsPoint(from) || !validGpsPoint(to)) {
    throw new RangeError('Invalid GPS coordinates');
  }
  if (from.latitude === to.latitude && from.longitude === to.longitude) return 0;
  const a = toRadians(from.latitude);
  const b = toRadians(to.latitude);
  const dLon = toRadians(to.longitude - from.longitude);
  const x = Math.sin(dLon) * Math.cos(b);
  const y = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dLon);
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
}

export function classifyLocationFix(
  fix: LocationFix,
  nowMs: number,
  maxAgeMs = 15_000,
  maxAccuracyMeters = 25,
): FixQuality {
  if (
    !validGpsPoint(fix.point) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(fix.measuredAtMs) ||
    !Number.isFinite(maxAgeMs) ||
    !Number.isFinite(maxAccuracyMeters) ||
    maxAgeMs < 0 ||
    maxAccuracyMeters < 0
  ) {
    throw new RangeError('Invalid location fix');
  }
  // Future timestamps are suspect; do not treat them as fresh.
  if (fix.measuredAtMs > nowMs || nowMs - fix.measuredAtMs > maxAgeMs) return 'stale';
  if (fix.horizontalAccuracyMeters === null) return 'unknown-accuracy';
  if (!Number.isFinite(fix.horizontalAccuracyMeters) || fix.horizontalAccuracyMeters < 0) {
    throw new RangeError('Invalid GPS accuracy');
  }
  if (fix.horizontalAccuracyMeters > maxAccuracyMeters) return 'imprecise';
  return 'good';
}

/** Raw unrounded numbers; UI decides when accuracy warrants displaying yardages. */
export function distancesToGreen(
  fix: LocationFix,
  targets: GreenTargets,
  nowMs: number,
  units: DistanceUnit = 'yards',
): GreenDistances {
  if (targets.provenance.trim().length === 0) {
    throw new Error('Course GPS geometry requires source attribution');
  }
  const quality = classifyLocationFix(fix, nowMs);
  return {
    quality,
    source: targets.provenance,
    center: distanceBetween(fix.point, targets.center, units),
    ...(targets.front ? { front: distanceBetween(fix.point, targets.front, units) } : {}),
    ...(targets.back ? { back: distanceBetween(fix.point, targets.back, units) } : {}),
    units,
  };
}
