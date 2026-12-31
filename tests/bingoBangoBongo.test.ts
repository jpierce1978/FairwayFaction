import { awardsNeeded, buildGameStatus } from '@/domains/games/status';
import type { GameInstance } from '@/domains/games/types';
import { buildRoundCheck, buildRoundResults, openMessages } from '@/domains/rounds/finish';
import { buildPersonStats } from '@/domains/statistics/statistics';
import { AWARD_KINDS, type AwardKind, type HoleAward } from '@/domains/scoring/awards';
import { createProductionRegistry, isPlayable } from '@/games';
import {
  BINGO_BANGO_BONGO_KEY,
  DEFAULT_BINGO_BANGO_BONGO_CONFIG,
  bingoBangoBongoModule,
  type BingoBangoBongoConfig,
} from '@/games/bingo-bango-bongo';
import { GAME_GUIDES } from '@/games/catalog/gameGuides';
import type { RoundContext } from '@/games/core/types';
import { DEFAULT_STROKE_PLAY_CONFIG, STROKE_PLAY_KEY } from '@/games/stroke-play';
import { AwardRepository } from '@/infrastructure/database/sqlite/repositories/awardRepository';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { InvalidScoreError } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import { StatisticsRepository } from '@/infrastructure/database/sqlite/repositories/statisticsRepository';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { asId, type RoundPlayerId, type ScoringGroupId } from '@/types/ids';
import { makePlayer } from './helpers/context';
import {
  DEVICE,
  HOLE_1,
  PLAYER_JP,
  PLAYER_PAUL,
  ROUND,
  USER,
  fixedClock,
  migratedDb,
  seedRound,
  sequentialIds,
} from './helpers/fixtures';
import { playRound } from './helpers/history';
import { PARS, card, fullCourse, parsPlus } from './helpers/scoring';

const registry = createProductionRegistry();
const group = (id: string | null) => (id === null ? null : asId<'ScoringGroupId'>(id));

/** Bingo, Bango and Bongo on one hole: a player id, '-' for nobody, or null for not picked. */
type Picks = readonly [string | null, string | null, string | null];

const hole = (n: number, picks: Picks, groupId: string | null = null): HoleAward[] =>
  picks.flatMap((pick, i) =>
    pick === null
      ? []
      : [
          {
            id: asId<'HoleAwardId'>(`${groupId}-${n}-${i}`),
            roundId: ROUND,
            holeId: asId<'HoleId'>(`h${n}`),
            scoringGroupId: group(groupId),
            kind: AWARD_KINDS[i]!,
            roundPlayerId: pick === '-' ? null : asId<'RoundPlayerId'>(pick),
            updatedAt: 't',
            updatedBy: USER,
            deviceId: DEVICE,
            version: 1,
            syncStatus: 'PENDING' as const,
          },
        ],
  );

/** The same picks on every hole of nine except the ones given. */
const nine = (usual: Picks, except: Record<number, Picks> = {}, groupId: string | null = null) =>
  Array.from({ length: 9 }, (_, i) => hole(i + 1, except[i + 1] ?? usual, groupId)).flat();

const players = [makePlayer('a', 'Ann'), makePlayer('b', 'Bob'), makePlayer('c', 'Cy')];
const round = (over: Partial<RoundContext>) => fullCourse({ players, ...over }, 9);
const play = (awards: HoleAward[], config: Partial<BingoBangoBongoConfig> = {}, over = {}) => {
  const context = round({ awards, ...over });
  const full = { ...DEFAULT_BINGO_BANGO_BONGO_CONFIG, ...config };
  expect(bingoBangoBongoModule.validateConfiguration(context, full)).toEqual({ valid: true });
  return {
    ...bingoBangoBongoModule.calculate(context, full),
    completion: bingoBangoBongoModule.validateCompletion(context, full),
  };
};

