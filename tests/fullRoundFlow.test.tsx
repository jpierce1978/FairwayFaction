import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fireEvent, renderRouter } from 'expo-router/testing-library';
import { View } from 'react-native';
import RoundLayout from '@/app/round/[roundId]/_layout';
import GamesRoute from '@/app/round/[roundId]/games';
import ScoreRoute from '@/app/round/[roundId]/score';
import RoundCheckRoute from '@/app/round-check/[roundId]';
import ResultsRoute from '@/app/round-results/[roundId]';
import { likelyScores } from '@/domains/scoring/entry';
import { HAND_AWARDS, HAND_CARDS } from './helpers/handRound';
import { PARS } from './helpers/scoring';
import { makeCourse, openPhone, setUp, startRound, type Phone } from './helpers/simulation';

let mockServices: Phone;
const mockAuth = { session: { user: { id: '00000000-0000-4000-8000-000000000001' } } };
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-network', () => ({
  useNetworkState: () => ({ isConnected: false, isInternetReachable: false }),
}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));

const Stub = () => <View />;
const routes = {
  index: Stub,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': ScoreRoute,
  'round/[roundId]/games': GamesRoute,
  'round/[roundId]/gps': Stub,
  'round/[roundId]/round': Stub,
  'round-check/[roundId]': RoundCheckRoute,
  'round-results/[roundId]': ResultsRoute,
};
const POINTS = {
  FIRST_ON_GREEN: 'Bingo',
  CLOSEST_TO_PIN: 'Bango',
  FIRST_IN_HOLE: 'Bongo',
} as const;

it('18 holes tapped in by a foursome, offline, with the app closed at the turn', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'ff-round-'));
  const file = join(folder, 'phone.db');
  mockServices = await openPhone(file, '1');
  const round = await startRound(
    mockServices,
    setUp(await makeCourse(mockServices, PARS), Object.keys(HAND_CARDS), [
      'stroke-play/overall',
      'modified-stableford/modified',
      'best-ball/two-low-balls-by-nine',
      'bingo-bango-bongo/standard',
    ]),
  );
  const open = () => renderRouter(routes, { initialUrl: `/round/${round.context.round.id}/score` });
  let view = await open();
  const press = async (name: string | RegExp) =>
    fireEvent.press(await view.findByRole('button', { name }));

  for (const [i, par] of PARS.entries()) {
    if (i === 9) {
      await view.unmount();
      await mockServices.db.close();
      mockServices = await openPhone(file, '2');
      view = await open();
    }
    await view.findByText(`Hole ${i + 1}`);
    for (const [name, card] of Object.entries(HAND_CARDS)) {
      const gross = card[i]!;
      if (!likelyScores(par).includes(gross)) await press(`${name}, other scores`);
      await press(new RegExp(`^${name}, ${gross}, `));
      await view.findByText(`${name}: ${gross} on hole ${i + 1}`);
    }
    for (const [kind, name] of Object.entries(HAND_AWARDS[i]!))
      await press(`${POINTS[kind as keyof typeof POINTS]}, ${name ?? 'Nobody'}`);
    if (i < 17) await press(/^Next Hole/);
  }

  await press('Finish Round');
  await view.findByText('Ready to finish');
  await press('Finish Round');
  await view.findByText('ROUND COMPLETE');
  for (const text of [
    ...['74 (+2)', '77 (+5)', '81 (+9)', '82 (+10)'],
    'Ann wins (74, +2)',
    'Ann wins (32 pts)',
    'Ann wins (26 pts)',
    'Front #1: Team 1 wins on the last 6 holes (36, E)',
    'Front #2: Team 2 wins (43, +7)',
    'Back #1: Team 2 wins (34, -2)',
    'Back #2: Team 2 wins on the last 6 holes (43, +7)',
  ])
    expect(view.getByText(text)).toBeTruthy();

  await view.unmount();
  await mockServices.db.close();
  rmSync(folder, { recursive: true });
});
