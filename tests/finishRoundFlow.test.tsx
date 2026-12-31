import { fireEvent, renderRouter, waitFor } from 'expo-router/testing-library';
import { View } from 'react-native';
import TabsLayout from '@/app/(tabs)/_layout';
import HomeRoute from '@/app/(tabs)/index';
import RoundLayout from '@/app/round/[roundId]/_layout';
import RoundRoute from '@/app/round/[roundId]/round';
import ScoreRoute from '@/app/round/[roundId]/score';
import RoundCheckRoute from '@/app/round-check/[roundId]';
import ResultsRoute from '@/app/round-results/[roundId]';
import { seedOldPracticeRound } from './helpers/practiceRound';
import { PRACTICE_ROUND_ID } from '@/dev/practiceRound';
import { createTestRegistry } from './helpers/lowTotal';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import {
  DEVICE,
  HOLE_1,
  HOLE_2,
  HOLE_3,
  PLAYER_JP,
  PLAYER_PAUL,
  ROUND,
  USER,
  migratedDb,
  seedRound,
  sequentialIds,
} from './helpers/fixtures';

let mockServices: { rounds: RoundRepository; scores: ScoreRepository };
let mockUserId: string;
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ session: { user: { id: mockUserId } } }),
}));
jest.mock('expo-network', () => ({
  useNetworkState: () => ({ isConnected: false, isInternetReachable: false }),
}));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));

const Stub = () => <View />;
const routes = {
  '(tabs)/_layout': TabsLayout,
  '(tabs)/index': HomeRoute,
  '(tabs)/play': Stub,
  '(tabs)/groups': Stub,
  '(tabs)/me': Stub,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': ScoreRoute,
  'round/[roundId]/games': Stub,
  'round/[roundId]/gps': Stub,
  'round/[roundId]/round': RoundRoute,
  'round-check/[roundId]': RoundCheckRoute,
  'round-results/[roundId]': ResultsRoute,
};

async function open(initialUrl: string) {
  const view = await renderRouter(routes, { initialUrl });
  return { nav: view, view };
}
type View_ = Awaited<ReturnType<typeof open>>['view'];
const press = async (view: View_, name: string | RegExp) =>
  fireEvent.press(await view.findByRole('button', { name }));

