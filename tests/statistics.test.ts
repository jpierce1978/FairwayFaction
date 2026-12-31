import {
  buildPersonStats,
  buildStandings,
  describeCard,
  describeTrend,
  formatAverage,
  formatAverageToPar,
  headToHead,
} from '@/domains/statistics/statistics';
import type { StatRound } from '@/domains/statistics/types';
import { createProductionRegistry } from '@/games';
import { BEST_BALL_KEY, TWO_LOW_BALLS_CONFIG } from '@/games/best-ball';
import { DEFAULT_STROKE_PLAY_CONFIG, STROKE_PLAY_KEY } from '@/games/stroke-play';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { StatisticsRepository } from '@/infrastructure/database/sqlite/repositories/statisticsRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { asId } from '@/types/ids';
import { DEVICE, USER, migratedDb, sequentialIds } from './helpers/fixtures';
import { PEOPLE, playRound, type PastRound } from './helpers/history';
import { PARS, parsPlus } from './helpers/scoring';

const registry = createProductionRegistry();

describe('statistics from finished rounds', () => {
  let db: SqlDatabase;
  let rounds: RoundRepository;
  beforeEach(async () => {
    db = await migratedDb();
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    rounds = new RoundRepository(db, queue, registry, sequentialIds('r'));
  });
  const play = (past: PastRound) => playRound(db, rounds, registry, past);
  const load = (userId: string = USER) =>
    new StatisticsRepository(db).loadRounds(asId<'UserId'>(userId));
  const statsOf = async (name: keyof typeof PEOPLE) =>
    buildPersonStats(await load(), PEOPLE[name])!;

  it('adds up averages, best round, score types and par averages', async () => {
    await play({ id: 'a', day: 1, cards: { JP: parsPlus({ 1: 1, 2: 2, 3: 1, 4: -1 }) } }); // 75
    await play({ id: 'b', day: 8, cards: { JP: parsPlus({ 1: 1, 4: -2 }) } }); // 71
    const jp = await statsOf('JP');
    expect(jp.cards.map((c) => c.round.id)).toEqual(['b', 'a']);
    expect(jp.holesScored).toBe(36);
    expect(jp.lengths).toHaveLength(1);
    expect(jp.lengths[0]).toMatchObject({
      courseHoles: 18,
      rounds: 2,
      averageGross: 73,
      averageToPar: 1,
      recentToPar: null,
    });
    expect(describeCard(jp.lengths[0]!.best)).toBe('71 (-1)');
    expect(jp.scoring.map((s) => s.count)).toEqual([1, 1, 30, 3, 1]);
    expect(jp.scoring.reduce((total, s) => total + s.share, 0)).toBeCloseTo(1);
    // PARS has four par 3s, ten par 4s and four par 5s.
    expect(jp.byPar.map((p) => [p.par, p.holes])).toEqual([
      [3, 8],
      [4, 20],
      [5, 8],
    ]);
    expect(jp.byPar[0]!.averageStrokes).toBeCloseTo(25 / 8);
    expect(jp.byPar[1]!.averageStrokes).toBeCloseTo(84 / 20);
    expect(jp.byPar[2]!.averageStrokes).toBeCloseTo(37 / 8);
  });

  it('keeps part rounds out of averages, and 9 and 18 holes apart', async () => {
    await play({ id: 'full', day: 1, cards: { JP: parsPlus({ 1: 4 }) } });
    await play({ id: 'rain', day: 2, cards: { JP: PARS.map((p, i) => (i < 5 ? p : null)) } });
    await play({ id: 'nine', day: 3, holes: 9, cards: { JP: PARS.slice(0, 9) } });
    const jp = await statsOf('JP');
    expect(jp.lengths.map((l) => [l.courseHoles, l.rounds, l.averageGross])).toEqual([
      [18, 1, 76],
      [9, 1, 36],
    ]);
    expect(jp.cards.map(describeCard)).toEqual(['36 (E)', '5 of 18 holes', '76 (+4)']);
    expect(jp.holesScored).toBe(32);
  });

  it('counts wins per game without counting strokes twice, and matches Home', async () => {
    const strokePlay = { key: STROKE_PLAY_KEY, configuration: DEFAULT_STROKE_PLAY_CONFIG };
    await play({
      id: 'a',
      day: 1,
      cards: { JP: parsPlus({ 1: -1 }), Paul: PARS },
      games: [
        strokePlay,
        {
          key: STROKE_PLAY_KEY,
          configuration: {
            ...DEFAULT_STROKE_PLAY_CONFIG,
            segments: ['FRONT', 'BACK', 'OVERALL'],
          },
        },
      ],
    });
    await play({ id: 'b', day: 2, cards: { JP: PARS, Paul: parsPlus({ 9: -1 }) } });
    const jp = await statsOf('JP');
    // Back nine was a tie, so it is not a decided competition for either of them.
    expect(jp.games).toEqual([{ gameKey: STROKE_PLAY_KEY, won: 3, decided: 4 }]);
    expect((await statsOf('Paul')).wins).toEqual({ won: 1, decided: 4 });
    expect(jp.lengths[0]).toMatchObject({ rounds: 2, averageGross: 71.5 });
    const home = await rounds.listFinished(USER, 5);
    expect(home.reduce((total, r) => total + r.wins, 0)).toBe(jp.wins.won);
  });

  it("credits a team's win to its members, and leaves out golfers with no team", async () => {
    await play({
      id: 'a',
      day: 1,
      cards: { JP: parsPlus({ 1: -1, 10: -1 }), Paul: PARS, Ann: PARS },
      teams: { One: ['JP'], Two: ['Paul'] },
      games: [
        {
          key: BEST_BALL_KEY,
          configuration: { ...TWO_LOW_BALLS_CONFIG, ballsCounted: 1, ballScoring: 'COMBINED' },
        },
      ],
    });
    expect((await statsOf('JP')).wins).toEqual({ won: 2, decided: 2 });
    expect((await statsOf('Paul')).wins).toEqual({ won: 0, decided: 2 });
    expect((await statsOf('Ann')).wins).toEqual({ won: 0, decided: 0 });
  });

  it('compares two golfers only on rounds both completed', async () => {
    const short = PARS.map((p, i) => (i < 17 ? p : null));
    await play({ id: 'a', day: 1, cards: { JP: PARS, Paul: parsPlus({ 1: 1 }) } });
    await play({ id: 'b', day: 2, cards: { JP: PARS, Paul: PARS } });
    await play({ id: 'c', day: 3, cards: { JP: parsPlus({ 1: 1 }), Paul: PARS } });
    await play({ id: 'd', day: 4, cards: { JP: PARS, Paul: short } });
    await play({ id: 'e', day: 5, cards: { Paul: PARS, Ann: PARS } });
    const all = await load();
    expect(headToHead(all, PEOPLE.JP, PEOPLE.Paul)).toEqual({ won: 1, lost: 1, tied: 1 });
    expect(headToHead(all, PEOPLE.JP, PEOPLE.Ann)).toBeNull();
  });

  it('follows corrections: a reopened round leaves, and returns with the new score', async () => {
    await play({ id: 'a', day: 1, cards: { JP: PARS, Paul: parsPlus({ 1: 1 }) } });
    await rounds.reopenRound(asId<'RoundId'>('a'), USER);
    expect(await load()).toEqual([]);
    await db.run(`UPDATE score_events SET gross_score = 9 WHERE id = 'a-JP-0'`);
    await rounds.finishRound(asId<'RoundId'>('a'), USER, []);
    expect((await statsOf('JP')).wins).toEqual({ won: 0, decided: 1 });
    expect((await statsOf('JP')).lengths[0]!.averageGross).toBe(77);
  });

  it("never shows rounds the golfer wasn't part of, or that aren't finished", async () => {
    await play({ id: 'theirs', day: 1, cards: { Paul: PARS }, createdBy: 'someone-else' });
    await play({ id: 'joined', day: 2, cards: { JP: PARS }, createdBy: 'someone-else' });
    await play({ id: 'organized', day: 3, cards: { Paul: PARS } });
    await play({ id: 'playing', day: 4, cards: { JP: PARS }, finish: false });
    expect((await load()).map((r) => r.id)).toEqual(['organized', 'joined']);
    expect((await load('stranger')).length).toBe(0);
  });
});

