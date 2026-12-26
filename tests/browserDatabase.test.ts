/** @jest-environment node */
import initSqlJs from 'sql.js/dist/sql-asm.js';
import { createDevAuthService } from '@/infrastructure/auth/devAuthService';
import { MIGRATIONS, runMigrations } from '@/infrastructure/database/sqlite';
import {
  openBrowserDatabase,
  type FileStore,
} from '@/infrastructure/database/sqlite/browserAdapter';
import { devSessionMemory } from '@/infrastructure/database/sqlite/deviceId';

const meta = `INSERT INTO local_meta (key, value) VALUES (?, 'x')`;

describe('browser database', () => {
  let disk: Uint8Array | null;
  let failing: boolean;
  const store: FileStore = {
    load: async () => disk,
    save: async (file) => {
      if (failing) throw new Error('quota');
      disk = file.slice();
    },
  };
  const open = async () => {
    const db = await openBrowserDatabase(await initSqlJs(), store);
    await runMigrations(db, MIGRATIONS);
    return db;
  };
  const keys = async (db: Awaited<ReturnType<typeof open>>) =>
    (await db.all<{ key: string }>('SELECT key FROM local_meta ORDER BY key')).map((r) => r.key);
  beforeEach(() => {
    disk = null;
    failing = false;
  });

  it('has everything after a reload, and keeps enforcing foreign keys', async () => {
    const db = await open();
    await db.transaction(async (tx) => {
      await tx.run(meta, ['a']);
      await tx.run(meta, ['b']);
    });
    expect(await keys(await open())).toEqual(['a', 'b']);
    await expect(
      db.run(`INSERT INTO round_teams (id, round_id, name) VALUES ('t', 'missing', 'T')`),
    ).rejects.toThrow(/FOREIGN KEY/);
  });

  it('undoes a change it could not store, and says so', async () => {
    const db = await open();
    await db.run(meta, ['a']);
    failing = true;
    await expect(db.run(meta, ['b'])).rejects.toThrow('quota');
    await expect(db.transaction((tx) => tx.run(meta, ['c']))).rejects.toThrow('quota');
    expect(await keys(db)).toEqual(['a']);
    failing = false;
    await db.run(meta, ['d']);
    expect(await keys(await open())).toEqual(['a', 'd']);
  });

  it('keeps other work out of a transaction that rolls back', async () => {
    const db = await open();
    const failed = db.transaction(async (tx) => {
      await tx.run(meta, ['a']);
      await Promise.resolve();
      throw new Error('stop');
    });
    const outside = db.run(meta, ['b']);
    await expect(failed).rejects.toThrow('stop');
    await outside;
    expect(await keys(db)).toEqual(['b']);
  });

  it('keeps the golfer signed in after a reload, until they sign out', async () => {
    const start = async () => {
      const db = await open();
      return createDevAuthService(() => 'user-1', undefined, devSessionMemory(db));
    };
    const auth = await start();
    await auth.signUpWithEmail('jp@example.com', 'secret-password');
    expect((await (await start()).getSession())?.user.id).toBe('user-1');
    expect(new TextDecoder().decode(disk!)).not.toContain('secret-password');
    await auth.signOut();
    expect(await (await start()).getSession()).toBeNull();
  });
});
