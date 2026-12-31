import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { View } from 'react-native';
import { renderRouter, fireEvent, waitFor } from 'expo-router/testing-library';
import RoundLayout from '@/app/round/[roundId]/_layout';
import ScoreRoute from '@/app/round/[roundId]/score';
import { createDevelopmentRegistry } from '@/games';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { DEVICE, ROUND, migratedDb, seedRound, sequentialIds } from './helpers/fixtures';

let mockServices: unknown;
let mockNetwork: object = {};
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-network', () => ({ useNetworkState: () => mockNetwork }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));
const mockAuth = { session: { user: { id: '00000000-0000-4000-8000-000000000001' } } };

const Stub = () => <View />;
const routes = {
  index: Stub,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': ScoreRoute,
  'round/[roundId]/games': Stub,
  'round/[roundId]/gps': Stub,
  'round/[roundId]/round': Stub,
};

function useDatabase(db: SqlDatabase, ids = 's') {
  const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds(`m-${ids}`) });
  const scores = new ScoreRepository(db, queue, DEVICE, sequentialIds(ids));
  mockServices = { db, scores, registry: createDevelopmentRegistry() };
  return { queue, scores };
}

async function open(url = `/round/${ROUND}/score`) {
  const view = await renderRouter(routes, { initialUrl: url });
  return { nav: view, view };
}

type View_ = Awaited<ReturnType<typeof open>>['view'];
const button = (view: View_, name: string | RegExp) => view.getByRole('button', { name });
const press = (view: View_, name: string | RegExp) => fireEvent.press(button(view, name));
const savedScores = (db: SqlDatabase) =>
  db.all<{ p: string; h: string; g: number }>(
    'SELECT round_player_id AS p, hole_id AS h, gross_score AS g FROM score_events ORDER BY h, p',
  );

