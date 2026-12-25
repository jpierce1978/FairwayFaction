import {
  bearingDegrees,
  classifyLocationFix,
  distanceBetween,
  distancesToGreen,
  validGpsPoint,
} from '../src/domains/courses/gps';

const equator = { latitude: 0, longitude: 0 };
const oneDegreeEast = { latitude: 0, longitude: 1 };

describe('golf GPS pure offline calculations', () => {
  it('computes geodesic distance in meters and yards, without service calls', () => {
    expect(distanceBetween(equator, equator)).toBe(0);
    expect(distanceBetween(equator, oneDegreeEast, 'meters')).toBeCloseTo(111195, -1);
    expect(distanceBetween(equator, oneDegreeEast, 'yards')).toBeCloseTo(121604, -1);
  });

  it('computes true-north bearing and handles same-point coordinates', () => {
    expect(bearingDegrees(equator, oneDegreeEast)).toBeCloseTo(90, 5);
    expect(bearingDegrees(equator, { latitude: 1, longitude: 0 })).toBeCloseTo(0, 5);
    expect(bearingDegrees(equator, { latitude: -1, longitude: 0 })).toBeCloseTo(180, 5);
    expect(bearingDegrees(equator, equator)).toBe(0);
  });

  it('rejects invalid, NaN and infinite coordinates', () => {
    expect(validGpsPoint({ latitude: 91, longitude: 0 })).toBe(false);
    expect(validGpsPoint({ latitude: 0, longitude: Infinity })).toBe(false);
    expect(() => distanceBetween(equator, { latitude: NaN, longitude: 0 })).toThrow(
      'Invalid GPS coordinates',
    );
  });

  it('recognizes stale, inaccurate, and unknown-accuracy fixes', () => {
    const base = { point: equator, measuredAtMs: 10_000 };
    expect(classifyLocationFix({ ...base, horizontalAccuracyMeters: 5 }, 10_500)).toBe('good');
    expect(classifyLocationFix({ ...base, horizontalAccuracyMeters: 5 }, 30_000)).toBe('stale');
    expect(classifyLocationFix({ ...base, horizontalAccuracyMeters: 50 }, 10_500)).toBe(
      'imprecise',
    );
    expect(classifyLocationFix({ ...base, horizontalAccuracyMeters: null }, 10_500)).toBe(
      'unknown-accuracy',
    );
    expect(classifyLocationFix({ ...base, horizontalAccuracyMeters: 5 }, 9_000)).toBe('stale');
    expect(() => classifyLocationFix({ ...base, horizontalAccuracyMeters: -1 }, 10_500)).toThrow(
      'Invalid GPS accuracy',
    );
  });

  it('never invents front/back distances from a center-only target', () => {
    const fix = { point: equator, measuredAtMs: 10_000, horizontalAccuracyMeters: 4 };
    const result = distancesToGreen(
      fix,
      { center: oneDegreeEast, provenance: 'Synthetic test geometry' },
      10_100,
    );
    expect(result.quality).toBe('good');
    expect(result.center).toBeGreaterThan(120_000);
    expect(result.front).toBeUndefined();
    expect(result.back).toBeUndefined();
  });

  it('uses provided front and back points and requires provenance', () => {
    const fix = { point: equator, measuredAtMs: 1000, horizontalAccuracyMeters: 6 };
    const result = distancesToGreen(
      fix,
      {
        center: oneDegreeEast,
        front: { latitude: 0, longitude: 0.99 },
        back: { latitude: 0, longitude: 1.01 },
        provenance: 'Synthetic test geometry',
      },
      1500,
    );
    expect(result.front).toBeLessThan(result.center);
    expect(result.back).toBeGreaterThan(result.center);
    expect(() => distancesToGreen(fix, { center: oneDegreeEast, provenance: '' }, 1500)).toThrow(
      'requires source attribution',
    );
  });
});