/** A round where each golfer is this many strokes over par, spread over their first holes. */
const past = (id: string, over: Record<string, number>, more: Partial<StatRound> = {}) =>
  ({
    id: asId<'RoundId'>(id),
    courseName: 'Course',
    factionId: null,
    courseHoles: 18,
    playedAt: '2026-10-01T17:00:00.000Z',
    players: Object.entries(over).map(([name, strokes]) => ({
      roundPlayerId: `${id}-${name}`,
      personId: name,
      name,
      teamId: null,
      withdrawn: false,
      putts: [],
      holes: [
        { par: 4, strokes: 4, count: 17 },
        { par: 4, strokes: 4 + strokes, count: 1 },
      ],
    })),
    results: [],
    ...more,
  }) satisfies StatRound;

describe('standings', () => {
  const win = (id: string, name: string) => ({
    gameKey: 'g',
    winnerType: 'PLAYER' as const,
    winnerId: `${id}-${name}`,
    entrantIds: null,
  });
  const played = [
    past('c', { ann: 4, bob: 4, cy: 2 }, { results: [win('c', 'cy')] }),
    past('b', { ann: 6, bob: 6 }, { results: [win('b', 'bob')] }),
    past('a', { ann: 5, bob: 5, dee: 9 }, { courseHoles: 9 }),
  ];
  // "a" is a 9-hole course with 18 holes tallied, so nobody has a full card there.
  const places = (order: 'AVERAGE' | 'WINS' | 'ROUNDS') =>
    buildStandings(played, order).rows.map((r) => [r.position, r.name, r.value]);

  it('ranks by average to par, sharing places and listing unranked golfers last', () => {
    expect(places('AVERAGE')).toEqual([
      [1, 'cy', '+2.0'],
      [2, 'ann', '+5.0'],
      [2, 'bob', '+5.0'],
      [null, 'dee', '–'],
    ]);
    expect(buildStandings(played, 'AVERAGE').rows[3]!.detail).toBe('No full 18-hole round yet');
  });

  it('ranks by wins and by rounds played', () => {
    expect(places('WINS')).toEqual([
      [1, 'bob', '1'],
      [1, 'cy', '1'],
      [3, 'ann', '0'],
      [3, 'dee', '0'],
    ]);
    expect(places('ROUNDS')).toEqual([
      [1, 'ann', '3'],
      [1, 'bob', '3'],
      [3, 'cy', '1'],
      [3, 'dee', '1'],
    ]);
    expect(buildStandings(played, 'ROUNDS').rows[2]!.detail).toBe('Played 1 of 3');
  });

  it('shows golfers as level when their averages read the same', () => {
    const many = [
      ...Array.from({ length: 30 }, (_, i) => past(`x${i}`, { ann: 5, bob: i === 0 ? 6 : 5 })),
    ];
    expect(buildStandings(many, 'AVERAGE').rows.map((r) => [r.position, r.value])).toEqual([
      [1, '+5.0'],
      [1, '+5.0'],
    ]);
  });

  it('is empty without scores, and never merges two people who share a name', () => {
    expect(buildStandings([], 'AVERAGE')).toEqual({ rounds: 0, lengths: [], rows: [] });
    const [round] = [past('a', { one: 1, two: 2 })];
    for (const p of round!.players) p.name = 'Sam';
    expect(buildStandings([round!], 'AVERAGE').rows).toHaveLength(2);
  });

  it('does not count someone who withdrew as losing on their own', () => {
    const round = past('a', { ann: 1, bob: 2 }, { results: [win('a', 'ann')] });
    round.players[1] = { ...round.players[1]!, withdrawn: true };
    expect(buildPersonStats([round], 'bob')!.wins).toEqual({ won: 0, decided: 0 });
    round.results = [{ gameKey: 'g', winnerType: 'TEAM', winnerId: 't', entrantIds: null }];
    round.players[1] = { ...round.players[1]!, teamId: 't' };
    expect(buildPersonStats([round], 'bob')!.wins).toEqual({ won: 1, decided: 1 });
  });

  it('compares the last five rounds with the overall average once there are six', () => {
    const run = [1, 1, 1, 1, 1, 13].map((over, i) => past(`t${i}`, { ann: over }));
    expect(buildPersonStats(run.slice(0, 5), 'ann')!.lengths[0]!.recentToPar).toBeNull();
    const [length] = buildPersonStats(run, 'ann')!.lengths;
    expect(length).toMatchObject({ recentToPar: 1, averageToPar: 3 });
    expect(describeTrend(1, 3)).toBe('2.0 better than the overall average');
    expect(describeTrend(3.04, 3)).toBe('same as the overall average');
    expect(describeTrend(4, 3)).toBe('1.0 worse than the overall average');
  });

  it('formats averages', () => {
    expect([0.04, -0.04, 12.34, -1.26].map(formatAverageToPar)).toEqual([
      'E',
      'E',
      '+12.3',
      '-1.3',
    ]);
    expect(formatAverage(84)).toBe('84.0');
  });
});
