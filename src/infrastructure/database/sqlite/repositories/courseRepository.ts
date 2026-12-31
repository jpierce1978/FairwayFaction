import {
  PAR_CHOICES,
  buildCourse,
  changeCourse,
  parOf,
  validateCourseName,
  validateNewCourse,
  withPar,
  type CourseDetails,
  type NewCourseInput,
  type Par,
  type SavedCourse,
} from '@/domains/courses/setup';
import type { Course, Hole } from '@/domains/courses/types';
import type { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { JsonObject } from '@/types/common';
import { asId, type CourseId, type HoleId, type UserId } from '@/types/ids';
import type { IdGenerator } from '@/utils/ids';
import type { SqlDatabase, SqlExecutor } from '../types';

export interface CourseRow {
  id: string;
  name: string;
  location: string | null;
  timezone: string;
  number_of_holes: 9 | 18;
  catalog_key: string | null;
  is_quick: number;
}

export interface HoleRow {
  id: string;
  course_id: string;
  hole_number: number;
  par: number;
  par_is_guess: number;
}

export const toCourse = (row: CourseRow): Course => ({
  id: asId<'CourseId'>(row.id),
  name: row.name,
  location: row.location,
  timezone: row.timezone,
  numberOfHoles: row.number_of_holes,
  ...(row.catalog_key === null ? {} : { catalogKey: row.catalog_key }),
  ...(row.is_quick ? { isQuick: true as const } : {}),
});

export const toHole = (row: HoleRow): Hole => ({
  id: asId<'HoleId'>(row.id),
  courseId: asId<'CourseId'>(row.course_id),
  holeNumber: row.hole_number,
  par: row.par,
  ...(row.par_is_guess ? { parIsGuess: true as const } : {}),
});

export class InvalidCourseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidCourseError';
  }
}

/** Changing a par now would rewrite the results of a finished round. */
export class ParsLockedError extends Error {
  constructor() {
    super('A finished round used these pars.');
    this.name = 'ParsLockedError';
  }
}

const enqueueCourse = (tx: SqlExecutor, queue: MutationQueue, course: Course, createdBy: UserId) =>
  queue.enqueue(tx, {
    entityType: 'course',
    entityId: course.id,
    operation: 'UPSERT',
    // The cloud only accepts a course from the person who added it.
    payload: { ...course, createdBy },
  });

const enqueueHole = (tx: SqlExecutor, queue: MutationQueue, hole: Hole) =>
  queue.enqueue(tx, {
    entityType: 'hole',
    entityId: hole.id,
    operation: 'UPSERT',
    payload: hole as unknown as JsonObject,
  });

