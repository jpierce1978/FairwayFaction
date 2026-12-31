import { buildRoundCheck, buildRoundResults, openMessages } from '@/domains/rounds/finish';
import { validateSetup } from '@/domains/rounds/setup';
import { AWARD_KINDS } from '@/domains/scoring/awards';
import { buildPersonStats, headToHead } from '@/domains/statistics/statistics';
import { calculateGames } from '@/games';
import type { CompetitionState } from '@/games/core/competitions';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { InvalidScoreError } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import type { NewRound } from '@/domains/rounds/setup';
import { USER } from './helpers/fixtures';
import {
  strokePlay,
  type HoleAwards,
  type PaperResult,
  type PaperRound,
} from './helpers/handScorer';
import { HAND_AWARDS, HAND_CARDS } from './helpers/handRound';
import { PARS } from './helpers/scoring';
import {
  asPaper,
  makeCourse,
  NAMES,
  openPhone,
  paperSides,
  PAPER_GAMES,
  registry,
  seeded,
  setUp,
  startRound,
  type Phone,
  type Random,
} from './helpers/simulation';

const idOf = (round: NewRound, name: string) =>
  round.context.players.find((p) => p.displayNameSnapshot === name)!.id;

/** Enters a whole paper round through the app's own saving code, hole by hole. */
async function enter(phone: Phone, round: NewRound, paper: PaperRound, putts?: Random) {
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

async function readBack(phone: Phone, round: NewRound) {
  const roundId = round.context.round.id;
  const context = (await loadRoundContext(phone.db, roundId))!;
  const instances = await loadGameInstances(phone.db, roundId);
  return { roundId, context, instances };
}

async function finish(phone: Phone, round: NewRound) {
  const { roundId, context, instances } = await readBack(phone, round);
  const check = buildRoundCheck(registry, context, instances);
  await phone.rounds.finishRound(roundId, USER, openMessages(check));
  return check;
}

async function appResults(phone: Phone, round: NewRound) {
  const { context, instances } = await readBack(phone, round);
  return Object.fromEntries(
    calculateGames(registry, context, instances).map((outcome, i) => {
      expect(outcome.status).toBe('OK');
      const { competitions } = outcome.state as { competitions: CompetitionState[] };
      return [instances[i]!.gameDefinitionKey, competitions.map(asPaper)];
    }),
  );
}

describe('a foursome worked out by hand', () => {
  const play = async (games: string[]) => {
    const phone = await openPhone();
    const setup = setUp(await makeCourse(phone, PARS), ['JP', 'Paul', 'Ann', 'Leah'], games);
    const round = await startRound(phone, setup);
    await enter(phone, round, {
      pars: PARS,
      cards: HAND_CARDS,
      ...paperSides(setup),
      awards: [HAND_AWARDS],
    });
    return { phone, round };
  };

  it('scores four games at once, saves the winners, and carries them to statistics', async () => {
    const { phone, round } = await play([
      'stroke-play/overall',
      'modified-stableford/modified',
      'best-ball/two-low-balls-by-nine',
      'bingo-bango-bongo/standard',
    ]);
    const results = await appResults(phone, round);
    expect(results['stroke-play']![0]).toMatchObject({
      total: { JP: 77, Paul: 81, Ann: 74, Leah: 82 },
      winner: 'Ann',
    });
    expect(results['modified-stableford']![0]).toMatchObject({
      total: { JP: 26, Paul: 18, Ann: 32, Leah: 16 },
      winner: 'Ann',
    });
    expect(results['best-ball']).toMatchObject([
      // 36 each; the last six of the front are 25 against 26.
      { total: { 'Team 1': 36, 'Team 2': 36 }, winner: 'Team 1', lastHoles: 6 },
      { total: { 'Team 1': 44, 'Team 2': 43 }, winner: 'Team 2', lastHoles: null },
      { total: { 'Team 1': 35, 'Team 2': 34 }, winner: 'Team 2', lastHoles: null },
      // 43 each; the last six of the back are 29 against 28.
      { total: { 'Team 1': 43, 'Team 2': 43 }, winner: 'Team 2', lastHoles: 6 },
    ]);
    expect(results['bingo-bango-bongo']![0]).toMatchObject({
      total: { JP: 10, Paul: 9, Ann: 26, Leah: 8 },
      winner: 'Ann',
    });

    const { context, instances } = await readBack(phone, round);
    expect(buildRoundCheck(registry, context, instances).clean).toBe(true);
    await finish(phone, round);
    const shown = buildRoundResults(registry, context, instances);
    expect(shown.players.map((p) => `${p.name} ${p.score}`)).toEqual([
      'Ann 74 (+2)',
      'JP 77 (+5)',
      'Paul 81 (+9)',
      'Leah 82 (+10)',
    ]);
    const history = await phone.statistics.loadRounds(USER);
    // Seven competitions: Ann won three alone and three with Leah; JP and Paul won Front #1.
    expect(buildPersonStats(history, 'guest-Ann')!.wins).toEqual({ won: 6, decided: 7 });
    expect(buildPersonStats(history, 'guest-Leah')!.wins).toEqual({ won: 3, decided: 7 });
    const jp = buildPersonStats(history, USER)!;
    expect(jp.wins).toEqual({ won: 1, decided: 7 });
    expect(jp.scoring.map((s) => s.count)).toEqual([0, 1, 12, 4, 1]);
    expect(headToHead(history, USER, 'guest-Ann')).toEqual({ won: 0, lost: 1, tied: 0 });
  });

  it('scores the other settings', async () => {
    const { phone, round } = await play([
      'modified-stableford/traditional',
      'best-ball/two-balls',
      'bingo-bango-bongo/sweep-doubles',
    ]);
    const results = await appResults(phone, round);
    expect(results['modified-stableford']![0]).toMatchObject({
      total: { JP: 31, Paul: 27, Ann: 34, Leah: 28 },
      winner: 'Ann',
    });
    expect(results['best-ball']![0]).toMatchObject({
      total: { 'Team 1': 158, 'Team 2': 156 },
      winner: 'Team 2',
    });
    const one = await play(['best-ball/one-ball']);
    expect((await appResults(one.phone, one.round))['best-ball']![0]).toMatchObject({
      total: { 'Team 1': 71, 'Team 2': 70 },
      winner: 'Team 2',
    });
  });

  it('lists games in the order they were chosen', async () => {
    const games = [
      'bingo-bango-bongo/standard',
      'stroke-play/overall',
      'best-ball/one-ball',
      'modified-stableford/modified',
    ];
    const { phone, round } = await play(games);
    // Real ids are random, so the order may not depend on them.
    await phone.db.exec('PRAGMA foreign_keys = OFF');
    await phone.db.exec(
      `UPDATE game_instances SET id = 'z' || (100 - rowid) WHERE round_id = '${round.context.round.id}'`,
    );
    const { instances } = await readBack(phone, round);
    expect(instances.map((g) => g.gameDefinitionKey)).toEqual(games.map((g) => g.split('/')[0]));
  });
});

const OPTIONS = {
  'stroke-play': ['overall'],
  'modified-stableford': ['modified', 'traditional'],
  'best-ball': ['one-ball', 'two-balls', 'two-low-balls-by-nine'],
  'bingo-bango-bongo': ['standard', 'sweep-doubles'],
};

/** Mostly bogey golf, with some of everything a card can hold. */
function randomStrokes(random: Random, par: number): number {
  if (random.chance(0.02)) return 1;
  if (random.chance(0.02)) return 10 + random.below(21);
  return Math.max(1, par + random.pick([-2, -1, -1, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 3]));
}

describe.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 16])('%i golfers', (size) => {
  const names = NAMES.slice(0, size);

  it.each([
    ['18 holes, full cards', 18, 0],
    ['9 holes, full cards', 9, 0],
    ['18 holes, stopped early', 18, 0.04],
  ] as const)(
    '%s: every total and winner matches the paper scorecard',
    async (kind, length, gap) => {
      for (let n = 0; n < 6; n++) {
        const seed = size * 1000 + kind.length * 10 + length + n;
        const random = seeded(seed);
        const phone = await openPhone();
        const pars = Array.from({ length }, () => random.pick([3, 4, 4, 4, 5, 5, 6]));
        const course = await makeCourse(phone, pars);
        const games = Object.entries(OPTIONS)
          .filter(() => random.chance(0.8))
          .map(([key, options]) => `${key}/${random.pick(options)}`);
        const setup = setUp(course, names, games, random);
        const sides = paperSides(setup);

        // What the written rules say can be played.
        const blocked = games.filter(
          (g) =>
            (g.startsWith('bingo') && sides.groups.some((group) => group.length < 2)) ||
            (g.startsWith('best-ball/two') && sides.teams.some((team) => team.length < 2)) ||
            (g.endsWith('by-nine') && length === 9),
        );
        expect({ seed, valid: validateSetup(setup, registry).valid }).toEqual({
          seed,
          valid: blocked.length === 0,
        });
        const playing = games.filter((g) => !blocked.includes(g));
        const playable = {
          ...setup,
          games: setup.games.filter((g) => playing.some((p) => p === `${g.key}/${g.optionId}`)),
        };

        const missing = () => gap > 0 && random.chance(gap);
        // A small field of low scores makes ties and countbacks common.
        const tight = n % 2 === 0;
        const paper: PaperRound = {
          pars,
          ...sides,
          cards: Object.fromEntries(
            names.map((name) => [
              name,
              pars.map((par) =>
                missing() ? null : tight ? par + random.below(2) : randomStrokes(random, par),
              ),
            ]),
          ),
          awards: sides.groups.map((group) =>
            pars.map((): HoleAwards =>
              Object.fromEntries(
                AWARD_KINDS.flatMap((k) =>
                  missing() ? [] : [[k, random.chance(0.1) ? null : random.pick(group)]],
                ),
              ),
            ),
          ),
        };
        const round = await startRound(phone, playable);
        await enter(phone, round, paper, random);

        const results = await appResults(phone, round);
        const expected: Record<string, PaperResult[]> = Object.fromEntries(
          playing.map((g) => [
            g.split('/')[0],
            PAPER_GAMES[g]!(paper).map((r) => ({ ...r, tied: [...r.tied].sort() })),
          ]),
        );
        expect({ seed, results }).toEqual({ seed, results: expected });

        // Finishing saves exactly the decided wins, and the statistics read the same cards.
        if (!Object.values(paper.cards).some((c) => c.some((s) => s !== null))) continue;
        const check = await finish(phone, round);
        const complete =
          Object.values(paper.cards).every((c) => !c.includes(null)) &&
          Object.values(expected).every((all) => all.every((r) => size === 1 || r.winner !== null));
        if (complete) expect({ seed, clean: check.clean }).toEqual({ seed, clean: true });
        const wins = Object.values(expected)
          .flat()
          .filter((r) => r.winner !== null).length;
        expect(await phone.db.all('SELECT id FROM game_results')).toHaveLength(wins);

        const history = await phone.statistics.loadRounds(USER);
        const totals = strokePlay(paper);
        for (const name of names) {
          const stats = buildPersonStats(history, name === 'JP' ? USER : `guest-${name}`);
          if (totals.thru[name] === 0) expect(stats).toBeNull();
          else
            expect({ seed, name, gross: stats!.cards[0]!.gross, thru: stats!.holesScored }).toEqual(
              {
                seed,
                name,
                gross: totals.total[name],
                thru: totals.thru[name],
              },
            );
        }
        await phone.db.close();
      }
    },
  );
});

