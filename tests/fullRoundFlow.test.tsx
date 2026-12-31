import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fireEvent, renderRouter, waitFor } from 'expo-router/testing-library';
import { View } from 'react-native';
import RoundLayout from '@/app/round/[roundId]/_layout';
import GamesRoute from '@/app/round/[roundId]/games';
import ScoreRoute from '@/app/round/[roundId]/score';
import RoundCheckRoute from '@/app/round-check/[roundId]';
import ResultsRoute from '@/app/round-results/[roundId]';
import { likelyScores } from '@/domains/scoring/entry';
import { HAND_AWARDS, HAND_CARDS } from './helpers/handRound';
import { PARS } from './helpers/scoring';
import { buildPersonStats } from '@/domains/statistics/statistics';
import { USER } from './helpers/fixtures';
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
    'Team 1 wins on the last 6 holes (36, E)',
    'Team 2 wins (43, +7)',
    'Team 2 wins (34, -2)',
    'Team 2 wins on the last 6 holes (43, +7)',
  ])
    expect(view.getAllByText(text)).not.toHaveLength(0);

  await view.unmount();
  await mockServices.db.close();
  rmSync(folder, { recursive: true });
});

describe.each([9, 18])('today: %i holes of Stroke Play, Bingo Bango Bongo and putts', (length) => {
  // Two putts everywhere, except: JP one-putts 1 and 9 and three-putts 5; Paul three-putts 3 and 4;
  // Ann one-putts 3 and holes out from off the green on 7; JP one-putts 16. Added up on paper.
  const puttsOn = (name: string, hole: number) => {
    const special: Record<string, Record<number, number>> = {
      JP: { 1: 1, 9: 1, 5: 3, 16: 1 },
      Paul: { 3: 3, 4: 3 },
      Ann: { 3: 1, 7: 0 },
    };
    return special[name]?.[hole] ?? 2;
  };
  const expected =
    length === 9
      ? {
          scores: { JP: '39 (+3)', Paul: '41 (+5)', Ann: '37 (+1)', Leah: '42 (+6)' },
          putts: { JP: 17, Paul: 20, Ann: 15, Leah: 18 },
          onePutts: 2,
          stroke: 'Ann wins (37, +1)',
          // Bingo: JP 5, Ann 4. Bango: Paul 9. Bongo: Ann 9.
          bingo: 'Ann wins (13 pts)',
        }
      : {
          scores: { JP: '77 (+5)', Paul: '81 (+9)', Ann: '74 (+2)', Leah: '82 (+10)' },
          putts: { JP: 34, Paul: 38, Ann: 33, Leah: 36 },
          onePutts: 3,
          stroke: 'Ann wins (74, +2)',
          bingo: 'Ann wins (26 pts)',
        };

  it('keeps every score, putt and point through mistakes, a missed hole and a restart', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ff-today-'));
    const file = join(folder, 'phone.db');
    mockServices = await openPhone(file, '1');
    const course = await makeCourse(mockServices, PARS.slice(0, length));
    const names = Object.keys(HAND_CARDS);
    const round = await startRound(
      mockServices,
      setUp(course, names, ['stroke-play/overall', 'bingo-bango-bongo/standard']),
    );
    const open = () =>
      renderRouter(routes, { initialUrl: `/round/${round.context.round.id}/score` });
    let view = await open();
    const press = async (name: string | RegExp) =>
      fireEvent.press(await view.findByRole('button', { name }));
    const score = async (name: string, hole: number, gross: number) => {
      if (!likelyScores(PARS[hole - 1]!).includes(gross)) await press(`${name}, other scores`);
      await press(new RegExp(`^${name}, ${gross}, `));
      await view.findByText(`${name}: ${gross} on hole ${hole}`);
    };
    const putt = async (name: string, hole: number, putts: number) => {
      const label = `${putts} ${putts === 1 ? 'putt' : 'putts'}`;
      await press(`${name}, ${label}`);
      await view.findByText(`${name}: ${label} on hole ${hole}`);
    };
    await fireEvent.press(await view.findByRole('radio', { name: 'Everyone' }));

    for (let hole = 1; hole <= length; hole++) {
      if (hole === 5) {
        await view.unmount();
        await mockServices.db.close();
        mockServices = await openPhone(file, '2');
        view = await open();
      }
      await view.findByText(`Hole ${hole}`);
      for (const [name, card] of Object.entries(HAND_CARDS)) {
        // Leah's score on 6 is forgotten until the end.
        if (name === 'Leah' && hole === 6) continue;
        if (name === 'Paul' && hole === 2) {
          // A wrong score and wrong putts, put right on the spot.
          await score(name, hole, 6);
          await putt(name, hole, 3);
          await press('Undo');
          await view.findByText('Paul: putts removed on hole 2');
        }
        await score(name, hole, card[hole - 1]!);
        await putt(name, hole, puttsOn(name, hole));
      }
      for (const [kind, name] of Object.entries(HAND_AWARDS[hole - 1]!))
        // Bongo on 3 is given to the wrong golfer for now.
        await press(
          `${POINTS[kind as keyof typeof POINTS]}, ${hole === 3 && kind === 'FIRST_IN_HOLE' ? 'JP' : (name ?? 'Nobody')}`,
        );
      if (hole === 4) {
        // Live standings after four holes, before Leah's forgotten one, added up on paper.
        await press(/^Games/);
        for (const row of [
          '1. Ann, 15 (-1), Thru 4',
          'Tied 2. JP, 18 (+2), Thru 4',
          'Tied 2. Paul, 18 (+2), Thru 4',
          '4. Leah, 20 (+4), Thru 4',
          '1. Ann, 5 pts, Thru 4, Bingo 2 • Bango 0 • Bongo 3',
          '2. Paul, 4 pts, Thru 4, Bingo 0 • Bango 4 • Bongo 0',
          '3. JP, 3 pts, Thru 4, Bingo 2 • Bango 0 • Bongo 1',
          'Tied 1. JP, 7 putts, 4 holes, 1.8 a hole • One-putts 1 • Three-putts or more 0',
          'Tied 1. Ann, 7 putts, 4 holes, 1.8 a hole • One-putts 1 • Three-putts or more 0',
          '4. Paul, 10 putts, 4 holes, 2.5 a hole • One-putts 0 • Three-putts or more 2',
        ])
          expect(await view.findByLabelText(row)).toBeTruthy();
        await press(/^Score/);
      }
      if (hole < length) await press(/^Next Hole/);
    }
    expect(view.queryByRole('button', { name: 'Finish Round' })).toBeNull();

    // Back to 3 for the point, and to 6 for the missing score.
    await press(/Choose another hole$/);
    await press('Hole 3, complete');
    await press('Bongo, Ann');
    await view.findByText('Bongo: Ann on hole 3');
    await press(/Choose another hole$/);
    await press('Hole 6, not finished');
    await score('Leah', 6, HAND_CARDS.Leah[5]!);
    await putt('Leah', 6, 2);

    await press('Finish Round');
    await view.findByText('Ready to finish');
    await press('Finish Round');
    await view.findByText('ROUND COMPLETE');
    for (const text of [...Object.values(expected.scores), expected.stroke, expected.bingo])
      expect(view.getAllByText(text)).not.toHaveLength(0);
    for (const putts of Object.values(expected.putts))
      expect(view.getAllByText(`${putts} putts`)).not.toHaveLength(0);

    // One restart later it is all still there, and statistics agree.
    await view.unmount();
    await mockServices.db.close();
    mockServices = await openPhone(file, '3');
    view = await renderRouter(routes, {
      initialUrl: `/round-results/${round.context.round.id}`,
    });
    await waitFor(() => expect(view.getAllByText(expected.bingo)).not.toHaveLength(0));
    const history = await mockServices.statistics.loadRounds(USER);
    const jp = buildPersonStats(history, USER)!;
    expect(jp.putting).toMatchObject({
      holes: length,
      perHole: expected.putts.JP / length,
      oneOrFewer: expected.onePutts / length,
      threeOrMore: 1 / length,
    });
    expect(jp.wins).toEqual({ won: 0, decided: 2 });
    expect(buildPersonStats(history, 'guest-Ann')!.wins).toEqual({ won: 2, decided: 2 });
    await view.unmount();
    await mockServices.db.close();
    rmSync(folder, { recursive: true });
  });
});
