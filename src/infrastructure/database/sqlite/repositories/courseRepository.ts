import {
  PAR_CHOICES,
  validateNewCourse,
  type CourseDetails,
  type NewCourseInput,
} from '@/domains/courses/setup';
import type { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { JsonObject } from '@/types/common';
import { asId, type HoleId, type UserId } from '@/types/ids';
import type { IdGenerator } from '@/utils/ids';
import type { SqlDatabase } from '../types';

interface CourseHoleRow {
  course_id: string;
  name: string;
  location: string | null;
  timezone: string;
  number_of_holes: 9 | 18;
  hole_id: string;
  hole_number: number;
  par: number;
}

export class InvalidCourseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidCourseError';
  }
}

/** A finished round used this par, so changing it would rewrite that round's result. */
export class ParLockedError extends Error {
  constructor() {
    super('A finished round used this par.');
    this.name = 'ParLockedError';
  }
}

export class CourseRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly queue: MutationQueue,
    private readonly generateId: IdGenerator,
  ) {}

  /** Every course on this phone that has its holes, by name. */
  async list(): Promise<CourseDetails[]> {
    const rows = await this.db.all<CourseHoleRow>(
      `SELECT c.id AS course_id, c.name, c.location, c.timezone, c.number_of_holes,
              h.id AS hole_id, h.hole_number, h.par
       FROM courses c JOIN holes h ON h.course_id = c.id
       ORDER BY c.name COLLATE NOCASE, c.id, h.hole_number`,
    );
    const courses = new Map<string, CourseDetails>();
    for (const row of rows) {
      const id = asId<'CourseId'>(row.course_id);
      let details = courses.get(id);
      if (!details) {
        const course = {
          id,
          name: row.name,
          location: row.location,
          timezone: row.timezone,
          numberOfHoles: row.number_of_holes,
        };
        details = { course, holes: [] };
        courses.set(id, details);
      }
      details.holes.push({
        id: asId<'HoleId'>(row.hole_id),
        courseId: id,
        holeNumber: row.hole_number,
        par: row.par,
      });
    }
    return [...courses.values()];
  }

  /** Corrects one hole's par for every open round on the course. */
  async setPar(holeId: HoleId, par: number): Promise<void> {
    if (!PAR_CHOICES.some((choice) => choice === par))
      throw new InvalidCourseError('Choose a par from 3 to 6.');
    await this.db.transaction(async (tx) => {
      const hole = await tx.get<{ course_id: string; hole_number: number; finished: number }>(
        `SELECT h.course_id, h.hole_number, EXISTS (
           SELECT 1 FROM rounds r WHERE r.course_id = h.course_id AND r.status = 'COMPLETE'
         ) AS finished
         FROM holes h WHERE h.id = ?`,
        [holeId],
      );
      if (!hole) throw new InvalidCourseError('This hole is not on this phone.');
      if (hole.finished) throw new ParLockedError();
      await tx.run('UPDATE holes SET par = ? WHERE id = ?', [par, holeId]);
      await this.queue.enqueue(tx, {
        entityType: 'hole',
        entityId: holeId,
        operation: 'UPSERT',
        payload: { id: holeId, courseId: hole.course_id, holeNumber: hole.hole_number, par },
      });
    });
  }

  /** The course, its holes and their sync mutations commit together. */
  async create(
    input: NewCourseInput & { timezone: string; createdBy: UserId },
  ): Promise<CourseDetails> {
    const validation = validateNewCourse(input);
    if (!validation.valid)
      throw new InvalidCourseError(validation.issues[0]?.message ?? 'Invalid course');

    const id = asId<'CourseId'>(this.generateId());
    const details: CourseDetails = {
      course: {
        id,
        name: input.name.trim(),
        location: null,
        timezone: input.timezone,
        numberOfHoles: input.numberOfHoles,
      },
      holes: input.pars.map((par, i) => ({
        id: asId<'HoleId'>(this.generateId()),
        courseId: id,
        holeNumber: i + 1,
        par,
      })),
    };
    await this.db.transaction(async (tx) => {
      const { course, holes } = details;
      await tx.run(
        'INSERT INTO courses (id, name, location, timezone, number_of_holes) VALUES (?, ?, ?, ?, ?)',
        [course.id, course.name, course.location, course.timezone, course.numberOfHoles],
      );
      await this.queue.enqueue(tx, {
        entityType: 'course',
        entityId: course.id,
        operation: 'UPSERT',
        // The cloud only accepts a course from the person who added it.
        payload: { ...course, createdBy: input.createdBy },
      });
      for (const hole of holes) {
        await tx.run('INSERT INTO holes (id, course_id, hole_number, par) VALUES (?, ?, ?, ?)', [
          hole.id,
          hole.courseId,
          hole.holeNumber,
          hole.par,
        ]);
        await this.queue.enqueue(tx, {
          entityType: 'hole',
          entityId: hole.id,
          operation: 'UPSERT',
          payload: hole as unknown as JsonObject,
        });
      }
    });
    return details;
  }
}
