import { validateNewCourse, type CourseDetails } from '@/domains/courses/setup';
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
  });
});

describe('round setup', () => {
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
    const setup = toggleGame({ ...setupWith(4), course: saved }, game('best-ball'));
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
      toggleGame({ ...setupWith(2), course: saved }, game('modified-stableford')),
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
