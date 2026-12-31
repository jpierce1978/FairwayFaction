import { buildGameStatus } from '@/domains/games/status';
import type { GameInstance } from '@/domains/games/types';
import { canScorePlayer, type Scorer } from '@/domains/scoring/access';
import {
  buildScoreEntry,
  defaultGroup,
  formatToPar,
  likelyScores,
  otherScores,
  resumeHole,
  scoreName,
  scoringGroups,
} from '@/domains/scoring/entry';
import { createProductionRegistry, createGameRegistry } from '@/games';
import type { GameModule, RoundContext } from '@/games/core/types';
import { LOW_TOTAL_KEY, lowTotalModule } from './helpers/lowTotal';
import { seedOldPracticeRound } from './helpers/practiceRound';
import { PRACTICE_ROUND_ID, updatePracticeRound } from '@/dev/practiceRound';
import { buildRoundGames } from '@/domains/rounds/finish';
import {
  loadFactionRole,
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { asId, type UserId } from '@/types/ids';
import { contextWith, makePlayer, makeScore } from './helpers/context';
import {
  DEVICE,
  HOLE_1,
  PLAYER_JP,
  ROUND,
  USER,
  fixedClock,
  migratedDb,
  seedRound,
  sequentialIds,
} from './helpers/fixtures';

const group = (id: string) => asId<'ScoringGroupId'>(id);
const hole = (n: number) => asId<'HoleId'>(`h${n}`);
const scorer = (id: string, factionRole: Scorer['factionRole'] = null): Scorer => ({
  userId: asId<'UserId'>(id),
  factionRole,
});

describe('score buttons', () => {
  it('adapt to par exactly as UX_SPEC §20 lists', () => {
    expect(likelyScores(3)).toEqual([2, 3, 4, 5]);
    expect(likelyScores(4)).toEqual([3, 4, 5, 6]);
    expect(likelyScores(5)).toEqual([4, 5, 6, 7]);
  });

  it('every legal score is reachable, once, through + and Higher', () => {
    for (const par of [3, 4, 5, 6]) {
      const all = [...likelyScores(par), ...otherScores(par, true)].sort((a, b) => a - b);
      expect(all).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    }
    expect(otherScores(4)).toEqual([1, 2, 7, 8, 9, 10, 11, 12]);
  });

  it('names scores', () => {
    expect(scoreName(1, 3)).toBe('Hole in one');
    expect(scoreName(3, 5)).toBe('Eagle');
    expect(scoreName(4, 4)).toBe('Par');
    expect(scoreName(9, 4)).toBe('+5 to par');
    expect([formatToPar(0), formatToPar(3), formatToPar(-2)]).toEqual(['E', '+3', '-2']);
  });
});

describe('groups and permissions', () => {
  const players = [
    makePlayer('a', 'A', { scoringGroupId: group('g1'), startOrder: 1 }),
    makePlayer('b', 'B', { scoringGroupId: group('g1'), startOrder: 2 }),
    makePlayer('c', 'C', { scoringGroupId: group('g2'), startOrder: 3 }),
    makePlayer('gone', 'Gone', {
      scoringGroupId: group('g2'),
      startOrder: 4,
      status: 'WITHDRAWN',
    }),
  ];
  const context = contextWith({ players });
  const canScore = (who: Scorer) =>
    players.filter((p) => canScorePlayer(context.round, players, who, p)).map((p) => p.id);

  it('opens on the scorer’s own foursome and leaves out withdrawn players', () => {
    const groups = scoringGroups(context, scorer('u-c'));
    expect(groups.map((g) => [g.label, g.players.map((p) => p.id)])).toEqual([
      ['Group 1', ['a', 'b']],
      ['My group', ['c']],
    ]);
    expect(defaultGroup(groups)?.key).toBe('g2');
    expect(defaultGroup(scoringGroups(context, scorer('nobody')))?.key).toBe('g1');
  });

  it('matches the cloud rules: own group, organizers and admins only', () => {
    expect(canScore(scorer('u-a'))).toEqual(['a', 'b']);
    expect(canScore(scorer('u'))).toHaveLength(4); // round creator
    expect(canScore(scorer('admin', 'ADMIN'))).toHaveLength(4);
    expect(canScore(scorer('member', 'MEMBER'))).toEqual([]);
  });

  it('without a scoring group, a player scores only themselves', () => {
    const loose = [makePlayer('a'), makePlayer('b')];
    const ctx = contextWith({ players: loose });
    expect(loose.map((p) => canScorePlayer(ctx.round, loose, scorer('u-a'), p))).toEqual([
      true,
      false,
    ]);
  });

  it('a finished round is view only, even for the organizer', () => {
    const done = contextWith({ players, round: { ...context.round, status: 'COMPLETE' } });
    const entry = buildScoreEntry(
      done,
      scorer('u'),
      scoringGroups(done, scorer('u'))[0]!,
      hole(1),
    )!;
    expect(entry.players.every((p) => !p.canScore)).toBe(true);
    expect(entry.readOnlyReason).toMatch(/finished/);
  });
});

describe('hole view', () => {
  const players = [makePlayer('a'), makePlayer('b')];
  const at = (scores: RoundContext['scores'], n: number, over: Partial<RoundContext> = {}) => {
    const ctx = contextWith({ players, scores, ...over });
    return buildScoreEntry(ctx, scorer('u'), scoringGroups(ctx, scorer('u'))[0]!, hole(n))!;
  };

  it('shows running score to par, and completes a hole only when everyone has a score', () => {
    const partial = at([makeScore('a', 0, 5), makeScore('a', 1, 5)], 2);
    expect(partial.players.map((p) => p.progress)).toEqual(['+2 thru 2', 'No scores yet']);
    expect(partial).toMatchObject({ holeComplete: false, roundComplete: false });
    expect(at([makeScore('a', 1, 5), makeScore('b', 1, 4)], 2).holeComplete).toBe(true);
  });

  it('wraps from the last hole to the first for shotgun starts', () => {
    const last = at([], 3);
    expect([last.previous.holeNumber, last.next.holeNumber]).toEqual([2, 1]);
  });

  it('puts the tee in the header when shared and on each player when mixed', () => {
    const tee = (id: string) => ({
      id: asId<'CourseTeeId'>(id),
      courseId: asId<'CourseId'>('c1'),
      name: id,
      color: id,
      category: null,
      rating: 70,
      slope: 120,
      totalYardage: 6000,
    });
    const teeHole = (id: string, yardage: number) => ({
      courseTeeId: asId<'CourseTeeId'>(id),
      holeId: hole(1),
      yardage,
      handicapIndex: 8,
    });
    const setup = (second: string) => ({
      tees: [tee('White'), tee('Blue')],
      teeHoles: [teeHole('White', 391), teeHole('Blue', 410)],
      players: [
        makePlayer('a', 'a', { teeId: asId<'CourseTeeId'>('White') }),
        makePlayer('b', 'b', { teeId: asId<'CourseTeeId'>(second) }),
      ],
    });
    expect(at([], 1, setup('White'))).toMatchObject({
      teeLabel: 'White • 391 yds',
      handicapIndex: 8,
    });
    const mixed = at([], 1, setup('Blue'));
    expect(mixed.teeLabel).toBeNull();
    expect(mixed.players.map((p) => p.teeLabel)).toEqual(['White • 391 yds', 'Blue • 410 yds']);
  });

  it('resumes where the group left off', () => {
    const resume = (...scores: [string, number, string][]) =>
      resumeHole(
        contextWith({
          players,
          scores: scores.map(([p, i, updatedAt]) => ({ ...makeScore(p, i, 4), updatedAt })),
        }),
        players,
      );
    expect(resume()).toBe('h1');
    expect(resume(['a', 0, 't1'])).toBe('h1'); // b still to score
    expect(resume(['a', 0, 't1'], ['b', 0, 't2'])).toBe('h2');
    // Started on hole 3: carry on to hole 1.
    expect(resume(['a', 2, 't1'], ['b', 2, 't2'])).toBe('h1');
    // Correcting hole 1 later does not lose the place.
    expect(resume(['a', 1, 't1'], ['b', 1, 't2'], ['a', 0, 't4'], ['b', 0, 't3'])).toBe('h3');
  });
});

describe('game status strip', () => {
  const instance = (id: string, key: string, configuration = {}): GameInstance => ({
    id: asId<'GameInstanceId'>(id),
    roundId: ROUND,
    gameDefinitionKey: key,
    gameDefinitionVersion: 1,
    presetId: null,
    configuration,
    status: 'ACTIVE',
  });

  it('uses the modules’ words, and one broken game never hides the others', () => {
    const broken: GameModule = {
      ...(lowTotalModule as GameModule),
      key: 'broken',
      name: 'Broken',
      calculate() {
        throw new Error('bug');
      },
    };
    const lines = buildGameStatus(
      createGameRegistry([lowTotalModule, broken]),
      contextWith({ players: [makePlayer('a', 'Ann')], scores: [makeScore('a', 0, 4)] }),
      [
        instance('1', 'broken', { unitsForWin: 1 }),
        instance('2', LOW_TOTAL_KEY, { unitsForWin: 1 }),
        instance('3', LOW_TOTAL_KEY),
        instance('4', 'from-the-future'),
      ],
    );
    expect(lines.map((l) => l.status)).toEqual([
      "Couldn't calculate. Scores are not affected.",
      'Ann leads (4)',
      'Needs its setup checked',
      'Needs a newer version of the app',
    ]);
  });
});

describe('clearing a score', () => {
  async function setup() {
    const db = await migratedDb();
    await seedRound(db);
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    const scores = new ScoreRepository(db, queue, DEVICE, sequentialIds('s'), fixedClock());
    const record = (grossScore: number) =>
      scores.recordScore({
        roundId: ROUND,
        roundPlayerId: PLAYER_JP,
        holeId: HOLE_1,
        grossScore,
        updatedBy: USER,
      });
    return { db, queue, scores, record };
  }

  it('that was never sent removes the row and its queued mutations', async () => {
    const { db, queue, scores, record } = await setup();
    await record(4);
    await record(5);
    await scores.clearScore(PLAYER_JP, HOLE_1);
    expect(await scores.listForRound(db, ROUND)).toEqual([]);
    expect(await queue.list(db)).toEqual([]);
  });

  it.each(['SYNCING', 'SYNCED', 'FAILED'])(
    'that may have reached the cloud (%s) queues a DELETE last',
    async (status) => {
      const { db, queue, scores, record } = await setup();
      const saved = await record(4);
      await db.run('UPDATE local_mutations SET status = ?', [status]);
      await record(5);
      await scores.clearScore(PLAYER_JP, HOLE_1);
      const queued = await queue.list(db);
      expect(queued.map((m) => m.operation)).toEqual(['UPSERT', 'UPSERT', 'DELETE']);
      expect(queued[2]).toMatchObject({ entityId: saved.id, status: 'PENDING' });
    },
  );

  it('still queues a DELETE after synced mutations were purged', async () => {
    const { db, queue, scores, record } = await setup();
    await record(4);
    await db.run(`UPDATE local_mutations SET status = 'SYNCED'`);
    await queue.purgeSynced(db);
    await record(5);
    await scores.clearScore(PLAYER_JP, HOLE_1);
    expect((await queue.list(db)).map((m) => m.operation)).toEqual(['UPSERT', 'DELETE']);
  });

  it('is all or nothing, and does nothing on an empty hole', async () => {
    const { db, queue, scores, record } = await setup();
    await scores.clearScore(PLAYER_JP, HOLE_1);
    expect(await queue.list(db)).toEqual([]);
    await record(4);
    await db.exec('DROP TABLE local_mutations');
    await expect(scores.clearScore(PLAYER_JP, HOLE_1)).rejects.toThrow();
    expect(await scores.listForRound(db, ROUND)).toHaveLength(1);
  });
});

describe('supporting data', () => {
  it('reads only active faction roles', async () => {
    const db = await migratedDb();
    const faction = asId<'FactionId'>('f1');
    await db.exec(`
      INSERT INTO factions (id, name, timezone, created_by, created_at, updated_at)
        VALUES ('f1', 'F', 'UTC', 'x', 't', 't');
      INSERT INTO faction_members (faction_id, user_id, role, status, joined_at) VALUES
        ('f1', 'admin', 'ADMIN', 'ACTIVE', 't'), ('f1', 'gone', 'ADMIN', 'REMOVED', 't');
    `);
    const role = (id: string) => loadFactionRole(db, faction, id as UserId);
    expect([await role('admin'), await role('gone'), await role('x')]).toEqual([
      'ADMIN',
      null,
      null,
    ]);
    expect(await loadFactionRole(db, null, USER)).toBeNull();
  });

  it('an old practice round keeps its scores and is scored as Stroke Play', async () => {
    const db = await migratedDb();
    await updatePracticeRound(db, USER); // a phone without one gets none
    expect(await db.all('SELECT id FROM rounds')).toEqual([]);

    await seedOldPracticeRound(db, USER);
    for (const [player, gross] of [
      ['dev-player-0', 5],
      ['dev-player-1', 4],
    ] as const)
      await db.run(
        `INSERT INTO score_events (id, round_id, round_player_id, hole_id, gross_score, updated_at, updated_by, device_id)
         VALUES (?, ?, ?, 'dev-hole-1', ?, 't', 'u', 'd')`,
        [`s-${player}`, PRACTICE_ROUND_ID, player, gross],
      );
    const saved = await db.all('SELECT * FROM score_events ORDER BY id');
    const next = 'next-launch' as UserId;
    await updatePracticeRound(db, next);
    await updatePracticeRound(db, next);

    expect(await db.all('SELECT * FROM score_events ORDER BY id')).toEqual(saved);
    const context = (await loadRoundContext(db, PRACTICE_ROUND_ID))!;
    expect(scoringGroups(context, { userId: next, factionRole: null })[0]!.isMine).toBe(true);
    const instances = await loadGameInstances(db, PRACTICE_ROUND_ID);
    const [game, ...others] = buildRoundGames(createProductionRegistry(), context, instances);
    expect(others).toEqual([]);
    expect(game!.name).toBe('Stroke Play');
    expect(game!.boards[0]!.rows.map((r) => [r.position, r.name, r.score])).toEqual([
      ['1', 'Paul', '4 (E)'],
      ['2', 'JP', '5 (+1)'],
      [null, 'Leah', '–'],
      [null, 'Enrique', '–'],
    ]);
    expect(await db.all('SELECT id FROM local_mutations')).toEqual([]);
  });
});
