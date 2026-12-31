import { renderRouter, fireEvent } from 'expo-router/testing-library';
import TabsLayout from '@/app/(tabs)/_layout';
import RoundLayout from '@/app/round/[roundId]/_layout';
import HomeRoute from '@/app/(tabs)/index';
import PlayRoute from '@/app/(tabs)/play';
import GroupsRoute from '@/app/(tabs)/groups';
import GamesRoute from '@/app/round/[roundId]/games';
import GpsRoute from '@/app/round/[roundId]/gps';
import RoundRoute from '@/app/round/[roundId]/round';
import { View } from 'react-native';

// Screens that need more services than this are plain views here. Score is covered by
// scoreScreen.test.tsx, and starting and returning to real rounds by startRoundFlow.test.tsx.
const mockServices = {
  db: {},
  factions: { list: async () => [] },
  rounds: { listInProgress: async () => [], listFinished: async () => [] },
};
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
const mockAuth = { session: { user: { id: 'u' } }, profile: { displayName: 'Casey' } };
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));

const MeStub = () => <View testID="me-stub" />;
const ScoreStub = () => <View testID="score-stub" />;

const routes = {
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': HomeRoute,
  '(tabs)/play': PlayRoute,
  '(tabs)/groups': GroupsRoute,
  '(tabs)/me': MeStub,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': ScoreStub,
  'round/[roundId]/games': GamesRoute,
  'round/[roundId]/gps': GpsRoute,
  'round/[roundId]/round': RoundRoute,
};

/** The rendered result carries both the queries and the pathname helpers. */
async function open(initialUrl: string) {
  const view = await renderRouter(routes, { initialUrl });
  return { nav: view, view };
}

describe('navigation shell', () => {
  it('main navigation has exactly Home / Play / Groups / Me and lands on Home', async () => {
    const { view, nav } = await open('/');
    expect(nav).toHavePathname('/');
    for (const label of ['Home', 'Play', 'Groups', 'Me'])
      expect(view.getByRole('button', { name: new RegExp(label) })).toBeTruthy();
    for (const label of ['Score', 'Games', 'GPS'])
      expect(view.queryByRole('button', { name: new RegExp(`^${label}`) })).toBeNull();
    expect(view.getByText(/Good (morning|afternoon|evening), Casey/)).toBeTruthy();
  });

  it('switches between primary destinations', async () => {
    const { view, nav } = await open('/');
    await fireEvent.press(view.getByRole('button', { name: /Play/ }));
    expect(nav).toHavePathname('/play');
    await fireEvent.press(view.getByRole('button', { name: /Groups/ }));
    expect(nav).toHavePathname('/groups');
    expect(await view.findByText('No groups yet.')).toBeTruthy();
  });

  it('Home greets the golfer and offers Start Round, with nothing made up in the way', async () => {
    const { view } = await open('/');
    expect(view.getByText(/Good (morning|afternoon|evening), Casey/)).toBeTruthy();
    expect(view.getByText('No rounds yet.')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Start Round' })).toBeTruthy();
    for (const madeUp of ['NEXT ROUND', 'Development data', 'Simulate active round'])
      expect(view.queryByText(madeUp)).toBeNull();
  });

  it('inside a round, navigation is Score / Games / GPS / Round and the main tabs are gone', async () => {
    const { view, nav } = await open('/round/abc/score');
    for (const label of ['Score', 'Games', 'GPS', 'Round'])
      expect(view.getByRole('button', { name: new RegExp(label) })).toBeTruthy();
    for (const label of ['Home', 'Play', 'Groups', 'Me'])
      expect(view.queryByRole('button', { name: new RegExp(`^${label}`) })).toBeNull();
    await fireEvent.press(view.getByRole('button', { name: /Games/ }));
    expect(nav).toHavePathname('/round/abc/games');
    await fireEvent.press(view.getByRole('button', { name: /GPS/ }));
    expect(nav).toHavePathname('/round/abc/gps');
    await fireEvent.press(view.getByRole('button', { name: /Round/ }));
    expect(nav).toHavePathname('/round/abc/round');
  });

  it('the Round tab offers a way back Home', async () => {
    const { view, nav } = await open('/round/abc/round');
    await fireEvent.press(view.getByRole('button', { name: 'Leave Round View' }));
    expect(nav).toHavePathname('/');
  });
});
