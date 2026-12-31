import { fireEvent, renderRouter, waitFor } from 'expo-router/testing-library';
import { View } from 'react-native';
import TabsLayout from '@/app/(tabs)/_layout';
import HomeRoute from '@/app/(tabs)/index';
import PlayRoute from '@/app/(tabs)/play';
import RoundLayout from '@/app/round/[roundId]/_layout';
import ScoreRoute from '@/app/round/[roundId]/score';
import StartRoundLayout from '@/app/start-round/_layout';
import BogeyRoute from '@/app/start-round/bogey';
import CourseRoute from '@/app/start-round/course';
import GamesRoute from '@/app/start-round/games';
import GroupsRoute from '@/app/start-round/groups';
import StartRoundRoute from '@/app/start-round/index';
import NewCourseRoute from '@/app/start-round/new-course';
import ParsRoute from '@/app/start-round/pars';
import PlayersRoute from '@/app/start-round/players';
import TeamsRoute from '@/app/start-round/teams';
import { seedOldPracticeRound } from './helpers/practiceRound';
import { createTestRegistry } from './helpers/lowTotal';
import { CourseRepository } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { DEVICE, USER, migratedDb, sequentialIds } from './helpers/fixtures';

let mockServices: { rounds: RoundRepository };
const mockAuth = {
  session: { user: { id: '00000000-0000-4000-8000-000000000001' } },
  profile: { displayName: 'JP', handicapIndex: 8.4 },
};
let mockNextId = 0;
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('@/utils/ids', () => ({ generateId: () => `new-${++mockNextId}` }));
jest.mock('expo-network', () => ({
  useNetworkState: () => ({ isConnected: false, isInternetReachable: false }),
}));
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => undefined) }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));

const Stub = () => <View />;
const routes = {
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': HomeRoute,
  '(tabs)/play': PlayRoute,
  '(tabs)/groups': Stub,
  '(tabs)/me': Stub,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': ScoreRoute,
  'round/[roundId]/games': Stub,
  'round/[roundId]/gps': Stub,
  'round/[roundId]/round': Stub,
  'start-round/_layout': StartRoundLayout,
  'start-round/index': StartRoundRoute,
  'start-round/bogey': BogeyRoute,
  'start-round/course': CourseRoute,
  'start-round/new-course': NewCourseRoute,
  'start-round/faction': Stub,
  'start-round/pars': ParsRoute,
  'start-round/players': PlayersRoute,
  'start-round/groups': GroupsRoute,
  'start-round/games': GamesRoute,
  'start-round/teams': TeamsRoute,
};

async function open(initialUrl: string) {
  const view = await renderRouter(routes, { initialUrl });
  return { nav: view, view };
}
type View_ = Awaited<ReturnType<typeof open>>['view'];
const press = async (view: View_, role: 'button' | 'checkbox' | 'radio', name: string | RegExp) =>
  fireEvent.press(await view.findByRole(role, { name }));

