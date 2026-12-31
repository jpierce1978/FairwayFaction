import { COURSE_CATALOG } from '@/domains/courses/catalog';
import {
  buildCourse,
  describeCourse,
  findCourses,
  noPars,
  parOf,
  totalPar,
  validateNewCourse,
  type CourseDetails,
  type SavedCourse,
} from '@/domains/courses/setup';
import { buildRoundResults, buildRoundCheck, openMessages } from '@/domains/rounds/finish';
import { scorecardText } from '@/domains/scoring/scorecardText';
import { buildPersonStats, buildStandings, describeCard } from '@/domains/statistics/statistics';
import {
  buildRound,
  chooseOption,
  emptySetup,
  groupsOf,
  guestPlayer,
  memberPlayer,
  moveTo,
  randomize,
  resolveGuest,
  setupFromRound,
  splitNames,
  teamsOf,
  toggleGame,
  togglePlayer,
  validateSetup,
  type RoundSetup,
} from '@/domains/rounds/setup';
import { createProductionRegistry } from '@/games';
import { createTestRegistry } from './helpers/lowTotal';
import { playableGames } from '@/games/options';
import { CourseRepository } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import { StatisticsRepository } from '@/infrastructure/database/sqlite/repositories/statisticsRepository';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { asId } from '@/types/ids';
import { DEVICE, USER, migratedDb, sequentialIds } from './helpers/fixtures';

const registry = createProductionRegistry();
const games = playableGames(registry);
const game = (key: string) => games.find((g) => g.module.key === key)!;
const me = memberPlayer(USER, 'JP', 8.4);
const guests = ['Paul', 'Leah', 'Enrique', 'Bob', 'Mike'].map((n) => guestPlayer(`g-${n}`, n));
const NOW = '2026-10-10T17:00:00.000Z';

const course = (numberOfHoles: 9 | 18 = 18): CourseDetails => {
  const id = asId<'CourseId'>('c');
  return {
    course: { id, name: 'Surrey Hills', location: null, timezone: 'UTC', numberOfHoles },
    holes: Array.from({ length: numberOfHoles }, (_, i) => ({
      id: asId<'HoleId'>(`h${i + 1}`),
      courseId: id,
      holeNumber: i + 1,
      par: 4,
    })),
  };
};

/** JP plus this many guests. */
const setupWith = (guestCount: number, over: Partial<RoundSetup> = {}): RoundSetup => ({
  ...guests.slice(0, guestCount).reduce(togglePlayer, emptySetup(me)),
  course: course(),
  ...over,
});
const messages = (setup: RoundSetup) => {
  const result = validateSetup(setup, registry);
  return result.valid ? [] : result.issues.map((i) => i.message);
};
const sizes = (buckets: string[][]) => buckets.map((b) => b.length);

describe('course entry', () => {
  it('needs a name and a par for every hole', () => {
    const pars = Array<number>(9).fill(4);
    expect(validateNewCourse({ name: 'Home', numberOfHoles: 9, pars }).valid).toBe(true);
    expect(validateNewCourse({ name: ' ', numberOfHoles: 9, pars })).toMatchObject({
      issues: [{ code: 'NAME_REQUIRED' }],
    });
    for (const bad of [pars.slice(1), [...pars.slice(1), 2]])
      expect(validateNewCourse({ name: 'Home', numberOfHoles: 9, pars: bad })).toMatchObject({
        issues: [{ code: 'INVALID_PARS' }],
      });
    expect(validateNewCourse({ name: 'Home', numberOfHoles: 9, pars: noPars(9) }).valid).toBe(true);
  });
});

