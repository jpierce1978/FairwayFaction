import { buildCourse, noPars } from '@/domains/courses/setup';
import {
  describeFaction,
  rosterGuests,
  startableFactions,
  withRosterGuests,
  type FactionInput,
} from '@/domains/factions/roster';
import { buildRound, guestPlayer, memberPlayer, setupForFaction } from '@/domains/rounds/setup';
import { buildStandings } from '@/domains/statistics/statistics';
import { createProductionRegistry } from '@/games';
import { CourseRepository } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { FactionRepository } from '@/infrastructure/database/sqlite/repositories/factionRepository';
import { ProfileRepository } from '@/infrastructure/database/sqlite/repositories/profileRepository';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { StatisticsRepository } from '@/infrastructure/database/sqlite/repositories/statisticsRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { asId, type CourseId, type FactionId } from '@/types/ids';
import { DEVICE, USER, migratedDb, sequentialIds } from './helpers/fixtures';
import { PEOPLE, playRound, type PastRound } from './helpers/history';
import { PARS, parsPlus } from './helpers/scoring';

const registry = createProductionRegistry();
const me = memberPlayer(USER, 'JP', 8.4);
const OTHER = asId<'UserId'>('user-other');
const guest = (id: string, displayName: string) => ({
  id: asId<'GuestProfileId'>(id),
  displayName,
});
const PAUL = guest(PEOPLE.Paul, 'Paul');
const ANN = guest(PEOPLE.Ann, 'Ann');

let db: SqlDatabase;
let queue: MutationQueue;
let factions: FactionRepository;
let rounds: RoundRepository;
let courses: CourseRepository;
let now: string;

beforeEach(async () => {
  now = '2026-10-01T00:00:00.000Z';
  db = await migratedDb();
  queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
  factions = new FactionRepository(db, queue, sequentialIds('f'), () => now);
  rounds = new RoundRepository(db, queue, registry, sequentialIds('r'));
  courses = new CourseRepository(db, queue, sequentialIds('c'));
  await new ProfileRepository(db, queue).saveBasicProfile({
    userId: USER,
    fullName: 'JP',
    displayName: 'JP',
    handicapIndex: 8.4,
  });
});

const input = (over: Partial<FactionInput> = {}): FactionInput => ({
  name: 'Saturday Golf',
  homeCourseId: null,
  guests: [PAUL, ANN],
  ...over,
});
const create = (over: Partial<FactionInput> = {}) =>
  factions.create(USER, { ...input(over), timezone: 'UTC' });
const only = async () => (await factions.list(USER))[0]!;
const names = async () => (await only()).roster.map((g) => g.name);
const queued = async () =>
  (await queue.list(db)).map((m) => `${m.operation} ${m.entityType} ${m.entityId}`);
const play = (past: PastRound) => playRound(db, rounds, registry, past);
const newCourse = (name: string) =>
  courses.create({
    name,
    numberOfHoles: 9,
    pars: PARS.slice(0, 9),
    timezone: 'UTC',
    createdBy: USER,
  });

/** The setup Start Round opens with for the only group, the way the app loads it. */
async function usual() {
  const details = await only();
  const lastId = await rounds.latestInFaction(details.faction.id);
  const last = lastId && {
    context: (await loadRoundContext(db, lastId))!,
    instances: await loadGameInstances(db, lastId),
  };
  return setupForFaction(details, last, await courses.list(), me, registry);
}

