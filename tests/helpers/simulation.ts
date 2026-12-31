import { AWARD_KINDS } from '@/domains/scoring/awards';
import { buildRoundCheck, openMessages } from '@/domains/rounds/finish';
import { calculateGames } from '@/games';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import type { CourseDetails } from '@/domains/courses/setup';
import {
  buildRound,
  chooseOption,
  emptySetup,
  groupsOf,
  guestPlayer,
  memberPlayer,
  randomize,
  teamsOf,
  toggleGame,
  togglePlayer,
  type NewRound,
  type RoundSetup,
} from '@/domains/rounds/setup';
import { createProductionRegistry } from '@/games';
import type { CompetitionState } from '@/games/core/competitions';
import { playableGames } from '@/games/options';
import { MIGRATIONS, runMigrations } from '@/infrastructure/database/sqlite';
import { AwardRepository } from '@/infrastructure/database/sqlite/repositories/awardRepository';
import { CourseRepository } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { FactionRepository } from '@/infrastructure/database/sqlite/repositories/factionRepository';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import { StatisticsRepository } from '@/infrastructure/database/sqlite/repositories/statisticsRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { DEVICE, USER, sequentialIds } from './fixtures';
import {
  bingoBangoBongo,
  oneBall,
  stableford,
  strokePlay,
  twoBalls,
  twoLowBalls,
  type PaperResult,
  type PaperRound,
} from './handScorer';
import { createNodeSqliteDatabase } from './nodeSqlite';

/** Repeatable randomness (mulberry32): a failing round can always be played again from its seed. */
export function seeded(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const below = (n: number) => Math.floor(next() * n);
  return {
    next,
    below,
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]): T => items[below(items.length)]!,
  };
}
export type Random = ReturnType<typeof seeded>;