describe('Bingo Bango Bongo', () => {
  it('gives one point for each award, and most points wins', () => {
    // Ann 9 bingos, Bob 9 bangos and 2 bongos, Cy 7 bongos.
    const { summary, results, completion } = play(
      nine(['a', 'b', 'c'], { 1: ['a', 'b', 'b'], 2: ['a', 'b', 'b'] }),
    );
    expect(summary.headline).toBe('Bob wins (11 pts)');
    expect(
      summary.boards[0]!.rows.map((r) => `${r.position} ${r.name} ${r.score} ${r.progress}`),
    ).toEqual(['1 Bob 11 pts Final', '2 Ann 9 pts Final', '3 Cy 7 pts Final']);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ winnerId: 'b', winnerType: 'PLAYER', unitCount: 1 });
    expect(completion).toEqual({ complete: true });
  });

  it('needs no strokes, and strokes never change it', () => {
    const awards = nine(['a', 'b', 'a']);
    expect(play(awards, {}, { scores: card('b', Array(9).fill(1)) })).toEqual(play(awards));
  });

  it('doubles a sweep only when that was chosen', () => {
    const awards = nine(['b', 'b', 'c'], { 1: ['a', 'a', 'a'] }); // Ann sweeps one hole
    const points = (config: Partial<BingoBangoBongoConfig>) =>
      Object.fromEntries(
        play(awards, config).state.competitions[0]!.standings.map((s) => [s.name, s.total]),
      );
    expect(points({})).toEqual({ Ann: 3, Bob: 16, Cy: 8 });
    expect(points({ sweepDoubles: true })).toEqual({ Ann: 6, Bob: 16, Cy: 8 });
  });

  it('counts a point at once, but never names a winner before every award is settled', () => {
    expect(play(hole(1, ['a', null, null])).summary.headline).toBe('Ann leads (1 pt thru 1)');
    const last = play(nine(['a', 'b', 'a'], { 9: ['a', 'b', null] }));
    expect(last.results).toEqual([]);
    expect(last.summary.headline).toBe('Ann leads (17 pts thru 9)');
    expect(last.completion).toMatchObject({
      complete: false,
      issues: [
        {
          code: 'MISSING_AWARDS',
          message: 'Points are not all picked on hole 9.',
          fix: { roundPlayerId: 'a', holeId: 'h9' },
        },
      ],
    });
  });

  it('nobody is an answer, and a tie stays a tie', () => {
    const { results, summary, completion } = play(nine(['a', 'b', '-']));
    expect(results).toEqual([]);
    expect(summary.headline).toBe('Ann, Bob tied (9 pts), needs a tiebreak');
    expect(completion).toMatchObject({ complete: false, unresolvedTies: ['a', 'b'] });
  });

  it('plays each group separately', () => {
    const inGroup = (id: string, name: string, g: string, startOrder: number) =>
      makePlayer(id, name, { scoringGroupId: group(g) as ScoringGroupId, startOrder });
    const four = [
      inGroup('a', 'Ann', 'g1', 0),
      inGroup('b', 'Bob', 'g1', 1),
      inGroup('c', 'Cy', 'g2', 2),
      inGroup('d', 'Di', 'g2', 3),
    ];
    const { summary, results, completion } = play(
      [
        ...nine(['a', 'a', 'b'], {}, 'g1'),
        ...nine(['d', 'd', 'd'], { 4: ['c', null, null] }, 'g2'),
      ],
      {},
      { players: four },
    );
    expect(summary.boards.map((b) => [b.title, b.status])).toEqual([
      ['Group 1', 'Ann wins (18 pts)'],
      ['Group 2', 'Di leads (24 pts thru 9)'],
    ]);
    // Every group shows everyone in it, not only the leader.
    expect(
      summary.boards.flatMap((b) => b.rows.map((r) => [r.position, r.name, r.score, r.detail])),
    ).toEqual([
      ['1', 'Ann', '18 pts', 'Bingo 9 • Bango 9 • Bongo 0'],
      ['2', 'Bob', '9 pts', 'Bingo 0 • Bango 0 • Bongo 9'],
      ['1', 'Di', '24 pts', 'Bingo 8 • Bango 8 • Bongo 8'],
      ['2', 'Cy', '1 pt', 'Bingo 1 • Bango 0 • Bongo 0'],
    ]);
    expect(results.map((r) => [r.winnerId, r.metadata.entrantIds])).toEqual([['a', ['a', 'b']]]);
    expect(completion).toMatchObject({
      issues: [{ message: 'Group 2: Points are not all picked on hole 4.' }],
    });
  });

  it('rejects a group of one and settings it does not know', () => {
    const codes = (context: RoundContext, config: object) => {
      const result = bingoBangoBongoModule.validateConfiguration(context, config);
      return result.valid ? [] : result.issues.map((i) => i.code);
    };
    const config = DEFAULT_BINGO_BANGO_BONGO_CONFIG;
    expect(codes(round({ players: players.slice(0, 1) }), config)).toEqual(['GROUP_TOO_SMALL']);
    expect(codes(round({}), { ...config, sweepDoubles: 'yes' })).toEqual(['INVALID_SWEEP']);
    expect(codes(round({}), { ...config, carryOver: true })).toEqual(['UNKNOWN_SETTING']);
  });

  it('uses the Games Library guide id, and only real games are playable', () => {
    expect(
      GAME_GUIDES.filter((g) => isPlayable(g.id))
        .map((g) => g.id)
        .sort(),
    ).toEqual(['best-ball', 'bingo-bango-bongo', 'modified-stableford', 'stroke-play']);
  });
});