describe('saved groups', () => {
  it('keeps the group, its admin and its guests, queued parents first', async () => {
    const id = await create({ name: '  Saturday Golf ' });
    const details = await only();
    expect(details.faction).toMatchObject({ id, name: 'Saturday Golf', visibility: 'PRIVATE' });
    expect(details.role).toBe('ADMIN');
    expect(details.roster).toMatchObject([
      { key: USER, name: 'JP', handicapIndex: 8.4 },
      { key: PAUL.id, name: 'Paul' },
      { key: ANN.id, name: 'Ann' },
    ]);
    expect(describeFaction(details)).toBe('3 golfers');
    expect((await queued()).slice(1)).toEqual([
      `UPSERT guest_profile ${PAUL.id}`,
      `UPSERT guest_profile ${ANN.id}`,
      `UPSERT faction ${id}`,
      `UPSERT faction_member ${id}:${USER}`,
    ]);
    expect(await factions.list(OTHER)).toEqual([]);
  });

  it('refuses bad names and look-alike golfers, saving nothing', async () => {
    await create();
    const before = await queued();
    for (const [over, message] of [
      [{ name: ' ' }, /Give your group a name/],
      [{ name: 'x'.repeat(61) }, /60 characters/],
      [{ name: 'saturday GOLF ' }, /already have a group/],
      [{ name: 'B', guests: [PAUL, guest('p2', 'paul')] }, /paul is in the group twice/],
      [{ name: 'B', guests: [guest('j', 'jp')] }, /jp is in the group twice/],
    ] as const)
      await expect(create(over as Partial<FactionInput>)).rejects.toThrow(message);
    expect(await queued()).toEqual(before);
    expect(await factions.list(USER)).toHaveLength(1);
  });

  it('changes the roster without losing other settings or when people joined', async () => {
    const id = await create();
    await db.run(`UPDATE factions SET settings = json_set(settings, '$.units', 5)`);
    now = '2026-11-01T00:00:00.000Z';
    await factions.update(USER, id, input({ guests: [guest('g-sam', 'Sam'), ANN] }));
    expect(await names()).toEqual(['JP', 'Sam', 'Ann']);
    const { settings } = (await only()).faction;
    expect(settings.units).toBe(5);
    expect(rosterGuests(settings)).toEqual([
      { id: 'g-sam', addedAt: now },
      { id: ANN.id, addedAt: '2026-10-01T00:00:00.000Z' },
    ]);
    expect(rosterGuests({ guests: ['x', { id: 1 }, null] })).toEqual([]);
    expect(withRosterGuests({}, ['a', 'a'], now)).toEqual({ guests: [{ id: 'a', addedAt: now }] });
  });

  it('is changed, deleted and started only by its admin', async () => {
    const id = await create();
    await db.run(
      `INSERT INTO faction_members VALUES (?, ?, 'MEMBER', 'ACTIVE', '2026-10-02T00:00:00.000Z')`,
      [id, OTHER],
    );
    expect(startableFactions(await factions.list(USER))).toHaveLength(1);
    expect(startableFactions(await factions.list(OTHER))).toEqual([]);
    await expect(factions.update(OTHER, id, input())).rejects.toThrow(/Only a group admin/);
    await expect(factions.delete(OTHER, id)).rejects.toThrow(/Only a group admin/);
    await newCourse('Surrey Hills');
    const setup = { ...(await usual()), course: (await courses.list())[0]! };
    const round = buildRound(setup, {
      registry,
      userId: OTHER,
      generateId: sequentialIds('n'),
      now,
    });
    await expect(rounds.startRound(round)).rejects.toThrow(/Only a group admin/);
    expect(await db.all('SELECT id FROM rounds')).toEqual([]);
  });

  it('deleting it keeps every round, score and guest', async () => {
    const id = await create();
    await play({ id: 'a', day: 5, cards: { JP: PARS, Paul: PARS } });
    await rounds.setFaction(asId<'RoundId'>('a'), USER, id);
    await factions.delete(USER, id);
    expect(await factions.list(USER)).toEqual([]);
    expect(await db.all('SELECT * FROM faction_members')).toEqual([]);
    const [round] = await new StatisticsRepository(db).loadRounds(USER);
    expect(round).toMatchObject({ id: 'a', factionId: null });
    expect(round!.players).toHaveLength(2);
    expect(await rounds.listGuests(USER)).toHaveLength(2);
    expect((await queued()).at(-1)).toBe(`DELETE faction ${id}`);
  });
});

describe("a group's usual round", () => {
  it('starts with everyone at the home course, then remembers who played and what', async () => {
    const home = await newCourse('Surrey Hills');
    await create({ homeCourseId: home.course.id });
    const first = await usual();
    expect(first.players.map((p) => p.name)).toEqual(['JP', 'Paul', 'Ann']);
    expect(first.players[0]).toBe(me);
    expect(first.course?.course.name).toBe('Surrey Hills');

    // Ann is away, a visitor fills in, and they play Stroke Play.
    const visitor = guestPlayer('g-vic', 'Vic');
    const start = buildRound(
      {
        ...first,
        course: home,
        players: [...first.players.slice(0, 2), visitor],
        games: [{ key: 'stroke-play', optionId: 'full' }],
      },
      { registry, userId: USER, generateId: sequentialIds('n'), now: '2026-10-05T17:00:00.000Z' },
    );
    expect(start.context.round.factionId).toBe(first.factionId);
    await rounds.startRound(start);
    const [open] = await rounds.listInProgress(USER);
    expect(open).toMatchObject({ factionId: first.factionId, factionName: 'Saturday Golf' });
    expect((await usual()).players.map((p) => p.name)).toEqual(['JP', 'Paul']);

    // Someone added after that round is expected at the next one.
    now = '2026-10-06T00:00:00.000Z';
    const { faction } = await only();
    const sam = guest('g-sam', 'Sam');
    await factions.update(
      USER,
      faction.id,
      input({ homeCourseId: home.course.id, guests: [PAUL, ANN, sam] }),
    );
    expect((await usual()).players.map((p) => p.name)).toEqual(['JP', 'Paul', 'Sam']);
    // Someone who left is not.
    await factions.update(USER, faction.id, input({ guests: [ANN, sam] }));
    expect((await usual()).players.map((p) => p.name)).toEqual(['JP', 'Sam']);
  });

  it('without a home course, returns to the last course the group played', async () => {
    const id = await create();
    expect((await usual()).course).toBeNull();
    await play({ id: 'a', day: 5, holes: 9, cards: { JP: PARS.slice(0, 9) } });
    await play({ id: 'other', day: 9, cards: { JP: PARS } });
    await rounds.setFaction(asId<'RoundId'>('a'), USER, id);
    expect((await usual()).course?.course.name).toBe('Course 9');
    expect((await usual()).games).toHaveLength(1);
  });
});

