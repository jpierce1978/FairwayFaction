import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openExpoDatabase } from '@/infrastructure/database/sqlite/expoAdapter';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';

/**
 * Stands in for the native half of expo-sqlite 58, whose `withExclusiveTransactionAsync` opens a
 * second connection and runs BEGIN, the task and COMMIT on it. SQLite itself is real, so its
 * locks are too.
 */
jest.mock('expo-sqlite', () => {
  const { DatabaseSync: Native } = jest.requireActual('node:sqlite');
  const connect = (path: string) => {
    const native: DatabaseSync = new Native(path, { timeout: 0 });
    // Every call crosses to native code and back, so other work can run in between.
    const later = async <T>(work: () => T) => {
      await new Promise((resolve) => setImmediate(resolve));
      return work();
    };
    return {
      execAsync: (sql: string) => later(() => native.exec(sql)),
      runAsync: (sql: string, params: string[]) =>
        later(() => ({ changes: Number(native.prepare(sql).run(...params).changes) })),
      getAllAsync: (sql: string, params: string[]) =>
        later(() => native.prepare(sql).all(...params)),
      getFirstAsync: (sql: string, params: string[]) =>
        later(() => native.prepare(sql).get(...params) ?? null),
      closeAsync: () => later(() => native.close()),
    };
  };
  return {
    openDatabaseAsync: async (path: string) => ({
      ...connect(path),
      async withExclusiveTransactionAsync(task: (txn: unknown) => Promise<void>) {
        const txn = connect(path);
        try {
          await txn.execAsync('BEGIN');
          await task(txn);
          await txn.execAsync('COMMIT');
        } catch (e) {
          await txn.execAsync('ROLLBACK').catch(() => undefined);
          throw e;
        } finally {
          await txn.closeAsync();
        }
      },
    }),
  };
});

describe('the on-device database', () => {
  let folder: string;
  let db: SqlDatabase;
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'ff-db-'));
    db = await openExpoDatabase(join(folder, 'phone.db'));
    await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER NOT NULL)');
    await db.run('INSERT INTO t VALUES (1, 0)');
  });
  afterEach(async () => {
    await db.close();
    rmSync(folder, { recursive: true });
  });
  const addOne = () =>
    db.transaction(async (tx) => {
      const row = await tx.get<{ n: number }>('SELECT n FROM t WHERE id = 1');
      await tx.run('UPDATE t SET n = ? WHERE id = 1', [row!.n + 1]);
    });

  it('saves changes that arrive at the same moment one after another, losing none', async () => {
    await Promise.all(Array.from({ length: 10 }, addOne));
    expect(await db.get('SELECT n FROM t WHERE id = 1')).toEqual({ n: 10 });
  });

  it('lets a setting be saved while a score is', async () => {
    await Promise.all([addOne(), db.run('INSERT INTO t VALUES (2, 5)'), addOne()]);
    expect(await db.all('SELECT n FROM t ORDER BY id')).toEqual([{ n: 2 }, { n: 5 }]);
  });

  it('a change that fails is rolled back and does not hold up the next', async () => {
    const failing = db.transaction(async (tx) => {
      await tx.run('UPDATE t SET n = 99');
      throw new Error('stop');
    });
    const next = addOne();
    await expect(failing).rejects.toThrow('stop');
    await next;
    expect(await db.get('SELECT n FROM t WHERE id = 1')).toEqual({ n: 1 });
  });
});