describe('two games in one round', () => {
  const instance = (id: string, key: string, configuration: object): GameInstance => ({
    id: asId<'GameInstanceId'>(id),
    roundId: ROUND,
    gameDefinitionKey: key,
    gameDefinitionVersion: 1,
    presetId: null,
    configuration: configuration as GameInstance['configuration'],
    status: 'ACTIVE',
  });
  const games = [
    instance('sp', STROKE_PLAY_KEY, DEFAULT_STROKE_PLAY_CONFIG),
    instance('bbb', BINGO_BANGO_BONGO_KEY, DEFAULT_BINGO_BANGO_BONGO_CONFIG),
  ];
  const scores = [
    ...card('a', PARS.slice(0, 9)),
    ...card('b', parsPlus({ 1: 1 }).slice(0, 9)),
    ...card('c', parsPlus({ 1: 2 }).slice(0, 9)),
  ];

  it('each has its own winner from the same round', () => {
    const context = round({ scores, awards: nine(['c', 'c', 'b']) });
    expect(buildGameStatus(registry, context, games).map((g) => g.status)).toEqual([
      'Ann wins (36, E)',
      'Cy wins (18 pts)',
    ]);
    expect(buildRoundCheck(registry, context, games).clean).toBe(true);
    expect(buildRoundResults(registry, context, games).games.map((g) => g.rules)).toEqual([
      'Whole round',
      'One point each',
    ]);
  });

  it('missing points leave the other game alone, and Round Check leads to the hole', () => {
    const context = round({ scores, awards: nine(['c', 'c', 'b'], { 3: ['c', null, null] }) });
    const check = buildRoundCheck(registry, context, games);
    expect(check).toMatchObject({ clean: false, blocked: false });
    expect(check.items.filter((i) => i.state !== 'DONE')).toEqual([
      {
        id: 'bbb:0',
        state: 'OPEN',
        message: 'Bingo Bango Bongo: Points are not all picked on hole 3.',
        fix: { roundPlayerId: 'a', holeId: 'h3' },
        fixLabel: 'Pick Points',
      },
    ]);
  });

  it('asks for points only when a game needs them, and once', () => {
    expect(awardsNeeded(registry, [games[0]!])).toEqual([]);
    const both = awardsNeeded(registry, [...games, { ...games[1]!, id: asId('again') }]);
    expect(both.map((g) => [g.game, g.prompts.map((p) => p.name)])).toEqual([
      ['Bingo Bango Bongo', ['Bingo', 'Bango', 'Bongo']],
    ]);
  });
});

describe('saving awards', () => {
  async function setup() {
    const db = await migratedDb();
    await seedRound(db);
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    const awards = new AwardRepository(db, queue, DEVICE, sequentialIds('a'), fixedClock());
    const key = { holeId: HOLE_1, scoringGroupId: null, kind: 'FIRST_ON_GREEN' as AwardKind };
    const record = (roundPlayerId: RoundPlayerId | null) =>
      awards.recordAward({ ...key, roundId: ROUND, roundPlayerId, updatedBy: USER });
    return { db, queue, awards, key, record };
  }

  it('keeps one row per award, with a queued mutation for every change', async () => {
    const { db, queue, record } = await setup();
    await record(PLAYER_JP);
    const saved = await record(PLAYER_PAUL);
    expect(saved).toMatchObject({ roundPlayerId: PLAYER_PAUL, version: 2 });
    expect((await loadRoundContext(db, ROUND))!.awards).toEqual([saved]);
    const queued = await queue.list(db);
    expect(queued.map((m) => [m.entityType, m.operation])).toEqual([
      ['hole_award', 'UPSERT'],
      ['hole_award', 'UPSERT'],
    ]);
    expect(queued[1]!.payload).not.toHaveProperty('syncStatus');
  });

  it('clearing forgets an unsent award, and queues a DELETE for a sent one', async () => {
    const { db, queue, awards, key, record } = await setup();
    await record(null);
    await awards.clearAward(ROUND, key);
    expect(await queue.list(db)).toEqual([]);
    await record(PLAYER_JP);
    await db.run(`UPDATE local_mutations SET status = 'SYNCED'`);
    await awards.clearAward(ROUND, key);
    expect((await queue.list(db)).map((m) => m.operation)).toEqual(['UPSERT', 'DELETE']);
    expect((await loadRoundContext(db, ROUND))!.awards).toEqual([]);
  });

  it('refuses a player from another group, and a finished round', async () => {
    const { db, record, awards, key } = await setup();
    await db.run(`UPDATE round_players SET scoring_group_id = 'g2' WHERE id = ?`, [PLAYER_PAUL]);
    await expect(record(PLAYER_PAUL)).rejects.toBeInstanceOf(InvalidScoreError);
    await record(PLAYER_JP);
    await db.run(`UPDATE rounds SET status = 'COMPLETE'`);
    await expect(record(null)).rejects.toBeInstanceOf(InvalidScoreError);
    await expect(awards.clearAward(ROUND, key)).rejects.toBeInstanceOf(InvalidScoreError);
    expect((await loadRoundContext(db, ROUND))!.awards).toHaveLength(1);
  });
});

