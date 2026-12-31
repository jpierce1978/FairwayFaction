import { isGreenKind, type CoursePoint, type PointKind } from '@/domains/courses/holeDistances';
import { asId, type CourseId, type UserId } from '@/types/ids';
import { systemClock, type Clock } from '@/utils/clock';
import type { IdGenerator } from '@/utils/ids';
import type { SqlDatabase } from '../types';

interface PointRow {
  id: string;
  hole_id: string;
  kind: PointKind;
  latitude: number;
  longitude: number;
  accuracy_meters: number;
  marked_at: string;
}

const mapKey = (courseId: CourseId) => `course_map:${courseId}`;

/** Points a golfer marked, and which mapped course supplies the rest. Never queued for sync (D-93). */
export class CoursePointRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly generateId: IdGenerator,
    private readonly clock: Clock = systemClock,
  ) {}

  async list(courseId: CourseId): Promise<CoursePoint[]> {
    const rows = await this.db.all<PointRow>(
      `SELECT p.id, p.hole_id, p.kind, p.latitude, p.longitude, p.accuracy_meters, p.marked_at
       FROM course_points p JOIN holes h ON h.id = p.hole_id
       WHERE h.course_id = ? ORDER BY p.marked_at, p.id`,
      [courseId],
    );
    return rows.map((row) => ({
      id: row.id,
      holeId: asId<'HoleId'>(row.hole_id),
      kind: row.kind,
      point: { latitude: row.latitude, longitude: row.longitude },
      accuracyMeters: row.accuracy_meters,
      markedAt: row.marked_at,
    }));
  }

  async mark(
    input: Pick<CoursePoint, 'holeId' | 'kind' | 'point' | 'accuracyMeters'>,
    markedBy: UserId,
  ): Promise<CoursePoint> {
    const point = { ...input, id: this.generateId(), markedAt: this.clock() };
    await this.save(point, markedBy);
    return point;
  }

  /** Also puts back a removed point. A green point takes the place of the one marked before it. */
  async save(point: CoursePoint, markedBy: UserId): Promise<void> {
    await this.db.transaction(async (tx) => {
      if (isGreenKind(point.kind))
        await tx.run('DELETE FROM course_points WHERE hole_id = ? AND kind = ?', [
          point.holeId,
          point.kind,
        ]);
      await tx.run(
        `INSERT INTO course_points
           (id, hole_id, kind, latitude, longitude, accuracy_meters, marked_at, marked_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          point.id,
          point.holeId,
          point.kind,
          point.point.latitude,
          point.point.longitude,
          point.accuracyMeters,
          point.markedAt,
          markedBy,
        ],
      );
    });
  }

  async remove(id: string): Promise<void> {
    await this.db.run('DELETE FROM course_points WHERE id = ?', [id]);
  }

  /** The mapped course picked for this one; null when the golfer has not said. */
  async mapChoice(courseId: CourseId): Promise<string | null> {
    const row = await this.db.get<{ value: string }>('SELECT value FROM local_meta WHERE key = ?', [
      mapKey(courseId),
    ]);
    return row?.value ?? null;
  }

  async chooseMap(courseId: CourseId, choice: string): Promise<void> {
    await this.db.run('INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)', [
      mapKey(courseId),
      choice,
    ]);
  }
}