it('after an unnamed Quick Round, a group is asked where it plays next', async () => {
  await create();
  const quick = buildCourse(
    { name: '', numberOfHoles: 9, pars: noPars(9) },
    { generateId: sequentialIds('q'), timezone: 'UTC' },
  );
  const round = buildRound(
    { ...(await usual()), course: quick },
    { registry, userId: USER, generateId: sequentialIds('n'), now: '2026-10-05T17:00:00.000Z' },
  );
  await rounds.startRound(round);
  const next = await usual();
  expect(next.course).toBeNull();
  expect(next.players).toHaveLength(3);
});

describe('which group a round counts for', () => {
  const A = asId<'RoundId'>('a');

  it('makes a group from a round already played, all or nothing', async () => {
    await play({ id: 'a', day: 5, cards: { JP: PARS, Paul: PARS } });
    const id = await factions.create(USER, { ...input(), timezone: 'UTC', roundId: A });
    expect(await rounds.latestInFaction(id)).toBe('a');
    await expect(
      factions.create(USER, {
        ...input({ name: 'Other' }),
        timezone: 'UTC',
        roundId: asId<'RoundId'>('gone'),
      }),
    ).rejects.toThrow(/isn't on this phone/);
    expect(await factions.list(USER)).toHaveLength(1);
  });

  it('is changed only by the organizer, to a group they run, and once', async () => {
    const id = await create();
    await play({ id: 'a', day: 5, cards: { JP: PARS } });
    await expect(rounds.setFaction(A, OTHER, id)).rejects.toThrow(/Only the organizer/);
    await expect(rounds.setFaction(A, USER, asId<'FactionId'>('gone'))).rejects.toThrow(
      /Only a group admin/,
    );
    await rounds.setFaction(A, USER, id);
    const after = await queued();
    await rounds.setFaction(A, USER, id);
    expect(await queued()).toEqual(after);
    await rounds.setFaction(A, USER, null);
    expect(await rounds.latestInFaction(id)).toBeNull();
  });

  it("ranks only the group's golfers over only its rounds, visitors still beatable", async () => {
    const id: FactionId = await create({ guests: [PAUL] });
    await play({
      id: 'a',
      day: 5,
      cards: { JP: parsPlus({ 1: 2 }), Paul: parsPlus({ 1: 1 }), Ann: PARS },
    });
    await play({ id: 'b', day: 6, cards: { JP: PARS, Paul: parsPlus({ 1: 9 }) } });
    await rounds.setFaction(A, USER, id);
    const all = await new StatisticsRepository(db).loadRounds(USER);
    const { roster } = await only();
    const among = new Set(roster.map((g) => g.key));
    const mine = all.filter((r) => r.factionId === id);
    const rows = (order: 'AVERAGE' | 'WINS') =>
      buildStandings(mine, order, undefined, among).rows.map((r) => [r.position, r.name, r.value]);
    expect(rows('AVERAGE')).toEqual([
      [1, 'Paul', '+1.0'],
      [2, 'JP', '+2.0'],
    ]);
    expect(rows('WINS')).toEqual([
      [1, 'JP', '0'],
      [1, 'Paul', '0'],
    ]);
  });
});

it('a missing home course is simply left out', async () => {
  await create({ homeCourseId: asId<'CourseId'>('gone') as CourseId });
  expect((await only()).homeCourseName).toBeNull();
  expect((await usual()).course).toBeNull();
});
