import type { Database, SqlJsStatic } from 'sql.js';
import type { SqlDatabase, SqlExecutor, SqlParams, SqlValue } from './types';

/** Where the whole database file is kept between visits. `save` resolves only once it is durable. */
export interface FileStore {
  load(): Promise<Uint8Array | null>;
  save(file: Uint8Array): Promise<void>;
}

/**
 * SqlDatabase for the browser beta: SQLite in memory, with the whole file saved after every change.
 * A write resolves only after the file is stored, and one that could not be stored is undone, so
 * the app never shows a score as saved when a reload would lose it.
 */
export async function openBrowserDatabase(
  sqlite: SqlJsStatic,
  store: FileStore,
): Promise<SqlDatabase> {
  let saved = await store.load();
  let db: Database;
  const open = (file: Uint8Array | null) => {
    db = new sqlite.Database(file);
    db.exec('PRAGMA foreign_keys = ON;');
  };
  open(saved);

  const query = <T>(sql: string, params: SqlParams = []): T[] => {
    const statement = db.prepare(sql);
    try {
      statement.bind([...params]);
      const rows: T[] = [];
      while (statement.step()) rows.push(statement.getAsObject() as T);
      return rows;
    } finally {
      statement.free();
    }
  };
  const direct: SqlExecutor = {
    async run(sql, params: SqlParams = []) {
      db.run(sql, [...params] as SqlValue[]);
      return { changes: db.getRowsModified() };
    },
    all: async <T>(sql: string, params?: SqlParams) => query<T>(sql, params),
    get: async <T>(sql: string, params?: SqlParams) => query<T>(sql, params)[0] ?? null,
    async exec(sql) {
      db.exec(sql);
    },
  };

  const persist = async () => {
    const file = db.export();
    // Exporting reopens the connection, which forgets its pragmas.
    db.exec('PRAGMA foreign_keys = ON;');
    try {
      await store.save(file);
      saved = file;
    } catch (e) {
      db.close();
      open(saved);
      throw e;
    }
  };

  // One thing at a time: with a single connection, anything else would join an open transaction.
  let tail: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work, work);
    tail = next.catch(() => undefined);
    return next;
  };
  return {
    run: (sql, params) =>
      inTurn(async () => {
        const result = await direct.run(sql, params);
        await persist();
        return result;
      }),
    exec: (sql) =>
      inTurn(async () => {
        await direct.exec(sql);
        await persist();
      }),
    all: <T>(sql: string, params?: SqlParams) => inTurn(() => direct.all<T>(sql, params)),
    get: <T>(sql: string, params?: SqlParams) => inTurn(() => direct.get<T>(sql, params)),
    transaction: <T>(fn: (tx: SqlExecutor) => Promise<T>) =>
      inTurn(async () => {
        db.exec('BEGIN');
        let result: T;
        try {
          result = await fn(direct);
          db.exec('COMMIT');
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
        await persist();
        return result;
      }),
    close: () => inTurn(async () => db.close()),
  };
}
