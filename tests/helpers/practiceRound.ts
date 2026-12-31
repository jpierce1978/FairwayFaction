import { LOW_TOTAL_KEY } from './lowTotal';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';

import type { UserId } from '@/types/ids';
import { PRACTICE_ROUND_ID } from '@/dev/practiceRound';

const COURSE = 'dev-course';
const TEE = 'dev-tee-white';
const GROUP = 'dev-group-1';
const PARS = [4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const STROKE_INDEX = [7, 3, 15, 1, 11, 8, 17, 5, 13, 10, 2, 18, 6, 12, 4, 16, 9, 14];
const YARDS_BY_PAR: Record<number, number> = { 3: 165, 4: 385, 5: 510 };
const GUESTS = ['Paul', 'Leah', 'Enrique'];

/**
 * The sample round exactly as versions before D-75 saved it on a phone, sample game included.
 * The app no longer creates it, but phones still have it.
 */
export async function seedOldPracticeRound(db: SqlDatabase, userId: UserId): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT OR IGNORE INTO courses (id, name, timezone, number_of_holes) VALUES (?, ?, ?, 18)`,
      [COURSE, 'Practice Course', 'America/Chicago'],
    );
    await tx.run(
      `INSERT OR IGNORE INTO course_tees (id, course_id, name, color, rating, slope, total_yardage)
       VALUES (?, ?, 'White Tees', 'white', 70, 120, ?)`,
      [TEE, COURSE, PARS.reduce((sum, par) => sum + YARDS_BY_PAR[par]!, 0)],
    );
    for (const [i, par] of PARS.entries()) {
      const hole = `dev-hole-${i + 1}`;
      await tx.run(
        'INSERT OR IGNORE INTO holes (id, course_id, hole_number, par) VALUES (?, ?, ?, ?)',
        [hole, COURSE, i + 1, par],
      );
      await tx.run(
        `INSERT OR IGNORE INTO tee_holes (course_tee_id, hole_id, yardage, handicap_index)
         VALUES (?, ?, ?, ?)`,
        [TEE, hole, YARDS_BY_PAR[par]!, STROKE_INDEX[i]!],
      );
    }
    await tx.run(
      `INSERT INTO rounds (id, course_id, status, created_by, started_at)
       VALUES (?, ?, 'ACTIVE', ?, ?)`,
      [PRACTICE_ROUND_ID, COURSE, userId, new Date().toISOString()],
    );
    const addPlayer = (i: number, name: string, user: string | null, guest: string | null) =>
      tx.run(
        `INSERT INTO round_players
           (id, round_id, user_id, guest_profile_id, display_name_snapshot, tee_id, scoring_group_id, start_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [`dev-player-${i}`, PRACTICE_ROUND_ID, user, guest, name, TEE, GROUP, i],
      );
    await addPlayer(0, 'JP', userId, null);
    for (const [i, name] of GUESTS.entries()) {
      const guest = `dev-guest-${i + 1}`;
      await tx.run(
        'INSERT OR IGNORE INTO guest_profiles (id, display_name, created_by) VALUES (?, ?, ?)',
        [guest, name, userId],
      );
      await addPlayer(i + 1, name, null, guest);
    }
    await tx.run(
      `INSERT INTO game_instances
         (id, round_id, game_definition_key, game_definition_version, configuration, status)
       VALUES ('dev-game-1', ?, ?, 1, '{"unitsForWin":1}', 'ACTIVE')`,
      [PRACTICE_ROUND_ID, LOW_TOTAL_KEY],
    );
  });
}
