import type { GameInstance } from '@/domains/games/types';
import {
  buildRoundCheck,
  buildRoundResults,
  canFinishRound,
  formatHoles,
  openMessages,
} from '@/domains/rounds/finish';
import { describeRecentRound } from '@/domains/rounds/home';
import { createProductionRegistry } from '@/games';
import { createTestRegistry } from './helpers/lowTotal';
import { BEST_BALL_KEY, TWO_LOW_BALLS_CONFIG } from '@/games/best-ball';
import type { AnyGameModule, RoundContext } from '@/games/core/types';
import { DEFAULT_STROKE_PLAY_CONFIG, STROKE_PLAY_KEY } from '@/games/stroke-play';
import {
  RoundCheckChangedError,
  RoundNotFinishableError,
  RoundRepository,
} from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { JsonObject } from '@/types/common';
import { asId, type HoleId, type RoundPlayerId } from '@/types/ids';
import { makePlayer } from './helpers/context';
import {
  DEVICE,
  HOLE_1,
  HOLE_2,
  HOLE_3,
  PLAYER_JP,
  PLAYER_PAUL,
  ROUND,
  USER,
  fixedClock,
  migratedDb,
  seedRound,
  sequentialIds,
} from './helpers/fixtures';
import { PARS, card, fullCourse, parsPlus, teamsOf } from './helpers/scoring';

const registry = createProductionRegistry();
const instance = (key: string, configuration: object, id = `g-${key}`): GameInstance => ({
  id: asId<'GameInstanceId'>(id),
  roundId: ROUND,
  gameDefinitionKey: key,
  gameDefinitionVersion: 1,
  presetId: null,
  configuration: configuration as JsonObject,
  status: 'ACTIVE',
});
const strokePlay = instance(STROKE_PLAY_KEY, DEFAULT_STROKE_PLAY_CONFIG);
const twoPlayers = [
  makePlayer('jp', 'JP', { startOrder: 0 }),
  makePlayer('paul', 'Paul', { startOrder: 1 }),
];
const round = (over: Partial<RoundContext>) => fullCourse({ players: twoPlayers, ...over });
const messagesOf = (context: RoundContext, games: GameInstance[] = [strokePlay]) =>
  buildRoundCheck(registry, context, games).items.map((i) => `${i.state} ${i.message}`);

