import { COURSE_CATALOG } from '@/domains/courses/catalog';
import { buildCourse, noPars, type Par } from '@/domains/courses/setup';
import { buildRoundResults } from '@/domains/rounds/finish';
import {
  guestPlayer,
  memberPlayer,
  setupForFaction,
  validateSetup,
  type RoundSetup,
} from '@/domains/rounds/setup';
import { buildPersonStats, buildStandings } from '@/domains/statistics/statistics';
import { ParsLockedError } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import type { GuestProfileId } from '@/types/ids';
import { USER, sequentialIds } from './helpers/fixtures';
import {
  strokePlay,
  type HoleAwards,
  type PaperResult,
  type PaperRound,
} from './helpers/handScorer';
import {
  appResults,
  enter,
  finish,
  NAMES,
  openPhone,
  PAPER_GAMES,
  paperSides,
  readBack,
  registry,
  seeded,
  setUp,
  startRound,
  type Phone,
  type Random,
} from './helpers/simulation';

/** A full random card for everyone in this setup. */
function paperFor(setup: RoundSetup, pars: readonly number[], random: Random): PaperRound {
  const sides = paperSides(setup);
  const kinds = ['FIRST_ON_GREEN', 'CLOSEST_TO_PIN', 'FIRST_IN_HOLE'] as const;
  return {
    pars,
    ...sides,
    cards: Object.fromEntries(
      setup.players.map((p) => [p.name, pars.map((par) => Math.max(1, par - 1 + random.below(4)))]),
    ),
    awards: sides.groups.map((group) =>
      pars.map((): HoleAwards =>
        Object.fromEntries(kinds.map((k) => [k, random.chance(0.1) ? null : random.pick(group)])),
      ),
    ),
  };
}
const onPaper = (games: readonly string[], paper: PaperRound): Record<string, PaperResult[]> =>
  Object.fromEntries(
    games.map((g) => [
      g.split('/')[0],
      PAPER_GAMES[g]!(paper).map((r) => ({ ...r, tied: [...r.tied].sort() })),
    ]),
  );
const signed = (n: number) => (n === 0 ? 'E' : n > 0 ? `+${n}` : `${n}`);
const personId = (name: string) => (name === 'JP' ? USER : `guest-${name}`);

const newCourse = (pars: readonly Par[], name = '', catalogKey?: string) =>
  buildCourse(
    { name, pars, numberOfHoles: pars.length as 9 | 18, ...(catalogKey ? { catalogKey } : {}) },
    { generateId: sequentialIds(`course-${name}`), timezone: 'UTC' },
  );