export const registry = createProductionRegistry();
export const NAMES = [
  ...['JP', 'Paul', 'Ann', 'Leah', 'Enrique', 'Bob', 'Cy', 'Dee'],
  ...['Eli', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kit', 'Lou'],
];

/** The app's own services on one phone. Opening the same file again is restarting the app. */
export async function openPhone(path?: string, session = '1') {
  const db = createNodeSqliteDatabase(path);
  await runMigrations(db, MIGRATIONS);
  const id = (kind: string) => sequentialIds(`${kind}${session}`);
  // Always later than any earlier session, and never the same moment twice.
  let tick = Number(session) * 10_000_000;
  const clock = () => new Date(Date.UTC(2026, 9, 10) + ++tick).toISOString();
  const queue = new MutationQueue({ deviceId: DEVICE, generateId: id('m'), clock });
  return {
    db,
    registry,
    queue,
    clock,
    courses: new CourseRepository(db, queue, id('c')),
    factions: new FactionRepository(db, queue, id('f'), clock),
    rounds: new RoundRepository(db, queue, registry, id('r'), clock),
    scores: new ScoreRepository(db, queue, DEVICE, id('s'), clock),
    awards: new AwardRepository(db, queue, DEVICE, id('a'), clock),
    statistics: new StatisticsRepository(db),
  };
}
export type Phone = Awaited<ReturnType<typeof openPhone>>;

export const makeCourse = (phone: Phone, pars: readonly number[], name = 'Test Links') =>
  phone.courses.create({
    name,
    numberOfHoles: pars.length as 9 | 18,
    pars,
    timezone: 'UTC',
    createdBy: USER,
  });

/** The settings a golfer can choose on the Games screen, and how paper scores each of them. */
export const PAPER_GAMES: Record<string, (paper: PaperRound) => PaperResult[]> = {
  'stroke-play/overall': (p) => [strokePlay(p)],
  'modified-stableford/modified': (p) => [stableford(p, 'modified')],
  'modified-stableford/traditional': (p) => [stableford(p, 'traditional')],
  'best-ball/one-ball': (p) => [oneBall(p)],
  'best-ball/two-balls': (p) => [twoBalls(p)],
  'best-ball/two-low-balls-by-nine': twoLowBalls,
  'bingo-bango-bongo/standard': (p) => bingoBangoBongo(p, false),
  'bingo-bango-bongo/sweep-doubles': (p) => bingoBangoBongo(p, true),
};

export function setUp(
  course: CourseDetails,
  names: readonly string[],
  games: readonly string[],
  random?: Random,
): RoundSetup {
  let setup = emptySetup(memberPlayer(USER, names[0]!, null));
  setup = { ...setup, course };
  for (const name of names.slice(1))
    setup = togglePlayer(setup, guestPlayer(`guest-${name}`, name));
  for (const choice of games) {
    const [key, option] = choice.split('/') as [string, string];
    const game = playableGames(registry).find((g) => g.module.key === key)!;
    setup = chooseOption(toggleGame(setup, game), key, option);
  }
  if (!random) return setup;
  // The way "Randomize" and the arrange screens leave them.
  const teams = random.chance(0.5) ? randomize(teamsOf(setup), random.next) : null;
  const groups = random.chance(0.5) ? randomize(groupsOf(setup), random.next) : null;
  return { ...setup, teams, groups };
}

export const startRound = async (phone: Phone, setup: RoundSetup) => {
  const round = buildRound(
    { ...setup, course: setup.course! },
    {
      registry,
      userId: USER,
      generateId: sequentialIds(`round-${phone.clock()}`),
      now: phone.clock(),
    },
  );
  await phone.rounds.startRound(round);
  return round;
};

/** Who is on which team and in which group, by name, read from the setup rather than the round. */
export function paperSides(setup: RoundSetup): Pick<PaperRound, 'teams' | 'groups'> {
  const nameOf = new Map(setup.players.map((p) => [p.key, p.name] as const));
  const named = (buckets: string[][]) => buckets.map((b) => b.map((k) => nameOf.get(k)!));
  return { teams: named(teamsOf(setup)), groups: named(groupsOf(setup)) };
}

/** What the app worked out, in the same shape as the paper result. */
export function asPaper(c: CompetitionState): PaperResult {
  const nameOf = (id: string) => c.standings.find((s) => s.entrantId === id)!.name;
  return {
    total: Object.fromEntries(c.standings.map((s) => [s.name, s.total])),
    thru: Object.fromEntries(c.standings.map((s) => [s.name, s.holesPlayed])),
    winner: c.winnerId === null ? null : nameOf(c.winnerId),
    lastHoles: c.wonOnLastHoles,
    tied: c.unresolvedTie.map(nameOf).sort(),
  };
}

export const idOf = (round: NewRound, name: string) =>
  round.context.players.find((p) => p.displayNameSnapshot === name)!.id;

/** Enters a whole paper round through the app's own saving code, hole by hole. */
export async function enter(phone: Phone, round: NewRound, paper: PaperRound, putts?: Random) {
  const { holes, players } = round.context;
  const roundId = round.context.round.id;
  for (const [i, hole] of holes.entries()) {
    for (const [name, card] of Object.entries(paper.cards)) {
      const grossScore = card[i]!;
      if (grossScore === null) continue;
      await phone.scores.recordScore({
        roundId,
        roundPlayerId: idOf(round, name),
        holeId: hole.id,
        grossScore,
        ...(putts ? { putts: putts.below(grossScore) } : {}),
        updatedBy: USER,
      });
    }
    for (const [g, names] of paper.groups.entries())
      for (const kind of AWARD_KINDS) {
        const name = paper.awards[g]?.[i]?.[kind];
        if (name === undefined) continue;
        await phone.awards.recordAward({
          roundId,
          holeId: hole.id,
          kind,
          scoringGroupId: players.find((p) => p.displayNameSnapshot === names[0])!.scoringGroupId,
          roundPlayerId: name === null ? null : idOf(round, name),
          updatedBy: USER,
        });
      }
  }
}

export async function readBack(phone: Phone, round: NewRound) {
  const roundId = round.context.round.id;
  const context = (await loadRoundContext(phone.db, roundId))!;
  const instances = await loadGameInstances(phone.db, roundId);
  return { roundId, context, instances };
}

export async function finish(phone: Phone, round: NewRound) {
  const { roundId, context, instances } = await readBack(phone, round);
  const check = buildRoundCheck(registry, context, instances);
  await phone.rounds.finishRound(roundId, USER, openMessages(check));
  return check;
}

export async function appResults(phone: Phone, round: NewRound) {
  const { context, instances } = await readBack(phone, round);
  return Object.fromEntries(
    calculateGames(registry, context, instances).map((outcome, i) => {
      expect(outcome.status).toBe('OK');
      const { competitions } = outcome.state as { competitions: CompetitionState[] };
      return [instances[i]!.gameDefinitionKey, competitions.map(asPaper)];
    }),
  );
}
