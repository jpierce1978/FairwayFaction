import { configure, fireEvent, renderRouter, waitFor } from 'expo-router/testing-library';
import { View } from 'react-native';
import TabsLayout from '@/app/(tabs)/_layout';
import GroupsRoute from '@/app/(tabs)/groups';
import HomeRoute from '@/app/(tabs)/index';
import PlayRoute from '@/app/(tabs)/play';
import FactionRoute from '@/app/faction/[factionId]';
import EditFactionRoute from '@/app/faction/edit/[factionId]';
import NewFactionRoute from '@/app/faction/new';
import RoundGroupRoute from '@/app/round-group/[roundId]';
import ResultsRoute from '@/app/round-results/[roundId]';
import StartRoundLayout from '@/app/start-round/_layout';
import CountsForRoute from '@/app/start-round/faction';
import StartRoundRoute from '@/app/start-round/index';
import PlayersRoute from '@/app/start-round/players';
import GolferRoute from '@/app/statistics/[personId]';
import StandingsRoute from '@/app/statistics/standings';
import { ensurePracticeRound } from '@/dev/practiceRound';
import { createDevelopmentRegistry } from '@/games';
import { CourseRepository } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { FactionRepository } from '@/infrastructure/database/sqlite/repositories/factionRepository';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { StatisticsRepository } from '@/infrastructure/database/sqlite/repositories/statisticsRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { asId } from '@/types/ids';
import { DEVICE, USER, migratedDb, sequentialIds } from './helpers/fixtures';
import { PEOPLE, playRound } from './helpers/history';
import { PARS, parsPlus } from './helpers/scoring';

let mockServices: { factions: FactionRepository; rounds: RoundRepository };
const mockAuth = {
  session: { user: { id: '00000000-0000-4000-8000-000000000001' } },
  profile: { displayName: 'JP', handicapIndex: 8.4 },
};
let mockNextId = 0;
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('@/utils/ids', () => ({ generateId: () => `new-${++mockNextId}` }));

// The router's fake timers count polls, not time, and a save here takes more of them than usual.
configure({ asyncUtilTimeout: 10_000 });

const Stub = () => <View />;
const routes = {
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': HomeRoute,
  '(tabs)/play': PlayRoute,
  '(tabs)/groups': GroupsRoute,
  '(tabs)/me': Stub,
  'faction/[factionId]': FactionRoute,
  'faction/new': NewFactionRoute,
  'faction/edit/[factionId]': EditFactionRoute,
  'round/[roundId]/score': Stub,
  'round-group/[roundId]': RoundGroupRoute,
  'round-results/[roundId]': ResultsRoute,
  'start-round/_layout': StartRoundLayout,
  'start-round/index': StartRoundRoute,
  'start-round/faction': CountsForRoute,
  'start-round/players': PlayersRoute,
  'statistics/standings': StandingsRoute,
  'statistics/[personId]': GolferRoute,
};

const open = (initialUrl: string) => renderRouter(routes, { initialUrl });
type View_ = Awaited<ReturnType<typeof open>>;
const press = async (
  view: View_,
  name: string | RegExp,
  role: 'button' | 'checkbox' | 'radio' = 'button',
) => fireEvent.press(await view.findByRole(role, { name }));

