import { asId, type HoleId } from '@/types/ids';
import { fromIssues, type ValidationIssue, type ValidationResult } from '@/types/validation';
import type { CatalogCourse } from './catalog';
import type { Course, Hole } from './types';

/** A course with everything needed to keep score on it. */
export interface CourseDetails {
  course: Course;
  /** In hole order. */
  holes: Hole[];
}

/** A course on this phone, with what helps a golfer find it again. */
export interface SavedCourse extends CourseDetails {
  isFavorite: boolean;
  lastPlayedAt: string | null;
  /** A finished round used these pars, so the ones already set can no longer change. */
  parsLocked: boolean;
}

/** Null is a par nobody has set yet. */
export type Par = number | null;

/** What a golfer types in from the scorecard. */
export interface NewCourseInput {
  name: string;
  numberOfHoles: 9 | 18;
  /** Par by hole, starting with hole 1. */
  pars: readonly Par[];
}

export const COURSE_NAME_MAX_LENGTH = 60;
export const PAR_CHOICES = [3, 4, 5, 6] as const;
export const QUICK_ROUND_NAME = 'Quick Round';
/** What a hole counts as until its par is set. It only decides which score buttons come first. */
const NEUTRAL_PAR = 4;

export const parOf = (hole: Hole): Par => (hole.parIsGuess ? null : hole.par);
export const noPars = (numberOfHoles: 9 | 18): Par[] => Array<Par>(numberOfHoles).fill(null);

export function totalPar(pars: readonly number[]): number {
  return pars.reduce((sum, par) => sum + par, 0);
}

/** "18 holes • Par 72", or that pars are missing. A total is never built from guesses. */
export function describeCourse({ course, holes }: CourseDetails): string {
  const pars = holes.map(parOf);
  const known = pars.filter((par) => par !== null);
  const par =
    known.length === pars.length
      ? `Par ${totalPar(known)}`
      : known.length === 0
        ? 'Pars not set'
        : 'Some pars not set';
  return `${course.numberOfHoles} holes • ${par}`;
}

export function withPar(hole: Hole, par: Par): Hole {
  const { parIsGuess: _, ...rest } = hole;
  return par === null ? { ...rest, par: NEUTRAL_PAR, parIsGuess: true } : { ...rest, par };
}

/** A course that is not saved yet. Without a name it is a Quick Round. */
export function buildCourse(
  input: NewCourseInput & { catalogKey?: string },
  { generateId, timezone }: { generateId: () => string; timezone: string },
): CourseDetails {
  const id = asId<'CourseId'>(generateId());
  const name = input.name.trim();
  return {
    course: {
      id,
      name: name || QUICK_ROUND_NAME,
      location: null,
      timezone,
      numberOfHoles: input.numberOfHoles,
      ...(input.catalogKey ? { catalogKey: input.catalogKey } : {}),
      ...(name ? {} : { isQuick: true as const }),
    },
    holes: input.pars.map((par, i) =>
      withPar(
        { id: asId<'HoleId'>(generateId()) as HoleId, courseId: id, holeNumber: i + 1, par: 0 },
        par,
      ),
    ),
  };
}

/** The same course and hole ids with these pars. Naming a Quick Round makes it a course to keep. */
export function changeCourse(
  { course, holes }: CourseDetails,
  pars: readonly Par[],
  name?: string,
): CourseDetails {
  const { isQuick, ...rest } = course;
  const named = isQuick ? name?.trim() : undefined;
  return {
    course: named ? { ...rest, name: named } : course,
    holes: holes.map((hole, i) => withPar(hole, pars[i] ?? null)),
  };
}

export function validateCourseName(typed: string): ValidationResult {
  const name = typed.trim();
  if (name.length === 0)
    return fromIssues([{ code: 'NAME_REQUIRED', message: 'Enter the course name.', path: 'name' }]);
  if (name.length > COURSE_NAME_MAX_LENGTH)
    return fromIssues([
      {
        code: 'NAME_TOO_LONG',
        message: `Keep the name to ${COURSE_NAME_MAX_LENGTH} characters or fewer.`,
        path: 'name',
      },
    ]);
  return fromIssues([]);
}

/** Pars may be left unset, but never be something a hole can't have. */
export function validateNewCourse(input: NewCourseInput): ValidationResult {
  const name = validateCourseName(input.name);
  const issues: ValidationIssue[] = name.valid ? [] : [...name.issues];
  const validPars = input.pars.every(
    (par) => par === null || PAR_CHOICES.some((choice) => choice === par),
  );
  if (input.pars.length !== input.numberOfHoles || !validPars) {
    issues.push({ code: 'INVALID_PARS', message: 'Choose a par from 3 to 6.', path: 'pars' });
  }
  return fromIssues(issues);
}

const searchable = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9 ]/g, '');
export const sameCourseName = (a: string, b: string) =>
  searchable(a).trim() === searchable(b).trim();

export interface CourseMatches {
  /** Favorites first, then the latest played. */
  saved: SavedCourse[];
  /** Ready-made courses that are not on this phone yet. */
  readyMade: CatalogCourse[];
}

/** Every word typed has to appear. Nothing typed finds everything. */
export function findCourses(
  saved: readonly SavedCourse[],
  catalog: readonly CatalogCourse[],
  typed: string,
): CourseMatches {
  const words = searchable(typed).split(' ').filter(Boolean);
  const matches = (text: string) => words.every((word) => searchable(text).includes(word));
  const recency = (c: SavedCourse) => c.lastPlayedAt ?? '';
  return {
    saved: saved
      .filter(({ course }) => matches(`${course.name} ${course.location ?? ''}`))
      .sort(
        (a, b) =>
          Number(b.isFavorite) - Number(a.isFavorite) ||
          recency(b).localeCompare(recency(a)) ||
          a.course.name.localeCompare(b.course.name),
      ),
    readyMade: catalog.filter(
      (entry) =>
        matches(entry.name) &&
        !saved.some(
          ({ course }) =>
            course.catalogKey === entry.key ||
            (course.numberOfHoles === entry.pars.length && sameCourseName(course.name, entry.name)),
        ),
    ),
  };
}
