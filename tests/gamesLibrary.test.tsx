import { renderRouter, fireEvent } from 'expo-router/testing-library';
import { Stack } from 'expo-router';
import TabsLayout from '@/app/(tabs)/_layout';
import PlayRoute from '@/app/(tabs)/play';
import GamesIndexRoute from '@/app/games/index';
import GameGuideRoute from '@/app/games/[gameId]';
import RoundLayout from '@/app/round/[roundId]/_layout';
import RoundGamesRoute from '@/app/round/[roundId]/games';

jest.mock('@/providers/ServicesProvider', () => ({
  useServices: () => mockServices,
}));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
const mockServices = {
  factions: { list: async () => [] },
  rounds: { listInProgress: async () => [], listFinished: async () => [] },
};
const mockAuth = { session: { user: { id: 'u' } } };

const Empty = () => null;

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': Empty,
  '(tabs)/play': PlayRoute,
  '(tabs)/groups': Empty,
  '(tabs)/me': Empty,
  'games/index': GamesIndexRoute,
  'games/[gameId]': GameGuideRoute,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': Empty,
  'round/[roundId]/games': RoundGamesRoute,
  'round/[roundId]/gps': Empty,
  'round/[roundId]/round': Empty,
};

/** The rendered result carries both the queries and the pathname helpers. */
async function open(initialUrl: string) {
  const view = await renderRouter(routes, { initialUrl });
  return { nav: view, view };
}

describe('Games Library navigation', () => {
  it('goes Play → library → guide and back the same way', async () => {
    const { view, nav } = await open('/play');
    await fireEvent.press(view.getByRole('button', { name: 'Explore Games' }));
    expect(nav).toHavePathname('/games');
    await fireEvent.press(view.getByRole('button', { name: 'Learn Skins rules' }));
    expect(nav).toHavePathname('/games/skins');
    expect(view.getByText('How scoring works')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: '← All Games' }));
    expect(nav).toHavePathname('/games');
    await fireEvent.press(view.getByRole('button', { name: '← Back' }));
    expect(nav).toHavePathname('/play');
  });

  it('searches, filters by category, and explains when nothing matches', async () => {
    const { view } = await open('/games');
    const search = view.getByLabelText('Search golf games');
    await fireEvent.changeText(search, 'four ball');
    expect(view.getByRole('button', { name: 'Learn Four-Ball rules' })).toBeTruthy();
    expect(
      view.getByRole('button', { name: 'Learn Team Best Ball / Two Low Balls rules' }),
    ).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Learn Skins rules' })).toBeNull();

    await fireEvent.press(view.getByRole('radio', { name: 'Side Games' }));
    expect(view.getByText('No games found')).toBeTruthy();
    await fireEvent.changeText(search, '');
    expect(view.getByRole('button', { name: 'Learn Skins rules' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Learn Four-Ball rules' })).toBeNull();
  });

  it('Back still reaches the library when a guide is opened directly', async () => {
    const { view, nav } = await open('/games/skins');
    await fireEvent.press(view.getByRole('button', { name: '← All Games' }));
    expect(nav).toHavePathname('/games');
  });

  it('shows a way out for an unknown guide', async () => {
    const { view, nav } = await open('/games/not-a-game');
    expect(view.getByText('Game not found')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Back to Games' }));
    expect(nav).toHavePathname('/games');
  });

  it('keeps the active-round Games tab separate from the library', async () => {
    const { view, nav } = await open('/round/abc/games');
    expect(nav).toHavePathname('/round/abc/games');
    expect(view.queryByLabelText('Search golf games')).toBeNull();
  });
});