describe('saved groups', () => {
  let db: SqlDatabase;
  const registry = createDevelopmentRegistry();
  beforeEach(async () => {
    db = await migratedDb();
    await db.run(`INSERT INTO profiles (user_id, display_name, updated_at) VALUES (?, 'JP', '')`, [
      USER,
    ]);
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    const services = {
      db,
      registry,
      courses: new CourseRepository(db, queue, sequentialIds('c')),
      factions: new FactionRepository(db, queue, sequentialIds('f')),
      rounds: new RoundRepository(db, queue, registry, sequentialIds('r')),
      statistics: new StatisticsRepository(db),
    };
    mockServices = services;
    await services.courses.create({
      name: 'Surrey Hills',
      numberOfHoles: 9,
      pars: Array<number>(9).fill(4),
      timezone: 'UTC',
      createdBy: USER,
    });
  });
  const saveGroup = (name = 'Saturday Golf', roundId?: string) =>
    mockServices.factions.create(USER, {
      name,
      homeCourseId: null,
      timezone: 'UTC',
      guests: [{ id: asId<'GuestProfileId'>(PEOPLE.Paul), displayName: 'Paul' }],
      ...(roundId ? { roundId: asId<'RoundId'>(roundId) } : {}),
    });

  it('goes from no groups to a started round for a new one', async () => {
    await ensurePracticeRound(db, USER);
    const view = await open('/groups');
    await press(view, 'New Group');
    await press(view, 'Save Group');
    expect(view.getAllByText('Give your group a name.')).not.toHaveLength(0);
    expect(view.queryByRole('checkbox', { name: 'Enrique' })).toBeNull(); // practice guest
    await fireEvent.changeText(view.getByLabelText('Group name'), 'Saturday Golf');
    for (const name of ['Paul', 'Leah']) {
      await fireEvent.changeText(view.getByLabelText('Add a golfer'), name);
      await press(view, 'Add Golfer');
    }
    await fireEvent.changeText(view.getByLabelText('Add a golfer'), 'paul');
    await press(view, 'Save Group');
    expect(view.getByText(/Tap Add Golfer to add this name/)).toBeTruthy();
    await press(view, 'Add Golfer');
    expect(view.getByText(/paul is already in the group/)).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText('Add a golfer'), '');
    await press(view, /^Surrey Hills/, 'radio');
    await press(view, 'Save Group');

    expect(await view.findByText('JP, Paul, Leah')).toBeTruthy();
    await press(view, 'Start Round');
    expect(await view.findByText('Saturday Golf. Anything different today?')).toBeTruthy();
    expect(view.getByRole('button', { name: /^Counts for: Saturday Golf/ })).toBeTruthy();
    expect(view.getByRole('button', { name: /^Course: Surrey Hills/ })).toBeTruthy();
    await press(view, /^Players: 3 players/);
    expect(await view.findByRole('checkbox', { name: 'Paul, Saturday Golf' })).toBeTruthy();
    await press(view, 'Done');
    await press(view, 'Start Round');
    await waitFor(() => expect(view.getPathname()).toMatch(/^\/round\/.+\/score$/));
    const [group] = await mockServices.factions.list(USER);
    expect(await db.all('SELECT faction_id FROM rounds WHERE faction_id IS NOT NULL')).toEqual([
      { faction_id: group!.faction.id },
    ]);
  });

  it('lists real groups on Home and Play, one tap from its usual round', async () => {
    const home = await open('/');
    expect(home.queryByText('Family Scramble')).toBeNull();
    await home.unmount();
    await saveGroup();
    const again = await open('/');
    expect(await again.findByRole('button', { name: 'Saturday Golf, 2 golfers' })).toBeTruthy();
    await again.unmount();
    const view = await open('/play');
    await press(view, 'Start a round with Saturday Golf');
    expect(await view.findByRole('button', { name: /^Players: 2 players/ })).toBeTruthy();
    await press(view, /^Counts for: Saturday Golf/);
    await press(view, /^No group/, 'radio');
    // Only what it counts for changes.
    expect(await view.findByRole('button', { name: /^Counts for: No group/ })).toBeTruthy();
    expect(view.getByRole('button', { name: /^Players: 2 players/ })).toBeTruthy();
  });

  it('counts a past round toward a new group, and shows its own standings', async () => {
    await playRound(db, mockServices.rounds, registry, {
      id: 'a',
      day: 1,
      cards: { JP: parsPlus({ 1: 2 }), Paul: PARS },
    });
    await playRound(db, mockServices.rounds, registry, {
      id: 'b',
      day: 2,
      cards: { Paul: parsPlus({ 1: 5 }) },
    });
    const view = await open('/round-results/a');
    await press(view, /^Counts for no group/);
    await press(view, 'New Group from These Golfers');
    expect(await view.findByRole('checkbox', { name: 'Paul', checked: true })).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText('Group name'), 'Sunday Crew');
    await press(view, 'Save Group');
    expect(await view.findByText('LAST ROUND')).toBeTruthy();
    await press(view, 'View Standings');
    expect(await view.findByLabelText(/^1, Paul, E/)).toBeTruthy();
    expect(view.getByLabelText(/^2, JP \(you\), \+2\.0/)).toBeTruthy();
    await press(view, /^1, Paul/);
    expect(await view.findByText('Only rounds that count for Sunday Crew')).toBeTruthy();
    expect(view.getByText(/^1 finished round/)).toBeTruthy();
  });

  it('edits and deletes a group, asking first', async () => {
    const id = await saveGroup();
    const view = await open(`/faction/${id}`);
    await press(view, 'Edit Group');
    await press(view, 'Paul', 'checkbox');
    await press(view, 'Save Group');
    expect(await view.findByText('GOLFERS (1)')).toBeTruthy();
    await press(view, 'Edit Group');
    await press(view, 'Delete Group');
    expect(view.getByText('Delete Saturday Golf?')).toBeTruthy();
    await press(view, 'Keep Group');
    await press(view, 'Delete Group');
    await press(view, 'Delete This Group');
    expect(await view.findByText('No groups yet.')).toBeTruthy();
  });

  it('keeps choices when saving fails, and explains a group that is gone', async () => {
    const view = await open('/faction/new');
    await fireEvent.changeText(await view.findByLabelText('Group name'), 'Saturday Golf');
    jest.spyOn(mockServices.factions, 'create').mockRejectedValueOnce(new Error('disk'));
    await press(view, 'Save Group');
    expect(await view.findByText(/^Nothing was changed/)).toBeTruthy();
    await press(view, 'Save Group');
    expect(await view.findByText('GOLFERS (1)')).toBeTruthy();
    await view.unmount();
    const gone = await open('/faction/gone');
    expect(await gone.findByText("This group isn't on this phone.")).toBeTruthy();
  });
});