describe('Round Check', () => {
  it('is clean when every score is in and every game is decided', () => {
    const context = round({ scores: [...card('jp', PARS), ...card('paul', parsPlus({ 1: 1 }))] });
    const check = buildRoundCheck(registry, context, [strokePlay]);
    expect(check).toMatchObject({ clean: true, blocked: false });
    expect(check.items.map((i) => i.message)).toEqual([
      'All scores entered',
      'Stroke Play complete',
    ]);
  });

  it('names who is missing which holes, and links to the first one', () => {
    const paul = PARS.map((p, i) => (i === 3 || i >= 9 ? null : p));
    const context = round({ scores: [...card('jp', PARS), ...card('paul', paul)] });
    const check = buildRoundCheck(registry, context, [strokePlay]);
    expect(check).toMatchObject({ clean: false, blocked: false });
    expect(check.items[0]).toMatchObject({
      state: 'OPEN',
      message: 'Paul is missing holes 4, 10–18.',
      fix: { roundPlayerId: 'paul', holeId: 'h4' },
    });
    expect(check.items[1]!.message).toBe(
      'Stroke Play: Scores are missing, so not everything has a winner.',
    );
  });

  it('reports each unbroken tie as a tie', () => {
    const tied = round({ scores: [...card('jp', PARS), ...card('paul', PARS)] });
    expect(messagesOf(tied)).toEqual([
      'DONE All scores entered',
      'OPEN Stroke Play: Overall requires a tiebreak. It counts as a tie, with no winner.',
    ]);
  });

  it('stops only when there is nothing to finish or a score is disputed', () => {
    expect(messagesOf(round({}))).toEqual(['BLOCKED No scores have been entered yet.']);
    const scores = [...card('jp', PARS), ...card('paul', parsPlus({ 2: 1 }))];
    scores[0] = { ...scores[0]!, syncStatus: 'CONFLICT' };
    expect(messagesOf(round({ scores }))[0]).toMatch(/^BLOCKED JP's score on hole 1/);
  });

  it('ignores withdrawn players, and a game that breaks never stops the round', () => {
    const players = [twoPlayers[0]!, { ...twoPlayers[1]!, status: 'WITHDRAWN' as const }];
    const context = round({ players, scores: card('jp', PARS) });
    const broken = createProductionRegistry().register({
      ...registry.get(STROKE_PLAY_KEY),
      key: 'broken',
      name: 'Broken',
      calculate: () => {
        throw new Error('bug');
      },
    } as AnyGameModule);
    const games = [
      strokePlay,
      instance('broken', DEFAULT_STROKE_PLAY_CONFIG),
      instance('future-game', {}),
      instance(STROKE_PLAY_KEY, { basis: 'NET' }, 'g-net'),
    ];
    const check = buildRoundCheck(broken, context, games);
    expect(check.blocked).toBe(false);
    expect(check.items.map((i) => i.message)).toEqual([
      'All scores entered',
      'Stroke Play complete',
      "Broken: Couldn't be worked out. No result.",
      'Game: Needs a newer version of the app. No result.',
      "Stroke Play: Couldn't be worked out. No result.",
    ]);
  });

  it('formats hole lists', () => {
    expect(formatHoles([4])).toBe('4');
    expect(formatHoles([2, 1])).toBe('1, 2');
    expect(formatHoles([1, 2, 3, 5, 7, 8, 9])).toBe('1–3, 5, 7–9');
  });

  it('lets organizers finish, not other players', () => {
    const { round: r } = round({});
    expect(canFinishRound(r, r.createdBy, null)).toBe(true);
    expect(canFinishRound(r, twoPlayers[1]!.userId!, null)).toBe(false);
    expect(canFinishRound(r, twoPlayers[1]!.userId!, 'MEMBER')).toBe(false);
    expect(canFinishRound(r, twoPlayers[1]!.userId!, 'ADMIN')).toBe(true);
  });
});

describe('Results', () => {
  it('puts full cards first, lowest first, and never totals a part round against a full one', () => {
    const context = round({
      players: [...twoPlayers, makePlayer('leah', 'Leah', { startOrder: 2 })],
      scores: [
        ...card('jp', PARS.slice(0, 9)),
        ...card('paul', parsPlus({ 1: 2 })),
        ...card('leah', parsPlus({ 1: -1 })),
      ],
    });
    expect(buildRoundResults(registry, context, []).players).toEqual([
      { id: 'leah', name: 'Leah', score: '71 (-1)', note: null, putts: null },
      { id: 'paul', name: 'Paul', score: '74 (+2)', note: null, putts: null },
      { id: 'jp', name: 'JP', score: '36 (E)', note: '9 of 18 holes', putts: null },
    ]);
  });

  it('lists every separately won ball, and who was on each team', () => {
    const players = ['a1', 'a2', 'b1', 'b2'].map((id, startOrder) =>
      makePlayer(id, id.toUpperCase(), { startOrder }),
    );
    const context = fullCourse({
      players,
      ...teamsOf({ A: ['a1', 'a2'], B: ['b1', 'b2'] }),
      scores: [
        ...card('a1', parsPlus({ 1: -1 })),
        ...card('a2', parsPlus({ 2: 1 })),
        ...card('b1', PARS),
        ...card('b2', PARS),
      ],
    });
    const results = buildRoundResults(registry, context, [
      instance(BEST_BALL_KEY, TWO_LOW_BALLS_CONFIG),
    ]);
    expect(results.teams).toEqual(['Team A: A1, A2', 'Team B: B1, B2']);
    expect(results.games[0]!.headline).toBe('Tiebreak needed');
    const boards = results.games[0]!.boards;
    expect(boards.slice(0, 2).map((b) => [b.title, b.status])).toEqual([
      ['Front #1', 'Team A wins (35, -1)'],
      ['Front #2', 'Team B wins (36, E)'],
    ]);
    expect(boards[0]!.rows.map((r) => [r.position, r.name, r.score, r.detail])).toEqual([
      ['1', 'Team A', '35 (-1)', 'A1, A2'],
      ['2', 'Team B', '36 (E)', 'B1, B2'],
    ]);
    expect(results.games[0]!.notes).toEqual([
      'Back #1 requires a tiebreak. It counts as a tie, with no winner.',
      'Back #2 requires a tiebreak. It counts as a tie, with no winner.',
    ]);
  });

  it('describes a recent round without inventing a total', () => {
    const base = { id: ROUND, courseName: 'X', playedAt: 't', courseHoles: 18, gross: 40 };
    expect(describeRecentRound({ ...base, holesScored: 9, wins: 0 })).toMatchObject({
      gross: null,
      summary: '9 of 18 holes',
    });
    expect(describeRecentRound({ ...base, holesScored: 18, gross: 80, wins: 2 })).toMatchObject({
      gross: 80,
      summary: '18 holes • 2 wins',
    });
  });
});

describe('RoundRepository.finishRound', () => {
  let db: SqlDatabase;
  let rounds: RoundRepository;
  let scores: ScoreRepository;
  let queue: MutationQueue;
  const NOW = '2026-10-10T21:00:00.000Z';

  beforeEach(async () => {
    db = await migratedDb();
    await seedRound(db);
    // The sample game reads any number of holes, so the fixture's three-hole course is enough.
    await db.run(
      `INSERT INTO game_instances (id, round_id, game_definition_key, game_definition_version, configuration, status)
       VALUES ('g1', ?, 'sample-low-total', 1, '{"unitsForWin":1}', 'ACTIVE')`,
      [ROUND],
    );
    queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    const all = createTestRegistry();
    rounds = new RoundRepository(db, queue, all, sequentialIds('res'), fixedClock(NOW));
    scores = new ScoreRepository(db, queue, DEVICE, sequentialIds('s'), fixedClock());
  });

  const enter = (player: RoundPlayerId, hole: HoleId, grossScore: number) =>
    scores.recordScore({
      roundId: ROUND,
      roundPlayerId: player,
      holeId: hole,
      grossScore,
      updatedBy: USER,
    });
  const enterAll = async (paul = 5) => {
    for (const hole of [HOLE_1, HOLE_2, HOLE_3]) {
      await enter(PLAYER_JP, hole, 4);
      await enter(PLAYER_PAUL, hole, paul);
    }
  };
  const roundRow = () =>
    db.get('SELECT status, completed_at, local_version FROM rounds WHERE id = ?', [ROUND]);
  const results = () => db.all<{ id: string; winner_id: string }>('SELECT * FROM game_results');
  const queued = async () =>
    (await queue.list(db))
      .filter((m) => m.entityType !== 'score_event')
      .map((m) => `${m.operation} ${m.entityType}`);

  it('saves the status, results and queued changes together, once', async () => {
    await enterAll();
    await rounds.finishRound(ROUND, USER, []);
    expect(await roundRow()).toEqual({ status: 'COMPLETE', completed_at: NOW, local_version: 2 });
    expect(await results()).toMatchObject([{ id: 'res-1', winner_id: PLAYER_JP }]);
    expect(await db.all('SELECT status FROM game_instances')).toEqual([{ status: 'COMPLETE' }]);
    const expected = ['UPSERT game_instance', 'UPSERT game_result', 'UPSERT round'];
    expect(await queued()).toEqual(expected);

    await Promise.all([rounds.finishRound(ROUND, USER, []), rounds.finishRound(ROUND, USER, [])]);
    expect(await results()).toHaveLength(1);
    expect(await queued()).toEqual(expected);
    expect(await rounds.listInProgress(USER)).toEqual([]);
    expect(await rounds.listFinished(USER, 5)).toMatchObject([
      { id: ROUND, courseName: 'Test Course', holesScored: 3, gross: 12, wins: 1 },
    ]);
  });

  it('changes nothing when any part of saving fails', async () => {
    await enterAll();
    await db.exec(
      `CREATE TRIGGER no_round BEFORE UPDATE ON rounds BEGIN SELECT RAISE(ABORT, 'disk'); END`,
    );
    await expect(rounds.finishRound(ROUND, USER, [])).rejects.toThrow('disk');
    expect(await roundRow()).toMatchObject({ status: 'ACTIVE', completed_at: null });
    expect(await results()).toEqual([]);
    expect(await queued()).toEqual([]);
  });

  it('refuses open items the golfer has not seen, and accepts the ones they have', async () => {
    await enter(PLAYER_JP, HOLE_1, 4);
    await expect(rounds.finishRound(ROUND, USER, [])).rejects.toThrow(RoundCheckChangedError);
    expect(await roundRow()).toMatchObject({ status: 'ACTIVE' });
    const seen = [
      'JP is missing holes 2, 3.',
      'Paul has no scores.',
      'Low Total (sample): Scores are missing, so not everything has a winner.',
    ];
    await rounds.finishRound(ROUND, USER, seen);
    expect(await roundRow()).toMatchObject({ status: 'COMPLETE' });
  });

  it('never saves a winner for a tie', async () => {
    await enterAll(4);
    await expect(rounds.finishRound(ROUND, USER, [])).rejects.toThrow(RoundCheckChangedError);
    await rounds.finishRound(ROUND, USER, [
      'Low Total (sample): Tied for the low total. It counts as a tie, with no winner.',
    ]);
    expect(await results()).toEqual([]);
    expect((await rounds.listFinished(USER, 5))[0]!.wins).toBe(0);
  });

  it('cannot finish an empty round, or one organized by someone else', async () => {
    await expect(
      rounds.finishRound(ROUND, USER, ['No scores have been entered yet.']),
    ).rejects.toThrow(RoundCheckChangedError);
    await enterAll();
    await expect(rounds.finishRound(ROUND, asId<'UserId'>('other'), [])).rejects.toThrow(
      RoundNotFinishableError,
    );
    await expect(rounds.finishRound(asId<'RoundId'>('nope'), USER, [])).rejects.toThrow(
      RoundNotFinishableError,
    );
  });

  it('locks scores until reopened, then finishes again with the corrected result only', async () => {
    await enterAll();
    await rounds.finishRound(ROUND, USER, []);
    await expect(enter(PLAYER_JP, HOLE_1, 9)).rejects.toThrow('not open for scoring');
    await expect(scores.clearScore(PLAYER_JP, HOLE_1)).rejects.toThrow('not open for scoring');

    await expect(rounds.reopenRound(ROUND, asId<'UserId'>('other'))).rejects.toThrow(
      RoundNotFinishableError,
    );
    await rounds.reopenRound(ROUND, USER);
    await rounds.reopenRound(ROUND, USER);
    expect(await roundRow()).toEqual({ status: 'ACTIVE', completed_at: null, local_version: 3 });
    expect(await results()).toEqual([]);
    // The removed result was never sent, so the cloud never hears of it.
    expect((await queued()).filter((m) => m.endsWith('game_result'))).toEqual([]);

    await enter(PLAYER_JP, HOLE_1, 9);
    await rounds.finishRound(ROUND, USER, []);
    expect(await results()).toMatchObject([{ winner_id: PLAYER_PAUL }]);
  });

  it('queues a delete when a removed result may already have been sent', async () => {
    await enterAll();
    await rounds.finishRound(ROUND, USER, []);
    await db.run(`UPDATE local_mutations SET status = 'SYNCED'`);
    await rounds.reopenRound(ROUND, USER);
    expect(await queued()).toContain('DELETE game_result');
  });

  it('counts a team win for the whole team, once per competition', async () => {
    await db.exec(`
      INSERT INTO round_teams (id, round_id, name) VALUES ('t1', 'r1', 'Team 1');
      INSERT INTO round_team_members (team_id, round_player_id) VALUES ('t1', 'p-jp');
      INSERT INTO game_results (id, game_instance_id, result_type, winner_type, winner_id, unit_count, description)
      VALUES ('x1', 'g1', 'W', 'TEAM', 't1', 3, ''), ('x2', 'g1', 'W', 'TEAM', 't2', 1, '');
      UPDATE rounds SET status = 'COMPLETE';
    `);
    expect(await rounds.listFinished(USER, 5)).toMatchObject([{ wins: 1, holesScored: 0 }]);
  });
});
