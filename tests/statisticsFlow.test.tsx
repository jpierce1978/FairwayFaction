import { fireEvent, renderRouter, waitFor } from 'expo-router/testing-library';
import { View } from 'react-native';
import TabsLayout from '@/app/(tabs)/_layout';
import GroupsRoute from '@/app/(tabs)/groups';
import MeRoute from '@/app/(tabs)/me';
import ResultsRoute from '@/app/round-results/[roundId]';
import GolferRoute from '@/app/statistics/[personId]';
import StatisticsRoute from '@/app/statistics/index';
import StandingsRoute from '@/app/statistics/standings';
import { createDevelopmentRegistry } from '@/games';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { StatisticsRepository } from '@/infrastructure/database/sqlite/repositories/statisticsRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { DEVICE, USER, migratedDb, sequentialIds } from './helpers/fixtures';
import { playRound, type PastRound } from './helpers/history';
import { PARS, parsPlus } from './helpers/scoring';

let mockServices: { rounds: RoundRepository; statistics: StatisticsRepository };
const mockAuth = { session: { user: { id: USER } }, profile: { displayName: 'JP' } };
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));

const Stub = () => <View />;
const routes = {
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': Stub,
  '(tabs)/play': Stub,
  '(tabs)/groups': GroupsRoute,
  '(tabs)/me': MeRoute,
  'round-results/[roundId]': ResultsRoute,
  'statistics/index': StatisticsRoute,
  'statistics/standings': StandingsRoute,
  'statistics/[personId]': GolferRoute,
};

async function open(initialUrl: string) {
  const view = await renderRouter(routes, { initialUrl });
  return { nav: view, view };
}
type View_ = Awaited<ReturnType<typeof open>>['view'];
const press = async (view: View_, name: string | RegExp, role = 'button') =>
  fireEvent.press(await view.findByRole(role as 'button', { name }));

describe('statistics screens', () => {
  let db: SqlDatabase;
  const registry = createDevelopmentRegistry();
  beforeEach(async () => {
    db = await migratedDb();
    const mutationQueue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    const services = {
      db,
      deviceId: DEVICE,
      mutationQueue,
      registry,
      factions: { list: async () => [] },
      rounds: new RoundRepository(db, mutationQueue, registry, sequentialIds('r')),
      statistics: new StatisticsRepository(db),
    };
    mockServices = services;
  });
  const play = (past: PastRound) => playRound(db, mockServices.rounds, registry, past);

  it('goes from Me to my statistics, and on to a round', async () => {
    await play({ id: 'a', day: 1, cards: { JP: parsPlus({ 1: 4 }), Paul: PARS } });
    await play({ id: 'b', day: 8, cards: { JP: parsPlus({ 1: 1, 4: -2 }), Paul: PARS } });
    const { view, nav } = await open('/me');
    await press(view, 'Statistics');
    expect(await view.findByText('2 finished rounds • 36 holes')).toBeTruthy();
    expect(nav).toHavePathname('/statistics');
    expect(view.getByText('73.5')).toBeTruthy();
    expect(view.getByText('average, +1.5 to par')).toBeTruthy();
    expect(view.getByLabelText('Best, 71 (-1)')).toBeTruthy();
    expect(view.getByLabelText('Par, 33, 92 percent')).toBeTruthy();
    expect(view.getByText('Won 1 of 2')).toBeTruthy();
    expect(view.getByLabelText('Stroke Play, 1 of 2')).toBeTruthy();
    await press(view, /^Results, Course 18, Oct 8, 2026, 71/);
    expect(await view.findByText('ROUND COMPLETE')).toBeTruthy();
  });

  it('goes from Groups to standings, re-ranks, and opens a golfer', async () => {
    await play({ id: 'a', day: 1, cards: { JP: parsPlus({ 1: 1 }), Paul: PARS } });
    await play({ id: 'b', day: 2, holes: 9, cards: { JP: PARS.slice(0, 9) } });
    const { view, nav } = await open('/groups');
    await press(view, 'View Standings');
    expect(await view.findByLabelText(/^1, Paul, E, Average 72\.0 over 1 round$/)).toBeTruthy();
    await press(view, '9 holes', 'radio');
    expect(view.getByLabelText(/^1, JP \(you\), E/)).toBeTruthy();
    expect(view.getByLabelText(/^Not ranked, Paul/)).toBeTruthy();
    await press(view, 'Rounds', 'radio');
    expect(view.queryByRole('radio', { name: '9 holes' })).toBeNull();
    expect(view.getByLabelText('1, JP (you), 2, Played 2 of 2')).toBeTruthy();

    await press(view, /^2, Paul/);
    expect(await view.findByText('0 won • 1 lost • 0 tied')).toBeTruthy();
    expect(nav).toHavePathname('/statistics/guest-paul');
  });

  it('explains what is missing instead of showing zeros', async () => {
    const empty = await open('/statistics');
    expect(await empty.view.findByText('No finished rounds yet.')).toBeTruthy();
    await empty.view.unmount();

    await play({ id: 'a', day: 1, cards: { Paul: PARS.map((p, i) => (i < 3 ? p : null)) } });
    const mine = await open('/statistics');
    expect(await mine.view.findByText('None of your scores yet.')).toBeTruthy();
    await mine.view.unmount();
    const { view } = await open('/statistics/guest-paul');
    expect(await view.findByText(/^Averages appear after the first round/)).toBeTruthy();
    expect(view.getByText('No games decided yet.')).toBeTruthy();
    expect(view.getByText('No round yet where you both have every score.')).toBeTruthy();
  });

  it('says scores are safe when reading fails, and recovers', async () => {
    await play({ id: 'a', day: 1, cards: { JP: PARS } });
    jest.spyOn(mockServices.statistics, 'loadRounds').mockRejectedValueOnce(new Error('disk'));
    const { view } = await open('/statistics/standings');
    expect(await view.findByText("Couldn't load statistics")).toBeTruthy();
    await press(view, 'Try Again');
    await waitFor(() => expect(view.getByLabelText(/^1, JP \(you\)/)).toBeTruthy());
  });
});
