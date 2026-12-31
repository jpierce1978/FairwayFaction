import { parsePuttTracking, type PuttTracking } from '@/domains/scoring/putts';
import type { UserId } from '@/types/ids';
import type { SqlDatabase } from './types';

const keyFor = (userId: UserId) => `putt_tracking:${userId}`;

/** Whose putts this golfer enters. Kept on this phone, and remembered from round to round. */
export async function loadPuttTracking(db: SqlDatabase, userId: UserId): Promise<PuttTracking> {
  const row = await db.get<{ value: string }>('SELECT value FROM local_meta WHERE key = ?', [
    keyFor(userId),
  ]);
  return parsePuttTracking(row?.value);
}

export async function savePuttTracking(
  db: SqlDatabase,
  userId: UserId,
  value: PuttTracking,
): Promise<void> {
  await db.run('INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)', [
    keyFor(userId),
    value,
  ]);
}