describe('finding a course', () => {
  const saved = (
    name: string,
    over: Partial<SavedCourse> = {},
    catalogKey?: string,
  ): SavedCourse => ({
    ...buildCourse(
      { name, numberOfHoles: 18, pars: noPars(18), catalogKey },
      { generateId: sequentialIds(name), timezone: 'UTC' },
    ),
    isFavorite: false,
    lastPlayedAt: null,
    parsLocked: false,
    ...over,
  });
  const names = (list: { course: { name: string } }[]) => list.map((c) => c.course.name);

  it('lists favorites first, then the latest played', () => {
    const mine = [
      saved('Alder'),
      saved('Birch', { lastPlayedAt: '2026-10-01' }),
      saved('Cedar', { lastPlayedAt: '2026-10-09' }),
      saved('Dogwood', { isFavorite: true }),
    ];
    expect(names(findCourses(mine, [], '').saved)).toEqual(['Dogwood', 'Cedar', 'Birch', 'Alder']);
    expect(names(findCourses(mine, [], ' bir').saved)).toEqual(['Birch']);
  });

  it('finds ready-made courses by any word, unless they are already on the phone', () => {
    const keys = (mine: SavedCourse[], typed: string) =>
      findCourses(mine, COURSE_CATALOG, typed).readyMade.map((c) => c.key);
    expect(keys([], 'athletic moore')).toEqual(['moore']);
    expect(keys([], 'nowhere')).toEqual([]);
    expect(keys([saved('surrey hills')], '')).toEqual(['moore']);
    expect(keys([saved('My Moore', {}, 'moore')], '')).toEqual(['surrey-hills']);
  });

  it('comes with pars that add up to the published totals', () => {
    const nines = (key: string) => {
      const { pars } = COURSE_CATALOG.find((c) => c.key === key)!;
      return [pars.length, totalPar(pars.slice(0, 9)), totalPar(pars.slice(9))];
    };
    expect(nines('moore')).toEqual([18, 36, 36]);
    expect(nines('surrey-hills')).toEqual([18, 36, 35]);
  });
});