describe('Live Score screen', () => {
  let db: SqlDatabase;
  beforeEach(async () => {
    mockNetwork = {};
    db = await migratedDb();
    await seedRound(db);
    useDatabase(db);
  });

  it('saves a tapped score to SQLite with its queued mutation, and shows it', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    await press(view, 'JP, 5, Bogey');
    expect(await view.findByText('JP: 5 on hole 1')).toBeTruthy();
    expect(button(view, 'JP, 5, Bogey')).toBeSelected();
    expect(view.getByText('+1 thru 1')).toBeTruthy();
    expect(await savedScores(db)).toEqual([{ p: 'p-jp', h: 'h1', g: 5 }]);
    expect(await db.all('SELECT id FROM local_mutations')).toHaveLength(1);
  });

  it('keeps quick taps in order while a save is still running, and undoes them one at a time', async () => {
    const { scores } = useDatabase(db);
    const record = scores.recordScore.bind(scores);
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(scores, 'recordScore').mockImplementationOnce(async (input) => {
      await slow;
      return record(input);
    });

    const { view } = await open();
    await view.findByText('Hole 1');
    await press(view, 'JP, 4, Par');
    await press(view, 'JP, 5, Bogey');
    await press(view, 'Paul, 6, Double bogey');
    expect(button(view, 'JP, 4, Par')).not.toBeSelected(); // nothing is shown before it is saved
    expect(await savedScores(db)).toEqual([]);
    release();
    expect(await view.findByText('Paul: 6 on hole 1')).toBeTruthy();
    expect((await savedScores(db)).map((s) => s.g)).toEqual([5, 6]);
    expect(view.getByText('Hole complete')).toBeTruthy();

    await press(view, 'Undo');
    expect(await view.findByText('Paul: hole 1 is empty again')).toBeTruthy();
    await press(view, 'Undo');
    expect(await view.findByText('JP: back to 4 on hole 1')).toBeTruthy();
    await press(view, 'Undo');
    await waitFor(() => expect(view.queryByRole('button', { name: 'Undo' })).toBeNull());
    expect(await savedScores(db)).toEqual([]);
    expect(await db.all('SELECT id FROM local_mutations')).toEqual([]);
  });

  it('reaches unusual scores through + and can clear a score', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    await press(view, 'JP, other scores');
    await press(view, 'Higher');
    await press(view, 'JP, 14, +10 to par');
    expect(await view.findByText('JP: 14 on hole 1')).toBeTruthy();
    await press(view, 'JP, 14 entered. Other scores');
    await press(view, 'Clear Score');
    expect(await view.findByText('JP: hole 1 cleared')).toBeTruthy();
    expect(await savedScores(db)).toEqual([]);
    await press(view, 'Undo');
    await view.findByText('JP: back to 14 on hole 1');
    expect((await savedScores(db)).map((s) => s.g)).toEqual([14]);
  });

  it('moves between holes, with buttons that follow par', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    await press(view, 'Next Hole (2)');
    expect(view.getByText('Hole 2')).toBeTruthy();
    expect(button(view, 'JP, 2, Birdie')).toBeTruthy(); // par 3
    await press(view, 'Go back to hole 1');
    expect(view.getByText('Hole 1')).toBeTruthy();
    await press(view, /Choose another hole/);
    await press(view, 'Hole 3, not finished');
    expect(view.getByText('Hole 3')).toBeTruthy();
  });

  it('works offline and says the scores are safe', async () => {
    mockNetwork = { isConnected: false, isInternetReachable: false };
    const { view } = await open();
    expect(await view.findByText('Offline • Scores saved')).toBeTruthy();
    await press(view, 'JP, 4, Par');
    await view.findByText('JP: 4 on hole 1');
    expect(await savedScores(db)).toHaveLength(1);
  });

  it('says so when a score was not saved, and never shows it as entered', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    await db.exec('ALTER TABLE local_mutations RENAME TO broken');
    await press(view, 'JP, 4, Par');
    expect(await view.findByText(/JP's 4 on hole 1 wasn't saved/)).toBeTruthy();
    expect(button(view, 'JP, 4, Par')).not.toBeSelected();
    await db.exec('ALTER TABLE broken RENAME TO local_mutations');
    await press(view, 'JP, 4, Par');
    await view.findByText('JP: 4 on hole 1');
    expect(view.queryByText(/wasn't saved/)).toBeNull();
  });

  it('updates the game strip after each score and opens Games from it', async () => {
    await db.exec(`INSERT INTO game_instances
      (id, round_id, game_definition_key, game_definition_version, configuration, status)
      VALUES ('g', 'r1', 'sample-low-total', 1, '{"unitsForWin":1}', 'ACTIVE')`);
    const { view, nav } = await open();
    await view.findByText('Hole 1');
    await press(view, 'JP, 4, Par');
    expect(await view.findByText('JP leads (4)')).toBeTruthy();
    await press(view, /Game status/);
    expect(nav).toHavePathname('/round/r1/games');
  });

  it('is view only for someone who may not score', async () => {
    await db.exec(`UPDATE rounds SET created_by = 'other';
      UPDATE round_players SET user_id = 'other' WHERE id = 'p-jp'`);
    const { view } = await open();
    expect(await view.findByText(/You can view this group/)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'JP, 4, Par' })).toBeNull();
  });

  it('explains a round that is not on the phone, and one that cannot be read', async () => {
    const missing = await open('/round/nope/score');
    expect(await missing.view.findByText("This round isn't on this phone.")).toBeTruthy();
    await missing.view.unmount();

    await db.exec('ALTER TABLE rounds RENAME TO rounds_x');
    const { view } = await open();
    expect(await view.findByText("Couldn't open this round")).toBeTruthy();
    await db.exec('ALTER TABLE rounds_x RENAME TO rounds');
    await press(view, 'Try Again');
    expect(await view.findByText('Hole 1')).toBeTruthy();
  });

  it('offers a group switcher only when there are several foursomes', async () => {
    await db.exec(`UPDATE round_players SET scoring_group_id = 'g1' WHERE id = 'p-jp';
      UPDATE round_players SET scoring_group_id = 'g2' WHERE id = 'p-paul'`);
    const { view } = await open();
    await view.findByText('JP');
    expect(view.queryByText('Paul')).toBeNull();
    await press(view, 'Group 2');
    expect(view.getByText('Paul')).toBeTruthy();
    expect(view.queryByText('JP')).toBeNull();
  });
});

it('keeps a whole offline round through closing and reopening the database', async () => {
  mockNetwork = { isConnected: false };
  const dir = mkdtempSync(join(tmpdir(), 'ff-'));
  try {
    const file = join(dir, 'round.db');
    const first = await migratedDb(file);
    await seedRound(first);
    useDatabase(first, 'first');
    const before = await open();
    await before.view.findByText('Hole 1');
    await press(before.view, 'JP, 4, Par');
    await press(before.view, 'Paul, 5, Bogey');
    await before.view.findByText('Paul: 5 on hole 1');
    await before.view.unmount();
    await first.close();

    const second = await migratedDb(file);
    useDatabase(second, 'second');
    const after = await open();
    expect(await after.view.findByText('Hole 2')).toBeTruthy(); // picks up at the next hole
    expect(after.view.getByText('E thru 1')).toBeTruthy();
    for (const [score, next] of [
      ['JP, 3, Par', null],
      ['Paul, 3, Par', 'Next Hole (3)'],
      ['JP, 6, Bogey', null],
      ['Paul, 5, Par', null],
    ] as const) {
      await press(after.view, score);
      if (next) await press(after.view, next);
    }
    expect(await after.view.findByText('All holes scored')).toBeTruthy();
    expect((await savedScores(second)).map((s) => s.g)).toEqual([4, 5, 3, 3, 6, 5]);
    await second.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