/** Saves the course, its holes and their sync mutations. Does nothing when it is already saved. */
export async function saveCourseIn(
  tx: SqlExecutor,
  queue: MutationQueue,
  { course, holes }: CourseDetails,
  createdBy: UserId,
): Promise<void> {
  const { changes } = await tx.run(
    `INSERT OR IGNORE INTO courses
       (id, name, location, timezone, number_of_holes, catalog_key, is_quick)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      course.id,
      course.name,
      course.location,
      course.timezone,
      course.numberOfHoles,
      course.catalogKey ?? null,
      course.isQuick ? 1 : 0,
    ],
  );
  if (changes === 0) return;
  await enqueueCourse(tx, queue, course, createdBy);
  for (const hole of holes) {
    await tx.run(
      'INSERT INTO holes (id, course_id, hole_number, par, par_is_guess) VALUES (?, ?, ?, ?, ?)',
      [hole.id, hole.courseId, hole.holeNumber, hole.par, hole.parIsGuess ? 1 : 0],
    );
    await enqueueHole(tx, queue, hole);
  }
}

export async function loadParsLocked(db: SqlExecutor, courseId: CourseId): Promise<boolean> {
  const used = await db.get(
    `SELECT 1 FROM rounds WHERE course_id = ? AND status = 'COMPLETE' LIMIT 1`,
    [courseId],
  );
  return used != null;
}

export class CourseRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly queue: MutationQueue,
    private readonly generateId: IdGenerator,
  ) {}

  /** Every course on this phone that has its holes, by name. Unnamed Quick Rounds are left out. */
  async list(): Promise<SavedCourse[]> {
    const rows = await this.db.all<
      CourseRow & { is_favorite: number; last_played: string | null; finished: number }
    >(
      `SELECT c.*,
         (SELECT MAX(started_at) FROM rounds r WHERE r.course_id = c.id) AS last_played,
         EXISTS (SELECT 1 FROM rounds r WHERE r.course_id = c.id AND r.status = 'COMPLETE')
           AS finished
       FROM courses c
       WHERE c.is_quick = 0 AND EXISTS (SELECT 1 FROM holes h WHERE h.course_id = c.id)
       ORDER BY c.name COLLATE NOCASE, c.id`,
    );
    const holes = await this.db.all<HoleRow>('SELECT * FROM holes ORDER BY hole_number');
    return rows.map((row) => ({
      course: toCourse(row),
      holes: holes.filter((h) => h.course_id === row.id).map(toHole),
      isFavorite: row.is_favorite === 1,
      lastPlayedAt: row.last_played,
      parsLocked: row.finished === 1,
    }));
  }

  /** Sets one hole's par. One that a finished round used can no longer change (ParsLockedError). */
  async setPar(holeId: HoleId, par: number): Promise<void> {
    if (!PAR_CHOICES.some((choice) => choice === par))
      throw new InvalidCourseError('Choose a par from 3 to 6.');
    await this.db.transaction(async (tx) => {
      const row = await tx.get<HoleRow>('SELECT * FROM holes WHERE id = ?', [holeId]);
      if (!row) throw new InvalidCourseError('This hole is not on this phone.');
      const hole = toHole(row);
      if (parOf(hole) !== null && (await loadParsLocked(tx, hole.courseId)))
        throw new ParsLockedError();
      await this.writePar(tx, withPar(hole, par));
    });
  }

  private async writePar(tx: SqlExecutor, hole: Hole): Promise<void> {
    await tx.run('UPDATE holes SET par = ?, par_is_guess = ? WHERE id = ?', [
      hole.par,
      hole.parIsGuess ? 1 : 0,
      hole.id,
    ]);
    await enqueueHole(tx, this.queue, hole);
  }

  /** The course, its holes and their sync mutations commit together. */
  async create(
    input: NewCourseInput & { timezone: string; createdBy: UserId },
  ): Promise<SavedCourse> {
    const validation = validateNewCourse(input);
    if (!validation.valid)
      throw new InvalidCourseError(validation.issues[0]?.message ?? 'Invalid course');
    const details = buildCourse(input, { generateId: this.generateId, timezone: input.timezone });
    await this.db.transaction((tx) => saveCourseIn(tx, this.queue, details, input.createdBy));
    return { ...details, isFavorite: false, lastPlayedAt: null, parsLocked: false };
  }

  /**
   * Sets pars, in hole order, and names a Quick Round. A missing par can always be filled in, but
   * one that a finished round used stays as it is (ParsLockedError), so results never change.
   */
  async change(
    courseId: CourseId,
    { pars, name, changedBy }: { pars: readonly Par[]; name?: string; changedBy: UserId },
  ): Promise<CourseDetails> {
    return this.db.transaction(async (tx) => {
      const row = await tx.get<CourseRow>('SELECT * FROM courses WHERE id = ?', [courseId]);
      const rows = await tx.all<HoleRow>(
        'SELECT * FROM holes WHERE course_id = ? ORDER BY hole_number',
        [courseId],
      );
      const badPar = pars.some((par) => par !== null && !PAR_CHOICES.some((c) => c === par));
      if (!row || pars.length !== rows.length || badPar)
        throw new InvalidCourseError('These pars do not fit the course.');
      const before = { course: toCourse(row), holes: rows.map(toHole) };
      const after = changeCourse(before, pars, name);

      if (after.course.name !== before.course.name) {
        const valid = validateCourseName(after.course.name);
        if (!valid.valid) throw new InvalidCourseError(valid.issues[0]!.message);
        await tx.run('UPDATE courses SET name = ?, is_quick = 0 WHERE id = ?', [
          after.course.name,
          courseId,
        ]);
        await enqueueCourse(tx, this.queue, after.course, changedBy);
      }
      const locked = await loadParsLocked(tx, courseId);
      for (const [i, hole] of after.holes.entries()) {
        const was = parOf(before.holes[i]!);
        if (was === parOf(hole)) continue;
        if (locked && was !== null) throw new ParsLockedError();
        await this.writePar(tx, hole);
      }
      return after;
    });
  }

  /** Favorites belong to this phone and are not synced. */
  async setFavorite(courseId: CourseId, isFavorite: boolean): Promise<void> {
    await this.db.run('UPDATE courses SET is_favorite = ? WHERE id = ?', [
      isFavorite ? 1 : 0,
      courseId,
    ]);
  }
}