describe('rounds started before the pars are set', () => {
  const GAMES = ['stroke-play/overall', 'best-ball/one-ball', 'bingo-bango-bongo/standard'];

  it.each([
    ['no pars', 1],
    ['some pars', 0.4],
    ['one par missing', 0],
  ] as const)('%s: totals are right and nothing is measured against a guess', async (_, share) => {
    for (let seed = 1; seed <= 16; seed++) {
      const random = seeded(seed * 100 + share * 10);
      const phone = await openPhone();
      const length = random.pick([9, 18] as const);
      const real = Array.from({ length }, () => random.pick([3, 4, 4, 5, 6]));
      const known: Par[] = real.map((par) => (random.chance(share) ? null : par));
      known[random.below(length)] = null;
      const names = NAMES.slice(0, 2 + random.below(7));
      const games = names.length === 5 ? GAMES.slice(0, 2) : GAMES; // a group of one can't play BBB
      const setup = setUp(newCourse(known), names, games);
      expect({ seed, valid: validateSetup(setup, registry).valid }).toEqual({ seed, valid: true });
      // Points against par can't start on a guess.
      const points = setUp(newCourse(known), names, ['modified-stableford/modified']);
      expect(validateSetup(points, registry).valid).toBe(false);

      const paper = paperFor(setup, real, random);
      const round = await startRound(phone, setup);
      await enter(phone, round, paper, random);
      expect({ seed, r: await appResults(phone, round) }).toEqual({
        seed,
        r: onPaper(games, paper),
      });

      const shown = async () => {
        const { context, instances } = await readBack(phone, round);
        return buildRoundResults(registry, context, instances);
      };
      const { total } = strokePlay(paper);
      const scores = (r: Awaited<ReturnType<typeof shown>>) =>
        Object.fromEntries(r.players.map((p) => [p.name, p.score]));
      const plain = Object.fromEntries(names.map((n) => [n, `${total[n]}`]));
      const before = await shown();
      expect(scores(before)).toEqual(plain);
      expect(before.parsMissing).toBe(true);
      const boards = before.games.filter((g) => !g.name.startsWith('Bingo'));
      for (const text of boards.flatMap((g) => [
        g.headline,
        ...g.boards.flatMap((b) => b.rows.map((r) => r.score)),
      ]))
        expect(text).not.toMatch(/[(,] ?(E|[+-]\d+)\b/);

      await finish(phone, round);
      const stats = async (name: string) =>
        buildPersonStats(await phone.statistics.loadRounds(USER), personId(name))!;
      for (const name of names) {
        const s = await stats(name);
        expect(s.cards[0]).toMatchObject({ gross: total[name], toPar: null });
        expect(s.holesWithoutPar).toBe(known.filter((p) => p === null).length);
      }

      // The pars can still be filled in afterwards. Winners stay, and the scores to par appear.
      const won = await phone.db.all('SELECT * FROM game_results ORDER BY id');
      const courseId = round.context.course.id;
      await phone.courses.change(courseId, { pars: real, changedBy: USER });
      const par = real.reduce((a, b) => a + b, 0);
      expect(scores(await shown())).toEqual(
        Object.fromEntries(names.map((n) => [n, `${total[n]} (${signed(total[n]! - par)})`])),
      );
      expect(await phone.db.all('SELECT * FROM game_results ORDER BY id')).toEqual(won);
      expect((await stats('JP')).cards[0]!.toPar).toBe(total.JP! - par);
      const wrong = real.map((p, i) => (i === 0 ? (p === 3 ? 4 : 3) : p));
      await expect(
        phone.courses.change(courseId, { pars: wrong, changedBy: USER }),
      ).rejects.toThrow(ParsLockedError);
      await phone.db.close();
    }
  });
});

// Read from each course's own source on 2026-12-31, not copied from the app.
const PUBLISHED: Record<string, number[]> = {
  moore: [5, 3, 4, 3, 4, 4, 4, 5, 4, 5, 4, 3, 4, 3, 4, 5, 4, 4],
  'surrey-hills': [4, 3, 5, 4, 5, 3, 4, 4, 4, 4, 4, 4, 3, 4, 4, 3, 4, 5],
};

it.each(COURSE_CATALOG.map((c) => [c.name, c] as const))(
  '%s: every game, 2 to 16 golfers',
  async (_, entry) => {
    const pars = PUBLISHED[entry.key]!;
    expect(entry.pars).toEqual(pars);
    for (const size of [2, 4, 8, 16]) {
      const random = seeded(size);
      const phone = await openPhone();
      const games = [
        'stroke-play/overall',
        'modified-stableford/modified',
        size === 2 ? 'best-ball/one-ball' : 'best-ball/two-low-balls-by-nine',
        'bingo-bango-bongo/standard',
      ];
      const course = newCourse(entry.pars, entry.name, entry.key);
      const setup = setUp(course, NAMES.slice(0, size), games);
      const paper = paperFor(setup, pars, random);
      const round = await startRound(phone, setup);
      await enter(phone, round, paper, random);
      expect(await appResults(phone, round)).toEqual(onPaper(games, paper));
      await finish(phone, round);
      // Playing there again uses the same course instead of adding another.
      const [saved] = await phone.courses.list();
      await startRound(phone, { ...setup, course: saved! });
      expect(await phone.courses.list()).toHaveLength(1);
      await phone.db.close();
    }
  },
);

describe('rounds started from a saved group', () => {
  const guests = (names: readonly string[]) =>
    names.map((n) => ({ id: `guest-${n}` as GuestProfileId, displayName: n }));
  const me = memberPlayer(USER, 'JP', null);

  async function groupPhone(names: readonly string[]) {
    const phone = await openPhone();
    await phone.db.run(
      `INSERT INTO profiles (user_id, display_name, updated_at)
       VALUES (?, 'JP', ?)`,
      [USER, phone.clock()],
    );
    const id = await phone.factions.create(USER, {
      name: 'Saturday Crew',
      homeCourseId: null,
      guests: guests(names),
      timezone: 'UTC',
    });
    return { phone, id };
  }
  const usualRound = async (phone: Phone, id: string): Promise<RoundSetup> => {
    const details = (await phone.factions.list(USER)).find((f) => f.faction.id === id)!;
    const lastId = await phone.rounds.latestInFaction(details.faction.id);
    const context = lastId && (await loadRoundContext(phone.db, lastId));
    const last = context
      ? { context, instances: await loadGameInstances(phone.db, context.round.id) }
      : null;
    return setupForFaction(details, last, await phone.courses.list(), me, registry);
  };

  it.each([1, 2, 3, 4, 5, 6])('season %i: four rounds with a changing roster', async (seed) => {
    const random = seeded(seed);
    const { phone, id } = await groupPhone(['Paul', 'Ann', 'Leah', 'Bob', 'Cy', 'Dee', 'Eli']);
    const pars = PUBLISHED.moore!;
    const games = [
      'stroke-play/overall',
      'modified-stableford/modified',
      'best-ball/one-ball',
      'bingo-bango-bongo/standard',
    ];
    const chosen = setUp(newCourse(pars, 'Moore', 'moore'), ['JP'], games);
    const played: PaperRound[] = [];
    let expected = ['JP', 'Paul', 'Ann', 'Leah', 'Bob', 'Cy', 'Dee', 'Eli'];
    let roster = expected.slice(1);
    for (let r = 0; r < 4; r++) {
      let setup = await usualRound(phone, id);
      expect(setup.players.map((p) => p.name).sort()).toEqual([...expected].sort());
      if (r === 0) setup = { ...setup, course: chosen.course, games: chosen.games };
      expect(setup.games).toEqual(chosen.games);
      expect(setup.course!.course.id).toBe(chosen.course!.course.id);
      // One regular sits out and a visitor joins; neither changes who is in the group.
      const out = random.pick(setup.players.slice(1));
      const visitor = guestPlayer(`guest-Visitor${r}`, `Visitor${r}`);
      setup = { ...setup, players: [...setup.players.filter((p) => p !== out), visitor] };
      expect(validateSetup(setup, registry).valid).toBe(true);
      const paper = paperFor(setup, pars, random);
      const round = await startRound(phone, setup);
      await enter(phone, round, paper, random);
      expect(await appResults(phone, round)).toEqual(onPaper(games, paper));
      await finish(phone, round);
      played.push(paper);
      expected = setup.players.map((p) => p.name).filter((n) => !n.startsWith('Visitor'));
      if (r === 1) {
        // Someone new joins the group, and is in the next round.
        roster = [...roster, 'Fay'];
        await phone.factions.update(USER, id as never, {
          name: 'Saturday Crew',
          homeCourseId: null,
          guests: guests(roster),
        });
        expected = [...expected, 'Fay'];
      }
    }

    // Averages and wins for the season, from the paper cards alone.
    const history = await phone.statistics.loadRounds(USER);
    expect(history.every((r) => r.factionId === id)).toBe(true);
    const members = new Set(['JP', ...roster].map(personId));
    const parTotal = pars.reduce((a, b) => a + b, 0);
    const rows = buildStandings(history, 'AVERAGE', 18, members).rows;
    for (const name of ['JP', ...roster]) {
      const rounds = played.filter((p) => p.cards[name]);
      const totals = rounds.map((p) => p.cards[name]!.reduce<number>((a, b) => a + b!, 0));
      const row = rows.find((r) => r.personId === personId(name));
      if (totals.length === 0) {
        expect(row).toBeUndefined();
        continue;
      }
      const average = totals.reduce((a, b) => a + b, 0) / totals.length;
      expect({ name, d: row!.detail }).toEqual({
        name,
        d: expect.stringContaining(
          `Average ${(Math.round(average * 10) / 10).toFixed(1)} over ${totals.length} round`,
        ),
      });
      const toPar = Math.round((average - parTotal) * 10) / 10;
      expect(row!.value).toBe(toPar === 0 ? 'E' : `${toPar > 0 ? '+' : ''}${toPar.toFixed(1)}`);
      const wins = rounds.reduce((sum, p) => {
        const team = `Team ${p.teams.findIndex((t) => t.includes(name)) + 1}`;
        return (
          sum +
          Object.values(onPaper(games, p))
            .flat()
            .filter((g) => g.winner === name || g.winner === team).length
        );
      }, 0);
      expect({ name, won: buildPersonStats(history, personId(name))!.wins.won }).toEqual({
        name,
        won: wins,
      });
    }
    expect(rows.some((r) => r.name.startsWith('Visitor'))).toBe(false);
    await phone.db.close();
  });
});
