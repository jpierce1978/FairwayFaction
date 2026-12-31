import { CLUBS, clubsIn, DEFAULT_BAG, type ClubId, type SavedShot } from '@/domains/rounds/clubs';
import type { ActiveShot } from '@/domains/rounds/shotTracking';
import type { RoundPlayerId, UserId } from '@/types/ids';
import type { IdGenerator } from '@/utils/ids';
import type { SqlDatabase } from '../types';

interface ShotRow {
  id: string;
  round_id: string;
  round_player_id: string;
  hole_id: string;
  start_latitude: number;
  start_longitude: number;
  start_accuracy_meters: number | null;
  started_at_ms: number;
  club: string | null;
  end_latitude: number;
  end_longitude: number;
  end_accuracy_meters: number | null;
  ended_at_ms: number;
  distance_yards: number;
  accuracy_sum_meters: number;
  saved_at_ms: number;
  counts: 0 | 1;
}

export interface PlayerShots {
  /** Started, and waiting for the golfer to reach the ball. */
  inPlay: ActiveShot | null;
  /** In the order they were hit. */
  saved: SavedShot[];
}

/** A shot with where it was played, for My Bag. */
export interface BagShot extends SavedShot {
  courseName: string;
  holeNumber: number;
}

const toActive = (row: ShotRow): ActiveShot => ({
  id: row.id,
  context: { roundId: row.round_id, roundPlayerId: row.round_player_id, holeId: row.hole_id },
  start: {
    point: { latitude: row.start_latitude, longitude: row.start_longitude },
    measuredAtMs: row.started_at_ms,
    horizontalAccuracyMeters: row.start_accuracy_meters,
  },
});

const toSaved = (row: ShotRow & { club: string }): SavedShot => ({
  shot: {
    ...toActive(row),
    end: {
      point: { latitude: row.end_latitude, longitude: row.end_longitude },
      measuredAtMs: row.ended_at_ms,
      horizontalAccuracyMeters: row.end_accuracy_meters,
    },
    distanceYards: row.distance_yards,
    endpointAccuracySumMeters: row.accuracy_sum_meters,
    club: row.club,
    savedAtMs: row.saved_at_ms,
  },
  counts: row.counts === 1,
});

const hasClub = <T extends ShotRow>(row: T): row is T & { club: string } => row.club !== null;
const bagKey = (userId: UserId) => `golf_bag:${userId}`;

/** Tracked shots and the golfer's bag. Never queued for sync, and never touches a score (D-96). */
export class ShotRepository {
  constructor(
    private readonly db: SqlDatabase,
    readonly generateId: IdGenerator,
  ) {}

  async forPlayer(playerId: RoundPlayerId): Promise<PlayerShots> {
    const rows = await this.db.all<ShotRow>(
      'SELECT * FROM shots WHERE round_player_id = ? ORDER BY started_at_ms, id',
      [playerId],
    );
    const inPlay = rows.find((row) => !hasClub(row));
    return { inPlay: inPlay ? toActive(inPlay) : null, saved: rows.filter(hasClub).map(toSaved) };
  }

  /** Every saved shot by this golfer, newest first. */
  async forUser(userId: UserId): Promise<BagShot[]> {
    const rows = await this.db.all<ShotRow & { course_name: string; hole_number: number }>(
      `SELECT s.*, c.name AS course_name, h.hole_number
       FROM shots s
       JOIN round_players p ON p.id = s.round_player_id
       JOIN holes h ON h.id = s.hole_id
       JOIN courses c ON c.id = h.course_id
       WHERE p.user_id = ? AND s.club IS NOT NULL
       ORDER BY s.saved_at_ms DESC, s.id`,
      [userId],
    );
    return rows.filter(hasClub).map((row) => ({
      ...toSaved(row),
      courseName: row.course_name,
      holeNumber: row.hole_number,
    }));
  }

  /** Locks the start. Also takes a saved shot back to being in play. Only one can be. */
  async putInPlay({ id, context, start }: ActiveShot): Promise<void> {
    await this.db.run(
      `INSERT INTO shots (id, round_id, round_player_id, hole_id, start_latitude, start_longitude,
                          start_accuracy_meters, started_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET club = NULL, end_latitude = NULL, end_longitude = NULL,
         end_accuracy_meters = NULL, ended_at_ms = NULL, distance_yards = NULL,
         accuracy_sum_meters = NULL, saved_at_ms = NULL, counts = 1`,
      [
        id,
        context.roundId,
        context.roundPlayerId,
        context.holeId,
        start.point.latitude,
        start.point.longitude,
        start.horizontalAccuracyMeters,
        start.measuredAtMs,
      ],
    );
  }

  /** Saving the same shot again changes it, and never adds a second one. */
  async save({ shot, counts }: SavedShot): Promise<void> {
    const { id, context, start, end } = shot;
    await this.db.run(
      `INSERT INTO shots (id, round_id, round_player_id, hole_id, start_latitude, start_longitude,
                          start_accuracy_meters, started_at_ms, club, end_latitude, end_longitude,
                          end_accuracy_meters, ended_at_ms, distance_yards, accuracy_sum_meters,
                          saved_at_ms, counts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET club = excluded.club, end_latitude = excluded.end_latitude,
         end_longitude = excluded.end_longitude, end_accuracy_meters = excluded.end_accuracy_meters,
         ended_at_ms = excluded.ended_at_ms, distance_yards = excluded.distance_yards,
         accuracy_sum_meters = excluded.accuracy_sum_meters, saved_at_ms = excluded.saved_at_ms,
         counts = excluded.counts`,
      [
        id,
        context.roundId,
        context.roundPlayerId,
        context.holeId,
        start.point.latitude,
        start.point.longitude,
        start.horizontalAccuracyMeters,
        start.measuredAtMs,
        shot.club,
        end.point.latitude,
        end.point.longitude,
        end.horizontalAccuracyMeters,
        end.measuredAtMs,
        shot.distanceYards,
        shot.endpointAccuracySumMeters,
        shot.savedAtMs,
        counts ? 1 : 0,
      ],
    );
  }

  async remove(id: string): Promise<void> {
    await this.db.run('DELETE FROM shots WHERE id = ?', [id]);
  }

  async bag(userId: UserId): Promise<ClubId[]> {
    const row = await this.db.get<{ value: string }>('SELECT value FROM local_meta WHERE key = ?', [
      bagKey(userId),
    ]);
    return row ? clubsIn(JSON.parse(row.value) as string[]).map((c) => c.id) : [...DEFAULT_BAG];
  }

  async saveBag(userId: UserId, bag: readonly ClubId[]): Promise<void> {
    const inOrder = CLUBS.filter((c) => bag.includes(c.id)).map((c) => c.id);
    await this.db.run('INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)', [
      bagKey(userId),
      JSON.stringify(inOrder),
    ]);
  }
}