describe('round setup', () => {
  it('reads several names at once', () => {
    expect(splitNames(' Paul, Leah and Sam ,, Ann & Bob, and Andy')).toEqual([
      'Paul',
      'Leah',
      'Sam',
      'Ann',
      'Bob',
      'Andy',
    ]);
    expect(splitNames('  ')).toEqual(['']);
  });

  it('asks for pars only when a game is played against them', () => {
    const quick = buildCourse(
      { name: '', numberOfHoles: 18, pars: noPars(18) },
      { generateId: sequentialIds('q'), timezone: 'UTC' },
    );
    expect(describeCourse(quick)).toBe('18 holes • Pars not set');
    for (const { module } of games)
      expect(messages(toggleGame(setupWith(3, { course: quick }), game(module.key)))).toEqual(
        module.key === 'modified-stableford'
          ? ['Modified Stableford needs the par of every hole.']
          : [],
      );
  });

  it('can start with only a course and one player', () => {
    expect(messages(setupWith(0, { course: null }))).toEqual(['Choose a course.']);
    expect(messages(setupWith(0))).toEqual([]);
    expect(messages(togglePlayer(setupWith(0), me))).toEqual(['Select at least one player.']);
  });

  it('every ready-made game option is accepted by its own rules', () => {
    for (const { module, options } of games)
      for (const { id } of options) {
        const setup = toggleGame(setupWith(3), game(module.key));
        expect(messages(chooseOption(setup, module.key, id))).toEqual([]);
      }
  });

  it("shows the game's own reason when it does not fit the players or the course", () => {
    const bestBall = toggleGame(setupWith(1), game('best-ball'));
    expect(messages(bestBall)).toEqual([]);
    expect(messages(chooseOption(bestBall, 'best-ball', 'two-balls'))[0]).toMatch(
      /Team 1 has 1 player/,
    );
    const nine = { ...toggleGame(setupWith(3), game('best-ball')), course: course(9) };
    expect(messages(chooseOption(nine, 'best-ball', 'two-low-balls-by-nine'))).toContain(
      'This course has no back nine.',
    );
  });

  it('never offers the development sample game', () => {
    const keys = playableGames(createTestRegistry()).map((g) => g.module.key);
    expect(keys).toEqual(['stroke-play', 'modified-stableford', 'best-ball', 'bingo-bango-bongo']);
  });

  it('splits players evenly into foursomes and teams', () => {
    expect(sizes(groupsOf(setupWith(3)))).toEqual([4]);
    expect(sizes(groupsOf(setupWith(4)))).toEqual([3, 2]);
    expect(sizes(teamsOf(setupWith(3)))).toEqual([2, 2]);
    expect(sizes(teamsOf(setupWith(5)))).toEqual([3, 3]);
  });

  it('keeps an arrangement when someone leaves or arrives late', () => {
    const setup = setupWith(3, { teams: [[USER, 'g-Leah', 'g-Paul'], ['g-Enrique']] });
    const late = togglePlayer(togglePlayer(setup, guests[0]!), guests[3]!);
    expect(teamsOf(late)).toEqual([
      [USER, 'g-Leah'],
      ['g-Enrique', 'g-Bob'],
    ]);
  });

  it('moves players between teams, into new ones, and drops empty ones', () => {
    const teams = [['a', 'b'], ['c']];
    expect(moveTo(teams, 'a', 1)).toEqual([['b'], ['c', 'a']]);
    expect(moveTo(teams, 'a', 2)).toEqual([['b'], ['c'], ['a']]);
    expect(moveTo(teams, 'c', 0)).toEqual([['a', 'b', 'c']]);
  });

  it('randomizes without losing anyone', () => {
    const mixed = randomize(
      [
        ['a', 'b', 'c'],
        ['d', 'e'],
      ],
      () => 0,
    );
    expect(sizes(mixed)).toEqual([3, 2]);
    expect(mixed.flat()).not.toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(mixed.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('reuses a known guest and refuses a second player with the same name', () => {
    const setup = setupWith(1);
    expect(resolveGuest(setup, guests, ' leah ', () => 'new')).toEqual({
      ok: true,
      player: guests[1],
    });
    expect(resolveGuest(setup, guests, 'Sam', () => 'new')).toMatchObject({
      player: { key: 'new', name: 'Sam' },
    });
    for (const taken of ['paul', 'JP', '  ', 'x'.repeat(31)])
      expect(resolveGuest(setup, guests, taken, () => 'new').ok).toBe(false);
  });
});

describe('saving a round', () => {
  let db: SqlDatabase;
  let rounds: RoundRepository;
  let courses: CourseRepository;
  const ids = sequentialIds('n');
  beforeEach(async () => {
    db = await migratedDb();
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    rounds = new RoundRepository(db, queue, registry, sequentialIds('r'));
    courses = new CourseRepository(db, queue, ids);
  });
  const build = (setup: RoundSetup, now = NOW) =>
    buildRound(
      { ...setup, course: setup.course! },
      { registry, userId: USER, generateId: ids, now },
    );
  const count = async (table: string) =>
    (await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
  const newCourse = () =>
    courses.create({
      name: ' Surrey Hills ',
      numberOfHoles: 18,
      pars: [5, ...Array<number>(17).fill(4)],
      timezone: 'America/Chicago',
      createdBy: USER,
    });

  it('stores exactly the round that was set up, and queues every row, parents first', async () => {
    const saved = await newCourse();
    expect(await courses.list()).toEqual([saved]);
    const picked = { course: saved.course, holes: saved.holes };
    const setup = toggleGame({ ...setupWith(4), course: picked }, game('best-ball'));
    const round = build(setup);
    await rounds.startRound(round);

    const { context, instances } = round;
    expect(await loadRoundContext(db, context.round.id)).toEqual({
      ...context,
      teamMembers: expect.arrayContaining([...context.teamMembers]),
    });
    expect(await loadGameInstances(db, context.round.id)).toEqual(instances);

    const queued = await db.all<{ entity_type: string; payload: string }>(
      'SELECT entity_type, payload FROM local_mutations ORDER BY rowid',
    );
    expect([...new Set(queued.map((q) => q.entity_type))]).toEqual([
      'course',
      'hole',
      'guest_profile',
      'round',
      'round_player',
      'round_team',
      'round_team_member',
      'game_instance',
    ]);
    expect(queued).toHaveLength(1 + 18 + 4 + 1 + 5 + 2 + 5 + 1);
    expect(JSON.parse(queued[0]!.payload)).toMatchObject({ createdBy: USER });
  });

  it('plays a Quick Round to the end with no pars, and compares it with par once they are set', async () => {
    const quick = buildCourse(
      { name: '', numberOfHoles: 9, pars: noPars(9) },
      { generateId: ids, timezone: 'UTC' },
    );
    const scores = new ScoreRepository(
      db,
      new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('sm') }),
      DEVICE,
      sequentialIds('s'),
    );
    const cards = [
      [4, 5, 3, 6, 4, 4, 5, 3, 4], // 38
      [5, 5, 4, 6, 4, 4, 5, 3, 4], // 40
    ];
    const play = async (setup: RoundSetup, at: string) => {
      const round = build(toggleGame(setup, game('stroke-play')), at);
      const roundId = await rounds.startRound(round);
      for (const [i, player] of round.context.players.entries())
        for (const [h, hole] of round.context.holes.entries())
          await scores.recordScore({
            roundId,
            roundPlayerId: player.id,
            holeId: hole.id,
            grossScore: cards[i]![h]!,
            updatedBy: USER,
          });
      const context = (await loadRoundContext(db, roundId))!;
      const check = buildRoundCheck(registry, context, round.instances);
      expect(check.clean).toBe(true);
      await rounds.finishRound(roundId, USER, openMessages(check));
      return { roundId, instances: round.instances };
    };
    const { roundId, instances } = await play({ ...setupWith(1), course: quick }, NOW);
    const results = async () =>
      buildRoundResults(registry, (await loadRoundContext(db, roundId))!, instances);
    const statRounds = () => new StatisticsRepository(db).loadRounds(USER);

    const before = await results();
    expect(before.parsMissing).toBe(true);
    expect(before.players.map((p) => p.score)).toEqual(['38', '40']);
    expect(before.games[0]!.headline).toBe('JP wins (38)');
    expect(before.games[0]!.boards[0]!.rows.map((r) => [r.name, r.score])).toEqual([
      ['JP', '38'],
      ['Paul', '40'],
    ]);
    expect(scorecardText((await loadRoundContext(db, roundId))!)).toContain('Par: ? ? ?');
    const unset = buildPersonStats(await statRounds(), USER)!;
    expect(unset).toMatchObject({ holesScored: 9, holesWithoutPar: 9, scoring: [], byPar: [] });
    expect(unset.lengths[0]).toMatchObject({ averageGross: 38, averageToPar: null });
    expect(unset.cards.map(describeCard)).toEqual(['38']);
    expect(buildStandings(await statRounds(), 'AVERAGE').rows[0]).toMatchObject({
      position: null,
      value: '–',
    });
    expect(await courses.list()).toEqual([]); // it has no name, so it is not offered again
    const again = setupFromRound((await loadRoundContext(db, roundId))!, instances, me, registry);
    expect(again.course).toBeNull();

    // Par 35 for nine: 4 4 3 5 4 4 4 3 4.
    const pars = [4, 4, 3, 5, 4, 4, 4, 3, 4];
    await courses.change(quick.course.id, { pars, name: 'Lincoln Park', changedBy: USER });
    const after = await results();
    expect(after).toMatchObject({ courseName: 'Lincoln Park', parsMissing: false });
    expect(after.players.map((p) => p.score)).toEqual(['38 (+3)', '40 (+5)']);
    const set = buildPersonStats(await statRounds(), USER)!;
    expect(set.lengths[0]).toMatchObject({ averageGross: 38, averageToPar: 3 });
    expect(set.byPar.map((p) => [p.par, p.holes])).toEqual([
      [3, 2],
      [4, 6],
      [5, 1],
    ]);

    const [kept] = await courses.list();
    expect(kept).toMatchObject({ course: { name: 'Lincoln Park' }, parsLocked: true });
    const locked = [3, ...pars.slice(1)];
    await expect(
      courses.change(quick.course.id, { pars: locked, changedBy: USER }),
    ).rejects.toThrow('finished round');
    await expect(courses.setPar(kept!.holes[0]!.id, 3)).rejects.toThrow('finished round');
    expect((await courses.list())[0]!.holes.map(parOf)).toEqual(pars);
  });

  it('mixes rounds with and without pars without inventing a score to par', async () => {
    const holes = (par: number | null, strokes: number) => [{ par, strokes, count: 9 }];
    const card = (id: string, tally: ReturnType<typeof holes>) => ({
      id: asId<'RoundId'>(id),
      factionId: null,
      courseName: id,
      courseHoles: 9,
      playedAt: NOW,
      players: [
        {
          roundPlayerId: `${id}-p`,
          personId: 'jp',
          name: 'JP',
          teamId: null,
          withdrawn: false,
          holes: tally,
          putts: [],
        },
      ],
      results: [],
    });
    const stats = buildPersonStats(
      [card('quick', holes(null, 4)), card('known', holes(4, 5))],
      'jp',
    )!;
    expect(stats.lengths[0]).toMatchObject({
      rounds: 2,
      averageGross: 40.5,
      averageToPar: 9,
      toParRounds: 1,
    });
  });

  it('starts all of a round or none of it', async () => {
    const saved = await newCourse();
    const round = build(toggleGame({ ...setupWith(3), course: saved }, game('stroke-play')));
    const before = await count('local_mutations');
    await db.exec('ALTER TABLE game_instances RENAME TO broken');
    await expect(rounds.startRound(round)).rejects.toThrow();
    for (const table of ['rounds', 'round_players', 'guest_profiles'])
      expect(await count(table)).toBe(0);
    expect(await count('local_mutations')).toBe(before);
  });

  it('refuses a round that breaks the rules', async () => {
    const nobody = build(togglePlayer(setupWith(0), me));
    await expect(rounds.startRound(nobody)).rejects.toThrow('Select at least one player.');
    expect(await count('rounds')).toBe(0);
  });

  it('offers the last round again, with the same guests instead of copies', async () => {
    const saved = await newCourse();
    const picked = chooseOption(
      toggleGame(
        { ...setupWith(2), course: { course: saved.course, holes: saved.holes } },
        game('modified-stableford'),
      ),
      'modified-stableford',
      'traditional',
    );
    const first = build(picked);
    await rounds.startRound(first);
    const again = setupFromRound(
      (await loadRoundContext(db, first.context.round.id))!,
      await loadGameInstances(db, first.context.round.id),
      me,
      registry,
    );
    expect(again).toEqual(picked);

    const second = await rounds.startRound(build(again, '2026-10-17T17:00:00.000Z'));
    expect(await count('guest_profiles')).toBe(2);
    expect((await rounds.listGuests(USER)).map((g) => g.displayName)).toEqual(['Leah', 'Paul']);
    const open = await rounds.listInProgress(USER);
    expect(open.map((r) => r.id)).toEqual([second, first.context.round.id]);
    expect(open[0]).toMatchObject({
      courseName: 'Surrey Hills',
      playerNames: ['JP', 'Paul', 'Leah'],
    });
    expect(await rounds.listInProgress(asId<'UserId'>('someone-else'))).toEqual([]);
    await db.exec(`UPDATE rounds SET status = 'COMPLETE'`);
    expect(await rounds.listInProgress(USER)).toEqual([]);
  });
});