it('finishes a round with both games and putts, and statistics count them', async () => {
  const db = await migratedDb();
  const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
  const rounds = new RoundRepository(db, queue, registry, sequentialIds('r'));
  const awards = new AwardRepository(db, queue, DEVICE, sequentialIds('a'));
  await playRound(db, rounds, registry, {
    id: 'x',
    day: 1,
    cards: { JP: PARS, Paul: parsPlus({ 1: 1 }), Ann: parsPlus({ 1: 2 }) },
    games: [
      { key: STROKE_PLAY_KEY, configuration: DEFAULT_STROKE_PLAY_CONFIG },
      { key: BINGO_BANGO_BONGO_KEY, configuration: DEFAULT_BINGO_BANGO_BONGO_CONFIG },
    ],
    finish: false,
  });
  // Ann plays in another group with a fourth golfer, so JP and Paul's points are not hers to lose.
  await db.exec(`
    UPDATE round_players SET scoring_group_id = CASE id WHEN 'x-Ann' THEN 'g2' ELSE 'g1' END;
    INSERT INTO round_players (id, round_id, guest_profile_id, display_name_snapshot, scoring_group_id, start_order)
      VALUES ('x-Di', 'x', 'guest-di', 'Di', 'g2', 3);
    UPDATE score_events SET putts = 2 WHERE round_player_id = 'x-JP';
    UPDATE score_events SET putts = 1 WHERE id IN ('x-JP-0', 'x-JP-1');
    UPDATE score_events SET putts = 3 WHERE id = 'x-JP-2' OR id = 'x-Paul-0';
  `);
  const roundId = asId<'RoundId'>('x');
  for (let n = 1; n <= 18; n++)
    for (const kind of AWARD_KINDS)
      await awards.recordAward({
        roundId,
        holeId: asId<'HoleId'>(`course-18-${n}`),
        scoringGroupId: group('g1'),
        kind,
        roundPlayerId: asId<'RoundPlayerId'>(kind === 'FIRST_IN_HOLE' ? 'x-JP' : 'x-Paul'),
        updatedBy: USER,
      });

  const context = (await loadRoundContext(db, roundId))!;
  const instances = await loadGameInstances(db, roundId);
  const results = buildRoundResults(registry, context, instances);
  expect(results.players.map((p) => p.putts)).toEqual([
    '35 putts',
    '3 putts on 1 hole',
    null,
    null,
  ]);
  await rounds.finishRound(
    roundId,
    USER,
    openMessages(buildRoundCheck(registry, context, instances)),
  );

  const finished = await new StatisticsRepository(db).loadRounds(USER);
  const jp = buildPersonStats(finished, USER)!;
  expect(jp.putting).toMatchObject({ holes: 18, perRound: 35 });
  expect(jp.putting!.oneOrFewer).toBeCloseTo(2 / 18);
  expect(jp.putting!.threeOrMore).toBeCloseTo(1 / 18);
  // Di has no scores, so Stroke Play is undecided; group 1's points are decided.
  expect(jp.games).toEqual([{ gameKey: BINGO_BANGO_BONGO_KEY, won: 0, decided: 1 }]);
  expect(buildPersonStats(finished, 'guest-paul')!.wins).toEqual({ won: 1, decided: 1 });
  const ann = buildPersonStats(finished, 'guest-ann')!;
  expect(ann.wins).toEqual({ won: 0, decided: 0 });
  expect(ann.putting).toBeNull();
});
