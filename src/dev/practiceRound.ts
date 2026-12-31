import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { LOW_TOTAL_KEY } from '@/games/sample/lowTotal';
import type { UserId } from '@/types/ids';
import { MOCK_ACTIVE_ROUND_ID } from './mockData';

/**
 * DEVELOPMENT DATA ONLY. A made-up course and foursome behind Home's "Simulate active round",
 * so score entry can be tried without setting up a round. Rows are inserted without queued
 * mutations because the round itself must never sync.
 */
const COURSE = 'dev-course';
const TEE = 'dev-tee-white';
const GROUP = 'dev-group-1';
const PARS = [4, 5, 3, 4, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 4, 5];
const STROKE_INDEX = [7, 3, 15, 1, 11, 8, 17, 5, 13, 10, 2, 18, 6, 12, 4, 16, 9, 14];
const YARDS_BY_PAR: Record<number, number> = { 3: 165, 4: 385, 5: 510 };
const GUESTS = ['Paul', 'Leah', 'Enrique'];

export function isPracticeRound(roundId: string): boolean {
  return __DEV__ && roundId === MOCK_ACTIVE_ROUND_ID;
}

/** Its round, course and guests stay out of real round setup, because they never sync. */
export function isPracticeData(id: string): boolean {
  return __DEV__ && (id === MOCK_ACTIVE_ROUND_ID || id.startsWith('dev-'));
}

/** Create the practice round once; scores already entered in it are kept. */
export async function ensurePracticeRound(db: SqlDatabase, userId: UserId): Promise<void> {
  await db.transaction(async (tx) => {
    const existing = await tx.get('SELECT id FROM rounds WHERE id = ?', [MOCK_ACTIVE_ROUND_ID]);
    if (existing) {
      // The dev auth mock issues a new user id every launch; hand the round to whoever is here now.
      await tx.run('UPDATE rounds SET created_by = ? WHERE id = ?', [userId, MOCK_ACTIVE_ROUND_ID]);
      await tx.run('UPDATE round_players SET user_id = ? WHERE id = ?', [userId, 'dev-player-0']);
      return;
    }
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
      [MOCK_ACTIVE_ROUND_ID, COURSE, userId, new Date().toISOString()],
    );
    const addPlayer = (i: number, name: string, user: string | null, guest: string | null) =>
      tx.run(
        `INSERT INTO round_players
           (id, round_id, user_id, guest_profile_id, display_name_snapshot, tee_id, scoring_group_id, start_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [`dev-player-${i}`, MOCK_ACTIVE_ROUND_ID, user, guest, name, TEE, GROUP, i],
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
      [MOCK_ACTIVE_ROUND_ID, LOW_TOTAL_KEY],
    );
  });
}