describe('Finish Round', () => {
  let db: SqlDatabase;
  beforeEach(async () => {
    mockUserId = USER;
    db = await migratedDb();
    await seedRound(db);
    await db.run(
      `INSERT INTO game_instances (id, round_id, game_definition_key, game_definition_version, configuration, status)
       VALUES ('g1', ?, 'sample-low-total', 1, '{"unitsForWin":1}', 'ACTIVE')`,
      [ROUND],
    );
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    const registry = createTestRegistry();
    const services = {
      db,
      registry,
      factions: { list: async () => [] },
      rounds: new RoundRepository(db, queue, registry, sequentialIds('r')),
      scores: new ScoreRepository(db, queue, DEVICE, sequentialIds('s')),
    };
    mockServices = services;
  });
  const enter = (roundPlayerId: typeof PLAYER_JP, holeId: typeof HOLE_1, grossScore: number) =>
    mockServices.scores.recordScore({
      roundId: ROUND,
      roundPlayerId,
      holeId,
      grossScore,
      updatedBy: USER,
    });
  const enterAllButPaulsLast = async () => {
    for (const hole of [HOLE_1, HOLE_2, HOLE_3]) await enter(PLAYER_JP, hole, 4);
    for (const hole of [HOLE_1, HOLE_2]) await enter(PLAYER_PAUL, hole, 5);
  };
  const status = async () =>
    (await db.get<{ status: string }>('SELECT status FROM rounds'))?.status;

  it('goes from the last score to saved results, offline, and onto Home', async () => {
    await enterAllButPaulsLast();
    const { view, nav } = await open(`/round/${ROUND}/score`);
    await view.findByText('Hole 3');
    expect(view.queryByRole('button', { name: 'Finish Round' })).toBeNull();
    await press(view, 'Paul, 5, Par');
    await press(view, 'Finish Round');
    expect(await view.findByText('Ready to finish')).toBeTruthy();
    expect(view.getByText('All scores entered')).toBeTruthy();
    expect(await status()).toBe('ACTIVE');

    await press(view, 'Finish Round');
    expect(await view.findByText('ROUND COMPLETE')).toBeTruthy();
    expect(nav).toHavePathname(`/round-results/${ROUND}`);
    expect(view.getByText('12 (E)')).toBeTruthy();
    expect(view.getByText('15 (+3)')).toBeTruthy();
    expect(await status()).toBe('COMPLETE');

    // The scorecard behind Results is locked, including the Undo it was showing.
    await press(view, 'View Scores');
    expect(await view.findByText(/This round is finished/)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Undo' })).toBeNull();
    await press(view, /^Round/);
    await press(view, 'View Results');
    await press(view, 'Done');
    await waitFor(() => expect(nav).toHavePathname('/'));
    expect(await view.findByText('12 • Test Course')).toBeTruthy();
    expect(view.queryByText('ROUND IN PROGRESS')).toBeNull();
    await press(view, /^Results, Test Course/);
    expect(await view.findByText('ROUND COMPLETE')).toBeTruthy();
  });

  it('takes the golfer to the exact missing score from Round Check', async () => {
    await enterAllButPaulsLast();
    const { view, nav } = await open(`/round/${ROUND}/round`);
    await press(view, 'Finish Round');
    expect(await view.findByText('Paul is missing hole 3.')).toBeTruthy();
    await press(view, /^Enter scores\. Paul/);
    await waitFor(() => expect(nav).toHavePathname(`/round/${ROUND}/score`));
    await press(view, 'Paul, 5, Par');
    await press(view, 'Finish Round');
    expect(await view.findByText('Ready to finish')).toBeTruthy();
  });

  it('finishes with missing scores only after showing them, and can be reopened', async () => {
    await enterAllButPaulsLast();
    const { view, nav } = await open(`/round-check/${ROUND}`);
    expect(await view.findByText('Check before you finish')).toBeTruthy();
    await press(view, 'Finish Anyway');
    expect(await view.findByText('2 of 3 holes')).toBeTruthy();

    await press(view, 'Reopen to Fix a Score');
    await waitFor(() => expect(nav).toHavePathname(`/round/${ROUND}/score`));
    expect(await status()).toBe('ACTIVE');
    await press(view, 'Paul, 5, Par');
    expect(await view.findByText('Paul: 5 on hole 3')).toBeTruthy();
  });

  it('shows what is new when a score changed after the check', async () => {
    await enterAllButPaulsLast();
    await enter(PLAYER_PAUL, HOLE_3, 5);
    const { view } = await open(`/round-check/${ROUND}`);
    await view.findByText('Ready to finish');
    await mockServices.scores.clearScore(PLAYER_JP, HOLE_2);
    await press(view, 'Finish Round');
    expect(await view.findByText(/The round changed since this check/)).toBeTruthy();
    expect(await view.findByText('JP is missing hole 2.')).toBeTruthy();
    expect(await status()).toBe('ACTIVE');
  });

  it('keeps the round in play when saving fails, and finishes on retry', async () => {
    await enterAllButPaulsLast();
    await enter(PLAYER_PAUL, HOLE_3, 5);
    const { view } = await open(`/round-check/${ROUND}`);
    jest.spyOn(mockServices.rounds, 'finishRound').mockRejectedValueOnce(new Error('disk full'));
    await press(view, 'Finish Round');
    expect(await view.findByText(/wasn't finished, and nothing changed/)).toBeTruthy();
    await press(view, 'Finish Round');
    expect(await view.findByText('ROUND COMPLETE')).toBeTruthy();
  });

  it('is offered to the organizer only, and a finished round is view only', async () => {
    mockUserId = 'someone-else';
    const other = await open(`/round/${ROUND}/round`);
    expect(await other.view.findByText('The organizer finishes this round.')).toBeTruthy();
    await other.view.unmount();
    const check = await open(`/round-check/${ROUND}`);
    expect(await check.view.findByText("You can't finish this round.")).toBeTruthy();
    await check.view.unmount();

    mockUserId = USER;
    await db.run(`UPDATE rounds SET status = 'COMPLETE'`);
    const { view } = await open(`/round/${ROUND}/score`);
    expect(await view.findByText(/This round is finished/)).toBeTruthy();
    await press(view, /^Round/);
    await press(view, 'View Results');
    expect(await view.findByText('ROUND COMPLETE')).toBeTruthy();
  });

  it('blocks an empty round, and never finishes the practice round', async () => {
    const empty = await open(`/round-check/${ROUND}`);
    expect(await empty.view.findByText('No scores have been entered yet.')).toBeTruthy();
    expect(empty.view.queryByRole('button', { name: /^Finish/ })).toBeNull();
    await empty.view.unmount();

    await seedOldPracticeRound(db, USER);
    const { view } = await open(`/round/${PRACTICE_ROUND_ID}/round`);
    expect(await view.findByText(/practice round with sample data/)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Finish Round' })).toBeNull();
  });

  it('explains a round that is missing or cannot be read, and recovers', async () => {
    const missing = await open('/round-results/nope');
    expect(await missing.view.findByText("This round isn't on this phone.")).toBeTruthy();
    await missing.view.unmount();
    await db.exec('ALTER TABLE holes RENAME TO holes_x');
    const { view } = await open(`/round-check/${ROUND}`);
    expect(await view.findByText("Couldn't open this round")).toBeTruthy();
    await db.exec('ALTER TABLE holes_x RENAME TO holes');
    await press(view, 'Try Again');
    expect(await view.findByText('Check before you finish')).toBeTruthy();
  });
});
