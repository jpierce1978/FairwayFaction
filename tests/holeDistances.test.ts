import { measureHole, readSignal, type CoursePoint } from '@/domains/courses/holeDistances';
import {
  mappedCourseFor,
  mappedCourseNear,
  MAPPED_COURSES,
  NO_MAP,
} from '@/domains/courses/mappedGreens';
import { COURSE_CATALOG } from '@/domains/courses/catalog';
import { distanceBetween, distanceMeters, type LocationFix } from '@/domains/courses/gps';
import { HOLE_1 } from './helpers/fixtures';

const NOW = 1_800_000_000_000;
const moore = MAPPED_COURSES.find((c) => c.key === 'moore')!;
const [green1] = moore.greens;
const at = (over: Partial<LocationFix> = {}): LocationFix => ({
  point: green1!.front,
  measuredAtMs: NOW,
  horizontalAccuracyMeters: 5,
  ...over,
});
const mark = (id: string, kind: CoursePoint['kind'], point = green1!.center): CoursePoint => ({
  id,
  kind,
  point,
  holeId: HOLE_1,
  accuracyMeters: 4,
  markedAt: '2026-10-10T17:00:00.000Z',
});

describe('GPS signal', () => {
  it.each([
    ['no position yet', null, 'waiting', null],
    ['a good position', at(), 'good', 6],
    ['exactly 10 m', at({ horizontalAccuracyMeters: 10 }), 'good', 11],
    ['past 10 m', at({ horizontalAccuracyMeters: 10.1 }), 'approximate', 12],
    ['exactly 25 m', at({ horizontalAccuracyMeters: 25 }), 'approximate', 28],
    ['past 25 m', at({ horizontalAccuracyMeters: 26 }), 'weak', 29],
    ['unknown accuracy', at({ horizontalAccuracyMeters: null }), 'weak', null],
    ['15 seconds old', at({ measuredAtMs: NOW - 15_000 }), 'good', 6],
    ['older than that', at({ measuredAtMs: NOW - 15_001 }), 'stale', 6],
    ['a clock a few seconds ahead', at({ measuredAtMs: NOW + 4_000 }), 'good', 6],
    ['a clock far ahead', at({ measuredAtMs: NOW + 60_000 }), 'stale', 6],
  ])('%s', (_name, fix, quality, within) => {
    const signal = readSignal(fix, NOW);
    expect(signal).toMatchObject({ quality, within });
    // Only a position worth measuring from is ever handed on.
    expect(signal.at !== null).toBe(quality === 'good' || quality === 'approximate');
  });
});

describe('distances on a hole', () => {
  const signal = readSignal(at(), NOW);

  it('measures to the mapped front, center and back', () => {
    const { green, hasPoints, isAway } = measureHole(signal, [], green1!);
    expect(green.FRONT.yards).toBe(0);
    expect(green.CENTER.yards).toBe(Math.round(distanceBetween(green1!.front, green1!.center)));
    expect(green.BACK.yards).toBeGreaterThan(green.CENTER.yards!);
    expect(green.BACK.source).toBe('MAP');
    expect([hasPoints, isAway]).toEqual([true, false]);
  });

  it('prefers a golfer’s own mark, and never fills in a missing front or back', () => {
    const { green } = measureHole(signal, [mark('a', 'CENTER', green1!.front)], null);
    expect(green.CENTER).toEqual({ kind: 'CENTER', source: 'MARKED', yards: 0 });
    expect(green.FRONT).toEqual({ kind: 'FRONT', source: null, yards: null });
    expect(green.BACK.yards).toBeNull();
    expect(
      measureHole(signal, [mark('a', 'CENTER', green1!.front)], green1!).green.BACK.source,
    ).toBe('MAP');
  });

  it('lists bunkers, water and targets nearest first', () => {
    const { others } = measureHole(
      signal,
      [mark('far', 'WATER', moore.greens[4]!.center), mark('near', 'BUNKER')],
      null,
    );
    expect(others.map((o) => o.name)).toEqual(['Bunker', 'Water']);
  });

  it('shows no numbers without a usable position, or far from the course', () => {
    const lost = measureHole(readSignal(null, NOW), [mark('b', 'BUNKER')], green1!);
    expect(lost.green.CENTER.yards).toBeNull();
    expect(lost.others[0]!.yards).toBeNull();
    expect(lost.isAway).toBe(false);
    const home = readSignal(at({ point: { latitude: 35.47, longitude: -97.51 } }), NOW);
    const away = measureHole(home, [], green1!);
    expect(away.green.CENTER.yards).toBeNull();
    expect(away.isAway).toBe(true);
    expect(measureHole(home, [], null)).toMatchObject({ hasPoints: false, isAway: false });
  });
});

describe('courses with open map data', () => {
  it('has 18 plausible greens each, front before back', () => {
    for (const { greens } of MAPPED_COURSES) {
      expect(greens).toHaveLength(18);
      for (const { front, center, back } of greens) {
        const depth = distanceMeters(front, back);
        expect(depth).toBeGreaterThan(13);
        expect(depth).toBeLessThan(40);
        expect(distanceMeters(front, center) + distanceMeters(center, back)).toBeCloseTo(depth, 0);
      }
    }
  });

  it.each([
    ['Surrey Hills', 18, 'surrey-hills'],
    ['  surrey  hills golf course ', 18, 'surrey-hills'],
    ['Moore', 18, 'moore'],
    ['Moore Golf & Athletic Club', 18, 'moore'],
    ['Moore Golf & Athletic Club', 9, undefined],
    ['Moorestown Links', 18, undefined],
    ['Test Course', 18, undefined],
  ])('%s with %i holes', (name, numberOfHoles, key) => {
    expect(mappedCourseFor({ name, numberOfHoles }, null)?.key).toBe(key);
  });

  it('has the greens of every ready-made course, whatever it is called', () => {
    for (const { key, pars } of COURSE_CATALOG) {
      const course = { name: 'Renamed', numberOfHoles: pars.length, catalogKey: key };
      expect(mappedCourseFor(course, null)?.key).toBe(key);
      expect(mappedCourseFor(course, NO_MAP)).toBeNull();
    }
  });

  it('a golfer’s own choice wins over the name', () => {
    expect(mappedCourseFor({ name: 'Home', numberOfHoles: 18 }, 'moore')?.key).toBe('moore');
    expect(mappedCourseFor({ name: 'Moore', numberOfHoles: 18 }, NO_MAP)).toBeNull();
  });

  it('recognizes a course by being on it', () => {
    const course = { name: 'Home', numberOfHoles: 18 };
    expect(mappedCourseNear(course, green1!.center)?.key).toBe('moore');
    expect(mappedCourseNear(course, { latitude: 35.47, longitude: -97.51 })).toBeNull();
    expect(mappedCourseNear({ ...course, numberOfHoles: 9 }, green1!.center)).toBeNull();
  });
});
