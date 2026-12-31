/**
 * Front, center and back of the greens on courses with open map data.
 *
 * The coordinates are a derived database licensed under ODbL 1.0, separately from the app's code:
 * https://opendatacommons.org/licenses/odbl/1-0/ - © OpenStreetMap contributors, via Zomma Golf.
 * They are copied unchanged from gps-data-pilot/targets.mjs in PR #16, whose README records how
 * they were derived. Nobody has checked them on the course yet, so the screen says so.
 */
import { distanceMeters, type GpsPoint } from './gps';

export interface GreenPoints {
  front: GpsPoint;
  center: GpsPoint;
  back: GpsPoint;
}

export interface MappedCourse {
  /** The same key as in catalog.ts. */
  key: string;
  name: string;
  /** What golfers type when they add this course. */
  matches: RegExp;
  /** By hole, starting with hole 1. */
  greens: readonly GreenPoints[];
}

export const MAP_ATTRIBUTION = '© OpenStreetMap contributors, via Zomma Golf (ODbL)';
export const MAP_LICENSE_URL = 'https://www.openstreetmap.org/copyright';

/** Front, center, back; longitude before latitude, as in the source. */
type Row = readonly [number, number, number, number, number, number];

const SURREY_HILLS: readonly Row[] = [
  [-97.730017, 35.585852, -97.730139, 35.585792, -97.730241, 35.585742],
  [-97.732003, 35.585024, -97.732107, 35.584968, -97.732202, 35.584917],
  [-97.738107, 35.584261, -97.738247, 35.584225, -97.73836, 35.584197],
  [-97.736627, 35.588064, -97.736534, 35.588165, -97.736435, 35.588272],
  [-97.73547, 35.592088, -97.735353, 35.592141, -97.735233, 35.592196],
  [-97.735244, 35.590294, -97.735249, 35.590178, -97.735253, 35.59006],
  [-97.736185, 35.586952, -97.736239, 35.586835, -97.736296, 35.586711],
  [-97.731721, 35.586837, -97.731618, 35.586861, -97.731519, 35.586884],
  [-97.728178, 35.588553, -97.728033, 35.588608, -97.727883, 35.588665],
  [-97.72353, 35.588587, -97.723401, 35.588589, -97.723266, 35.588591],
  [-97.720174, 35.58855, -97.720017, 35.588556, -97.719856, 35.588563],
  [-97.721627, 35.591978, -97.721728, 35.592065, -97.721817, 35.592141],
  [-97.723755, 35.592443, -97.723897, 35.592433, -97.72404, 35.592424],
  [-97.726445, 35.593253, -97.726615, 35.593266, -97.726761, 35.593277],
  [-97.73117, 35.5931, -97.731286, 35.593076, -97.731381, 35.593057],
  [-97.732724, 35.592817, -97.732867, 35.592825, -97.732996, 35.592832],
  [-97.732271, 35.589349, -97.732259, 35.589226, -97.732247, 35.5891],
  [-97.727807, 35.589165, -97.727703, 35.589194, -97.727589, 35.589226],
];

const MOORE: readonly Row[] = [
  [-97.506493, 35.314477, -97.506514, 35.314312, -97.506526, 35.314213],
  [-97.505391, 35.315694, -97.505334, 35.315867, -97.505281, 35.316023],
  [-97.506815, 35.318122, -97.506897, 35.318194, -97.50699, 35.318275],
  [-97.505943, 35.319217, -97.505759, 35.319337, -97.505609, 35.319435],
  [-97.50535, 35.31645, -97.505328, 35.316322, -97.505307, 35.316202],
  [-97.505755, 35.313833, -97.505876, 35.313726, -97.505982, 35.313632],
  [-97.503915, 35.315161, -97.503886, 35.31526, -97.503852, 35.315374],
  [-97.505581, 35.312873, -97.505697, 35.312848, -97.505805, 35.312824],
  [-97.507558, 35.317593, -97.507629, 35.317726, -97.507686, 35.317834],
  [-97.509657, 35.315604, -97.509677, 35.315479, -97.509694, 35.315379],
  [-97.510718, 35.313725, -97.510726, 35.313589, -97.510733, 35.31347],
  [-97.509832, 35.314993, -97.50979, 35.315111, -97.509757, 35.315202],
  [-97.506676, 35.31386, -97.506548, 35.313844, -97.506375, 35.313822],
  [-97.50856, 35.313556, -97.508768, 35.313571, -97.508874, 35.313579],
  [-97.5064, 35.313061, -97.506325, 35.313055, -97.506252, 35.31305],
  [-97.511309, 35.312831, -97.511433, 35.312834, -97.511549, 35.312837],
  [-97.509205, 35.314558, -97.509181, 35.314682, -97.509162, 35.31478],
  [-97.508494, 35.317883, -97.508454, 35.318, -97.508419, 35.318104],
];

const toGreen = ([fx, fy, cx, cy, bx, by]: Row): GreenPoints => ({
  front: { latitude: fy, longitude: fx },
  center: { latitude: cy, longitude: cx },
  back: { latitude: by, longitude: bx },
});

export const MAPPED_COURSES: readonly MappedCourse[] = [
  {
    key: 'surrey-hills',
    name: 'Surrey Hills',
    matches: /^surrey hills\b/,
    greens: SURREY_HILLS.map(toGreen),
  },
  {
    key: 'moore',
    name: 'Moore Golf & Athletic Club',
    matches: /^moore( g| athletic|$)/,
    greens: MOORE.map(toGreen),
  },
];

/** Stored when the golfer says the map points are not for this course. */
export const NO_MAP = 'none';

type Played = Readonly<{ name: string; numberOfHoles: number; catalogKey?: string }>;

const fits = (course: Played, mapped: MappedCourse) =>
  course.numberOfHoles === mapped.greens.length;

/** What the golfer chose for this course, or else the ready-made course it is, or else its name. */
export function mappedCourseFor(course: Played, choice: string | null): MappedCourse | null {
  const key = choice ?? course.catalogKey;
  const name = course.name.trim().toLowerCase().replace(/\s+/g, ' ');
  return (
    MAPPED_COURSES.find(
      (m) => fits(course, m) && (key === undefined ? m.matches.test(name) : m.key === key),
    ) ?? null
  );
}

/** Being on the course is the hint for one that was typed in under another name. */
const ON_COURSE_METERS = 800;

export function mappedCourseNear(course: Played, at: GpsPoint): MappedCourse | null {
  return (
    MAPPED_COURSES.find(
      (m) =>
        fits(course, m) && m.greens.some((g) => distanceMeters(at, g.center) < ON_COURSE_METERS),
    ) ?? null
  );
}