describe('edges of a card', () => {
  const start = async (names = ['JP', 'Paul']) => {
    const phone = await openPhone();
    const setup = setUp(await makeCourse(phone, PARS), names, ['stroke-play/overall']);
    return { phone, round: await startRound(phone, setup), setup };
  };

  it('takes the lowest and highest scores there are, and nothing outside them', async () => {
    const { phone, round } = await start();
    const save = (grossScore: number) =>
      phone.scores.recordScore({
        roundId: round.context.round.id,
        roundPlayerId: idOf(round, 'JP'),
        holeId: round.context.holes[0]!.id,
        grossScore,
        updatedBy: USER,
      });
    for (const bad of [0, -1, 31, 4.5, NaN])
      await expect(save(bad)).rejects.toThrow(InvalidScoreError);
    for (const good of [1, 30]) expect((await save(good)).grossScore).toBe(good);
  });

  it('refuses a score for a golfer or a hole that is not in the round', async () => {
    const { phone, round, setup } = await start();
    const other = await startRound(phone, setup);
    const elsewhere = await makeCourse(phone, PARS, 'Another Course');
    const input = {
      roundId: round.context.round.id,
      roundPlayerId: idOf(round, 'JP'),
      holeId: round.context.holes[0]!.id,
      grossScore: 4,
      updatedBy: USER,
    };
    await expect(
      phone.scores.recordScore({ ...input, roundPlayerId: idOf(other, 'JP') }),
    ).rejects.toThrow(InvalidScoreError);
    await expect(
      phone.scores.recordScore({ ...input, holeId: elsewhere.holes[0]!.id }),
    ).rejects.toThrow(InvalidScoreError);
    expect(await phone.db.all('SELECT id FROM score_events')).toEqual([]);
  });

  it('two rounds at once on the same course never mix', async () => {
    const { phone, round, setup } = await start();
    const second = await startRound(phone, setup);
    const flat = (n: number): PaperRound => ({
      pars: PARS,
      ...paperSides(setup),
      cards: { JP: PARS.map(() => n), Paul: PARS.map(() => n + 1) },
      awards: [],
    });
    await enter(phone, round, flat(4));
    await enter(phone, second, flat(5));
    expect((await appResults(phone, round))['stroke-play']![0]!.total).toEqual({
      JP: 72,
      Paul: 90,
    });
    expect((await appResults(phone, second))['stroke-play']![0]!.total).toEqual({
      JP: 90,
      Paul: 108,
    });
    await finish(phone, round);
    expect((await phone.rounds.listInProgress(USER)).map((r) => r.id)).toEqual([
      second.context.round.id,
    ]);
  });

  it('corrects a finished round: the old winner is gone everywhere', async () => {
    const { phone, round, setup } = await start();
    const flat: PaperRound = {
      pars: PARS,
      ...paperSides(setup),
      cards: { JP: PARS, Paul: PARS.map((p, i) => (i === 17 ? p + 1 : p)) },
      awards: [],
    };
    await enter(phone, round, flat);
    await finish(phone, round);
    const wins = async () => buildPersonStats(await phone.statistics.loadRounds(USER), USER)!.wins;
    expect(await wins()).toEqual({ won: 1, decided: 1 });
    await phone.rounds.reopenRound(round.context.round.id, USER);
    await enter(phone, round, {
      ...flat,
      cards: { JP: PARS.map((p, i) => (i === 0 ? p + 4 : p)) },
    });
    await finish(phone, round);
    expect(await wins()).toEqual({ won: 0, decided: 1 });
  });
});
