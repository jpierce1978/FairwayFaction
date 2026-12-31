import { DEFAULT_STROKE_PLAY_CONFIG, STROKE_PLAY_KEY } from '@/games/stroke-play';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { asId, type RoundId, type UserId } from '@/types/ids';

/**
 * Early test builds offered a sample round on Home ("Simulate active round"). It is no longer
 * created, but a phone may hold one with real scores in it, so it stays readable (D-75).
 */
export const PRACTICE_ROUND_ID = asId<'RoundId'>('00000000-0000-4000-8000-0000000000a1') as RoundId;

export function isPracticeRound(roundId: string): boolean {
  return __DEV__ && roundId === PRACTICE_ROUND_ID;
}

/** Its round, course and guests stay out of real round setup, because they never sync. */
export function isPracticeData(id: string): boolean {
  return __DEV__ && (id === PRACTICE_ROUND_ID || id.startsWith('dev-'));
}

/**
 * Hands the round to whoever is signed in, and scores it as Stroke Play in place of the
 * placeholder "Low Total (sample)" game. Scores are not touched. Does nothing without the round.
 */
export async function updatePracticeRound(db: SqlDatabase, userId: UserId): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.run('UPDATE rounds SET created_by = ? WHERE id = ?', [userId, PRACTICE_ROUND_ID]);
    await tx.run('UPDATE round_players SET user_id = ? WHERE id = ? AND round_id = ?', [
      userId,
      'dev-player-0',
      PRACTICE_ROUND_ID,
    ]);
    await tx.run(
      `UPDATE game_instances
       SET game_definition_key = ?, game_definition_version = 1, configuration = ?
       WHERE round_id = ? AND game_definition_key = 'sample-low-total'`,
      [STROKE_PLAY_KEY, JSON.stringify(DEFAULT_STROKE_PLAY_CONFIG), PRACTICE_ROUND_ID],
    );
  });
}