describe('Start Round', () => {
  let db: SqlDatabase;
  let courses: CourseRepository;
  beforeEach(async () => {
    db = await migratedDb();
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    const registry = createTestRegistry();
    courses = new CourseRepository(db, queue, sequentialIds('c'));
    const services = {
      db,
      registry,
      courses,
      factions: { list: async () => [] },
      rounds: new RoundRepository(db, queue, registry, sequentialIds('r')),
      scores: new ScoreRepository(db, queue, DEVICE, sequentialIds('s')),
    };
    mockServices = services;
  });
  const addCourse = () =>
    courses.create({
      name: 'Surrey Hills',
      numberOfHoles: 9,
      pars: Array<number>(9).fill(4),
      timezone: 'UTC',
      createdBy: USER,
    });
  const roundCount = async () => (await db.all('SELECT id FROM rounds')).length;

  it('takes a first-time golfer, offline, from Play to scoring a real round', async () => {
    const { view, nav } = await open('/play');
    await press(view, 'button', 'Start Round');
    expect(await view.findByText('• Choose a course.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Start Round' })).toBeDisabled();

    await press(view, 'button', /^Course: Choose a course/);
    await press(view, 'button', 'Add a Course');
    await press(view, 'button', 'Save Course');
    expect(view.getAllByText('Enter the course name.')).not.toHaveLength(0);
    await fireEvent.changeText(view.getByLabelText('Course name'), 'Surrey Hills');
    await press(view, 'button', '9 holes');
    await press(view, 'button', 'Hole 1, par 5');
    expect(view.getByText('8 holes have no par')).toBeTruthy();
    await press(view, 'button', 'Set the Rest to Par 4');
    expect(view.getByText('Total par 37')).toBeTruthy();
    await press(view, 'button', 'Save Course');
    await waitFor(() => expect(nav).toHavePathname('/start-round'));
    expect(view.getByText('9 holes • Par 37')).toBeTruthy();

    await press(view, 'button', /^Players: 1 player/);
    for (const name of ['Paul', 'Leah', 'Enrique']) {
      await fireEvent.changeText(view.getByLabelText('Add guests'), name);
      await press(view, 'button', 'Add Guests');
    }
    expect(view.getByText('4 players selected')).toBeTruthy();
    await press(view, 'button', 'Done');

    await press(view, 'button', /^Games: No game/);
    await press(view, 'checkbox', /^Stroke Play/);
    await press(view, 'checkbox', /^Team Best Ball/);
    await press(view, 'button', 'Done');

    await press(view, 'button', /^Teams: 2 teams/);
    await press(view, 'button', 'Paul, Team 1. Move');
    await press(view, 'button', 'Move Paul to Team 2');
    await press(view, 'button', 'Leah, Team 2. Move');
    await press(view, 'button', 'Move Leah to Team 1');
    await press(view, 'button', 'Done');
    expect(await view.findByText('Team 1: JP, Leah\nTeam 2: Enrique, Paul')).toBeTruthy();

    await press(view, 'button', 'Start Round');
    expect(await view.findByText('Hole 1')).toBeTruthy();
    expect(view.getByText('Par 5')).toBeTruthy();
    await press(view, 'button', 'JP, 4, Birdie');
    expect(await view.findByText('JP: 4 on hole 1')).toBeTruthy();
    for (const name of ['Paul', 'Leah', 'Enrique']) await press(view, 'button', `${name}, 5, Par`);
    await view.findByText('Hole complete');
    expect(view.getByText('Team Best Ball')).toBeTruthy();
    expect(view.getByText(/Team 1/)).toBeTruthy();
    expect(await db.all('SELECT status FROM rounds')).toEqual([{ status: 'ACTIVE' }]);
    expect(await db.all('SELECT id FROM score_events')).toHaveLength(4);
  });

  it('picks players and teams from one spoken command, and still allows changes by hand', async () => {
    await addCourse();
    for (const [i, name] of ['Paul', 'Leah', 'Sam'].entries())
      await db.run('INSERT INTO guest_profiles (id, display_name, created_by) VALUES (?, ?, ?)', [
        `g${i}`,
        name,
        USER,
      ]);
    const { view } = await open('/start-round');
    await press(view, 'button', /^Games/);
    await press(view, 'checkbox', /Best Ball/);
    await press(view, 'button', 'Done');
    await press(view, 'button', 'Tell Bogey');
    await fireEvent.changeText(
      await view.findByLabelText('What happened'),
      'team 1 is me and Leah, team 2 is Paul and Sam',
    );
    expect(view.getByText('JP, Leah, Paul, Sam')).toBeTruthy();
    await press(view, 'button', 'Save');
    await press(view, 'button', /^Teams: 2 teams. Team 1: JP, Leah\s+Team 2: Paul, Sam/);
    expect(await view.findByRole('button', { name: 'Leah, Team 1. Move' })).toBeTruthy();
    expect(await roundCount()).toBe(0);
  });

  it('repeats the last round in one tap, and returns to the newest one from Home', async () => {
    await addCourse();
    const first = await open('/start-round');
    await press(first.view, 'button', /^Course/);
    await press(first.view, 'radio', /^Surrey Hills, 9 holes/);
    await press(first.view, 'button', 'Start Round');
    await first.view.findByText('Hole 1');
    await first.view.unmount();

    const again = await open('/start-round');
    expect(await again.view.findByText(/Anything different today/)).toBeTruthy();
    await press(again.view, 'button', 'Start Round');
    await press(again.view, 'button', 'JP, 4, Par');
    await again.view.findByText('JP: 4 on hole 1');
    await again.view.unmount();
    expect(await roundCount()).toBe(2);

    const home = await open('/');
    expect(await home.view.findByText('ROUND IN PROGRESS')).toBeTruthy();
    expect(home.view.getAllByText('Surrey Hills')).not.toHaveLength(0);
    expect(home.view.getByText('Hole 2')).toBeTruthy();
    await press(home.view, 'button', 'Return to Round');
    expect(await home.view.findByText('E thru 1')).toBeTruthy();
    await home.view.unmount();

    const play = await open('/play');
    await waitFor(() => expect(play.view.getAllByText('ROUND IN PROGRESS')).toHaveLength(2));
  });

  it('starts one round however many times Start is tapped, and keeps the setup if saving fails', async () => {
    await addCourse();
    const { view } = await open('/start-round');
    await press(view, 'button', /^Course/);
    await press(view, 'radio', /^Surrey Hills, 9 holes/);
    await db.exec('ALTER TABLE round_players RENAME TO broken');
    await press(view, 'button', 'Start Round');
    expect(await view.findByText(/The round didn't start, and nothing was saved/)).toBeTruthy();
    expect(await roundCount()).toBe(0);
    await db.exec('ALTER TABLE broken RENAME TO round_players');

    const save = mockServices.rounds.startRound.bind(mockServices.rounds);
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    const startRound = jest
      .spyOn(mockServices.rounds, 'startRound')
      .mockImplementation(async (round) => {
        await slow;
        return save(round);
      });
    await press(view, 'button', 'Start Round');
    await press(view, 'button', 'Start Round');
    release();
    await view.findByText('Hole 1');
    expect(startRound).toHaveBeenCalledTimes(1);
    expect(await roundCount()).toBe(1);
  });

  it('shows playing groups for more than four, and scores by group', async () => {
    await addCourse();
    const { view } = await open('/start-round');
    await press(view, 'button', /^Course/);
    await press(view, 'radio', /^Surrey Hills, 9 holes/);
    await press(view, 'button', /^Players/);
    for (const name of ['Paul', 'Leah', 'Enrique', 'Bob']) {
      await fireEvent.changeText(view.getByLabelText('Add guests'), name);
      await press(view, 'button', 'Add Guests');
    }
    await fireEvent.changeText(view.getByLabelText('Add guests'), 'bob');
    await press(view, 'button', 'Add Guests');
    expect(view.getByText(/bob is already playing/)).toBeTruthy();
    await press(view, 'button', 'Done');
    expect(await view.findByText('Group 1: JP, Paul, Leah\nGroup 2: Enrique, Bob')).toBeTruthy();
    await press(view, 'button', 'Start Round');
    await view.findByText('Leah');
    expect(view.queryByText('Bob')).toBeNull();
    await press(view, 'button', 'Group 2');
    expect(view.getByText('Bob')).toBeTruthy();
  });

  it('starts eight golfers on teams in a Quick Round, then corrects a par and keeps it', async () => {
    const { view, nav } = await open('/start-round');
    await press(view, 'button', /^Course/);
    await press(view, 'button', 'Quick Round, 18 holes');
    await waitFor(() => expect(nav).toHavePathname('/start-round'));
    expect(view.getByText('18 holes • Pars not set')).toBeTruthy();
    expect(await db.all('SELECT id FROM courses')).toHaveLength(0); // nothing is saved yet
    await press(view, 'button', /^Players/);
    await fireEvent.changeText(
      view.getByLabelText('Add guests'),
      'Paul, Leah, Sam, Ann, Bob, Mike and Enrique',
    );
    await press(view, 'button', 'Add Guests');
    expect(view.getByText('8 players selected')).toBeTruthy();
    await press(view, 'button', 'Done');
    await press(view, 'button', /^Games/);
    await press(view, 'checkbox', /^Stroke Play/);
    await press(view, 'checkbox', /^Team Best Ball/);
    await press(view, 'button', 'Done');
    expect(
      await view.findByText('Team 1: JP, Paul, Leah, Sam\nTeam 2: Ann, Bob, Mike, Enrique'),
    ).toBeTruthy();
    await press(view, 'button', 'Start Round');

    await press(view, 'button', 'JP, 4');
    await view.findByText('JP: 4 on hole 1');
    expect(view.getByText('4 strokes thru 1')).toBeTruthy();
    await press(view, 'button', 'Hole 1 is a par 5');
    expect(await view.findByText('Par 5')).toBeTruthy();
    expect(view.getByText('-1 thru 1')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Hole 1 is a par 5' })).toBeNull();
    await view.unmount();

    const [round] = await db.all<{ id: string }>('SELECT id FROM rounds');
    const again = await open(`/round/${round!.id}/score`);
    expect(await again.view.findByText('-1 thru 1')).toBeTruthy();
    expect(await db.all('SELECT hole_number AS n, par FROM holes WHERE par_is_guess = 0')).toEqual([
      { n: 1, par: 5 },
    ]);
  });

  it('asks for pars before a game that needs them, and saves them with the round', async () => {
    const { view, nav } = await open('/start-round');
    await press(view, 'button', /^Course/);
    await press(view, 'button', 'Quick Round, 9 holes');
    await press(view, 'button', /^Games/);
    await press(view, 'checkbox', /^Modified Stableford/);
    await press(view, 'button', 'Done');
    expect(
      await view.findByText('• Modified Stableford needs the par of every hole.'),
    ).toBeTruthy();
    expect(view.getByRole('button', { name: 'Start Round' })).toBeDisabled();
    await press(view, 'button', /^Pars: Needed for this game/);
    await press(view, 'button', 'Hole 2, par 3');
    await press(view, 'button', 'Set the Rest to Par 4');
    await press(view, 'button', 'Save Pars');
    await waitFor(() => expect(nav).toHavePathname('/start-round'));
    expect(view.getByText('9 holes • Par 35')).toBeTruthy();
    await press(view, 'button', 'Start Round');
    expect(await view.findByText('Par 4')).toBeTruthy();
  });

  it('fills in a ready-made course, and offers it as a favorite next time', async () => {
    const first = await open('/start-round/course');
    await fireEvent.changeText(await first.view.findByLabelText('Course name'), 'moore');
    expect(first.view.queryByRole('radio', { name: /Surrey/ })).toBeNull();
    await press(
      first.view,
      'radio',
      /^Moore Golf & Athletic Club, 18 holes • Par 72. Pars from the club/,
    );
    await first.view.unmount();

    const { view } = await open('/start-round');
    await press(view, 'button', /^Course/);
    await press(view, 'radio', /^Moore/);
    expect(await view.findByText('18 holes • Par 72')).toBeTruthy();
    expect(await db.all('SELECT id FROM courses')).toHaveLength(0);
    await press(view, 'button', 'Start Round');
    await view.findByText('Par 5');
    await view.unmount();

    const next = await open('/start-round/course');
    await press(next.view, 'button', 'Favorite Moore Golf & Athletic Club');
    await waitFor(async () => expect((await courses.list())[0]!.isFavorite).toBe(true));
    expect(next.view.getAllByRole('radio', { name: /^Moore/ })).toHaveLength(1);
    expect(await db.all('SELECT catalog_key AS k FROM courses')).toEqual([{ k: 'moore' }]);
  });

  it('adds none of the names when one of them is already playing', async () => {
    const { view } = await open('/start-round/players');
    await fireEvent.changeText(await view.findByLabelText('Add guests'), 'Paul, jp');
    await press(view, 'button', 'Add Guests');
    expect(view.getByText(/jp is already playing/)).toBeTruthy();
    expect(view.getByText('1 player selected')).toBeTruthy();
  });

  it('keeps the development practice round out of real setup', async () => {
    await seedOldPracticeRound(db, USER);
    const { view } = await open('/start-round');
    await press(view, 'button', /^Course: Choose a course/);
    expect(await view.findByText('Quick Round')).toBeTruthy();
    expect(view.queryByRole('radio', { name: /practice|willow/i })).toBeNull();
    expect(view.getAllByRole('radio')).toHaveLength(2); // only the ready-made ones
    await view.unmount();
    const play = await open('/play');
    expect(await play.view.findByText('Practice Round')).toBeTruthy(); // kept, but set apart
    expect(play.view.queryByText('ROUND IN PROGRESS')).toBeNull();
    await play.view.unmount();
    const home = await open('/');
    await home.view.findByText('No rounds yet.');
    expect(home.view.queryByText('ROUND IN PROGRESS')).toBeNull();
  });

  it('explains when setup cannot be read, and recovers', async () => {
    await db.exec('ALTER TABLE courses RENAME TO courses_x');
    const { view } = await open('/start-round');
    expect(await view.findByText("Couldn't set up a round")).toBeTruthy();
    await db.exec('ALTER TABLE courses_x RENAME TO courses');
    await press(view, 'button', 'Try Again');
    expect(await view.findByText('Choose a course')).toBeTruthy();
  });
});
