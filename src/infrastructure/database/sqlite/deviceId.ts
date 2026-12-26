import type { AuthSession } from '@/infrastructure/auth/authService';
import type { SessionMemory } from '@/infrastructure/auth/devAuthService';
import { asId, type DeviceId } from '@/types/ids';
import type { IdGenerator } from '@/utils/ids';
import type { SqlDatabase } from './types';

/** Stable per-install identifier used to attribute scores and mutations to a device. */
export async function getOrCreateDeviceId(
  db: SqlDatabase,
  generate: IdGenerator,
): Promise<DeviceId> {
  const existing = await db.get<{ value: string }>(
    `SELECT value FROM local_meta WHERE key = 'device_id'`,
  );
  if (existing) return asId<'DeviceId'>(existing.value);
  const id = generate();
  // INSERT OR IGNORE then re-read: safe if two callers race on first launch.
  await db.run(`INSERT OR IGNORE INTO local_meta (key, value) VALUES ('device_id', ?)`, [id]);
  const row = await db.get<{ value: string }>(
    `SELECT value FROM local_meta WHERE key = 'device_id'`,
  );
  return asId<'DeviceId'>(row!.value);
}

const DEV_SESSION_KEY = 'dev_session';

/** DEVELOPMENT AUTH ONLY: closing the app or reloading the page mid-round keeps the golfer signed in. */
export function devSessionMemory(db: SqlDatabase): SessionMemory {
  return {
    async load() {
      const row = await db.get<{ value: string }>('SELECT value FROM local_meta WHERE key = ?', [
        DEV_SESSION_KEY,
      ]);
      return row ? (JSON.parse(row.value) as AuthSession) : null;
    },
    async save(session) {
      if (session)
        await db.run('INSERT OR REPLACE INTO local_meta (key, value) VALUES (?, ?)', [
          DEV_SESSION_KEY,
          JSON.stringify(session),
        ]);
      else await db.run('DELETE FROM local_meta WHERE key = ?', [DEV_SESSION_KEY]);
    },
  };
}

/** DEVELOPMENT AUTH ONLY: the same mock account keeps its rounds when the app is reopened. */
export async function getOrCreateDevUserId(
  db: SqlDatabase,
  email: string,
  generate: IdGenerator,
): Promise<string> {
  const key = `dev_user_id:${email}`;
  await db.run('INSERT OR IGNORE INTO local_meta (key, value) VALUES (?, ?)', [key, generate()]);
  const row = await db.get<{ value: string }>('SELECT value FROM local_meta WHERE key = ?', [key]);
  return row!.value;
}
