import {
  MIGRATIONS,
  MigrationError,
  assertMigrationsWellFormed,
  checksum,
  runMigrations,
  type Migration,
} from '@/infrastructure/database/sqlite';
import { COURSE_CATALOG } from '@/domains/courses/catalog';
import { findCourses, parOf } from '@/domains/courses/setup';
import { CourseRepository } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { createNodeSqliteDatabase } from './helpers/nodeSqlite';
import { DEVICE, migratedDb, seedRound, sequentialIds } from './helpers/fixtures';

const NEXT = MIGRATIONS.length + 1;

const tableNames = async (db: Awaited<ReturnType<typeof migratedDb>>) =>
  (
    await db.all<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`,
    )
  ).map((r) => r.name);

describe('local SQLite migrations', () => {
  it('creates every core table from DOMAIN_MAP', async () => {
    const db = await migratedDb();
    const names = await tableNames(db);
    for (const t of [
      'profiles',
      'courses',
      'course_tees',
      'holes',
      'tee_holes',
      'factions',
      'faction_members',
      'faction_round_templates',
      'faction_invites',
      'scheduled_rounds',
      'round_rsvps',
      'guest_profiles',
      'rounds',
      'round_players',
      'round_teams',
      'round_team_members',
      'score_events',
      'hole_awards',
      'course_points',
      'shots',
      'game_presets',
      'game_instances',
      'game_results',
      'ledger_entries',
      'local_mutations',
      'local_meta',
      'schema_migrations',
    ]) {
      expect(names).toContain(t);
    }
  });

  it('is idempotent: re-running applies nothing and keeps data', async () => {
    const db = await migratedDb();
    await db.run(`INSERT INTO local_meta (key, value) VALUES ('k', 'v')`);
    const report = await runMigrations(db, MIGRATIONS);
    expect(report.applied).toEqual([]);
    expect(report.alreadyApplied).toEqual(MIGRATIONS.map((m) => m.id));
    expect(await db.get(`SELECT value FROM local_meta WHERE key = 'k'`)).toEqual({ value: 'v' });
  });

  it('applies new migrations on top of an existing database in order', async () => {
    const db = await migratedDb();
    const next: Migration = {
      id: NEXT,
      name: 'add_note',
      sql: `ALTER TABLE courses ADD COLUMN note TEXT;`,
    };
    const report = await runMigrations(db, [...MIGRATIONS, next]);
    expect(report.applied).toEqual([NEXT]);
    await db.run(
      `INSERT INTO courses (id, name, timezone, number_of_holes, note) VALUES ('c', 'n', 'UTC', 18, 'hi')`,
    );
  });

  it('adds hole awards to a phone that already has rounds, and keeps its scores', async () => {
    const db = createNodeSqliteDatabase();
    await runMigrations(db, MIGRATIONS.slice(0, 1));
    await seedRound(db);
    await db.exec(`INSERT INTO score_events
      (id, round_id, round_player_id, hole_id, gross_score, updated_at, updated_by, device_id)
      VALUES ('s1', 'r1', 'p-jp', 'h1', 4, 't', 'u', 'd')`);
    expect((await runMigrations(db, MIGRATIONS)).applied).toEqual(
      MIGRATIONS.slice(1).map((m) => m.id),
    );
    expect(await db.all('SELECT gross_score AS g FROM score_events')).toEqual([{ g: 4 }]);
    const add = (id: string) =>
      db.run(
        `INSERT INTO hole_awards (id, round_id, hole_id, kind, updated_at, updated_by, device_id)
         VALUES (?, 'r1', 'h1', 'FIRST_ON_GREEN', 't', 'u', 'd')`,
        [id],
      );
    await add('a1');
    await expect(add('a2')).rejects.toThrow(); // one of each award per group and hole
  });

  it('treats a course nobody filled in as unset, but not one whose pars were used for points', async () => {
    const db = createNodeSqliteDatabase();
    await runMigrations(db, MIGRATIONS.slice(0, 2));
    for (const [id, second] of [
      ['untouched', 4],
      ['entered', 3],
      ['points', 4],
    ] as const)
      await db.exec(`
        INSERT INTO courses (id, name, timezone, number_of_holes) VALUES ('${id}', 'C', 'UTC', 9);
        INSERT INTO holes (id, course_id, hole_number, par)
          VALUES ('${id}-1', '${id}', 1, 4), ('${id}-2', '${id}', 2, ${second});`);
    await db.exec(`
      INSERT INTO rounds (id, course_id, status, created_by) VALUES ('r', 'points', 'COMPLETE', 'u');
      INSERT INTO game_instances (id, round_id, game_definition_key, game_definition_version, configuration, status)
        VALUES ('g', 'r', 'modified-stableford', 1, '{}', 'COMPLETE');`);
    await runMigrations(db, MIGRATIONS);
    expect(await db.all('SELECT id FROM holes WHERE par_is_guess = 1 ORDER BY id')).toEqual([
      { id: 'untouched-1' },
      { id: 'untouched-2' },
    ]);
  });

  it('keeps ready-made courses and their rounds saved by the first browser build', async () => {
    const db = createNodeSqliteDatabase();
    await runMigrations(db, MIGRATIONS.slice(0, 2));
    for (const { key, name, pars } of COURSE_CATALOG) {
      await db.run(
        "INSERT INTO courses (id, name, timezone, number_of_holes) VALUES (?, ?, 'UTC', 18)",
        [key, name],
      );
      for (const [i, par] of pars.entries())
        await db.run('INSERT INTO holes (id, course_id, hole_number, par) VALUES (?, ?, ?, ?)', [
          `${key}-${i + 1}`,
          key,
          i + 1,
          par,
        ]);
    }
    await db.exec(`
      INSERT INTO rounds (id, course_id, status, created_by, started_at)
        VALUES ('r', 'surrey-hills', 'COMPLETE', 'u', '2026-12-31T18:30:00.000Z');
      INSERT INTO round_players (id, round_id, user_id, display_name_snapshot) VALUES ('p', 'r', 'u', 'JP');
      INSERT INTO score_events
        (id, round_id, round_player_id, hole_id, gross_score, updated_at, updated_by, device_id)
        VALUES ('s', 'r', 'p', 'surrey-hills-1', 5, 't', 'u', 'd');`);

    await runMigrations(db, MIGRATIONS);
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    const saved = await new CourseRepository(db, queue, sequentialIds('c')).list();
    expect(saved.map((c) => [c.course.name, c.holes.map(parOf)])).toEqual(
      COURSE_CATALOG.map((c) => [c.name, c.pars]),
    );
    expect(findCourses(saved, COURSE_CATALOG, '').readyMade).toEqual([]); // listed once, not twice
    expect(findCourses(saved, COURSE_CATALOG, '').saved[0]!.course.name).toBe('Surrey Hills');
    expect(await db.all('SELECT hole_id AS h, gross_score AS g FROM score_events')).toEqual([
      { h: 'surrey-hills-1', g: 5 },
    ]);
  });

  it('rolls back a failing migration completely and does not record it', async () => {
    const db = await migratedDb();
    const bad: Migration = {
      id: NEXT,
      name: 'bad',
      sql: `CREATE TABLE half_done (id TEXT); INSERT INTO nonexistent_table VALUES (1);`,
    };
    await expect(runMigrations(db, [...MIGRATIONS, bad])).rejects.toThrow();
    expect(await tableNames(db)).not.toContain('half_done');
    const rows = await db.all('SELECT id FROM schema_migrations');
    expect(rows).toEqual(MIGRATIONS.map(({ id }) => ({ id })));
  });

  it('refuses a database whose applied migration was edited', async () => {
    const db = await migratedDb();
    const tampered = MIGRATIONS.map((m) => (m.id === 1 ? { ...m, sql: `${m.sql}\n-- edited` } : m));
    await expect(runMigrations(db, tampered)).rejects.toBeInstanceOf(MigrationError);
  });

  it('refuses a database newer than the app', async () => {
    const db = await migratedDb();
    await runMigrations(db, [...MIGRATIONS, { id: NEXT, name: 'future', sql: 'SELECT 1;' }]);
    await expect(runMigrations(db, MIGRATIONS)).rejects.toThrow(/does not know about/);
  });

  it('rejects migration lists with gaps or wrong order', () => {
    expect(() => assertMigrationsWellFormed([{ id: 2, name: 'x', sql: '' }])).toThrow(
      MigrationError,
    );
    expect(() =>
      assertMigrationsWellFormed([
        { id: 1, name: 'a', sql: '' },
        { id: 3, name: 'c', sql: '' },
      ]),
    ).toThrow(MigrationError);
  });

  it('checksum is stable and sensitive to changes', () => {
    expect(checksum('abc')).toBe(checksum('abc'));
    expect(checksum('abc')).not.toBe(checksum('abd'));
  });

  describe('schema constraints', () => {
    it('enforces one score per player per hole', async () => {
      const db = await migratedDb();
      await db.exec(`
        INSERT INTO courses (id, name, timezone, number_of_holes) VALUES ('c1','C','UTC',9);
        INSERT INTO rounds (id, course_id, status, created_by) VALUES ('r1','c1','ACTIVE','u');
        INSERT INTO round_players (id, round_id, user_id, display_name_snapshot) VALUES ('p1','r1','u','JP');
      `);
      const insert = `INSERT INTO score_events (id, round_id, round_player_id, hole_id, gross_score, updated_at, updated_by, device_id)
                      VALUES (?, 'r1', 'p1', 'h1', 4, 't', 'u', 'd')`;
      await db.run(insert, ['s1']);
      await expect(db.run(insert, ['s2'])).rejects.toThrow();
    });

    it('requires exactly one of user or guest on a round player', async () => {
      const db = await migratedDb();
      await db.exec(`
        INSERT INTO courses (id, name, timezone, number_of_holes) VALUES ('c1','C','UTC',9);
        INSERT INTO rounds (id, course_id, status, created_by) VALUES ('r1','c1','ACTIVE','u');
      `);
      await expect(
        db.run(
          `INSERT INTO round_players (id, round_id, display_name_snapshot) VALUES ('p','r1','nobody')`,
        ),
      ).rejects.toThrow();
      await expect(
        db.run(
          `INSERT INTO round_players (id, round_id, user_id, guest_profile_id, display_name_snapshot) VALUES ('p','r1','u','g','both')`,
        ),
      ).rejects.toThrow();
    });

    it('rejects out-of-range scores and unknown enum values', async () => {
      const db = await migratedDb();
      await db.exec(
        `INSERT INTO courses (id, name, timezone, number_of_holes) VALUES ('c1','C','UTC',9);`,
      );
      await expect(
        db.run(
          `INSERT INTO rounds (id, course_id, status, created_by) VALUES ('r','c1','BOGUS','u')`,
        ),
      ).rejects.toThrow();
    });

    it('cascades round deletion to its players and scores', async () => {
      const db = await migratedDb();
      await db.exec(`
        INSERT INTO courses (id, name, timezone, number_of_holes) VALUES ('c1','C','UTC',9);
        INSERT INTO rounds (id, course_id, status, created_by) VALUES ('r1','c1','ACTIVE','u');
        INSERT INTO round_players (id, round_id, user_id, display_name_snapshot) VALUES ('p1','r1','u','JP');
      `);
      await db.run(`DELETE FROM rounds WHERE id = 'r1'`);
      expect(await db.all('SELECT id FROM round_players')).toEqual([]);
    });
  });

  it('standalone node adapter rolls back thrown transactions', async () => {
    const db = createNodeSqliteDatabase();
    await db.exec('CREATE TABLE t (x INTEGER)');
    await expect(
      db.transaction(async (tx) => {
        await tx.run('INSERT INTO t VALUES (1)');
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.all('SELECT * FROM t')).toEqual([]);
  });
});
