import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keyboard, View } from 'react-native';
import * as Speech from 'expo-speech';
import { act, renderRouter, fireEvent, waitFor } from 'expo-router/testing-library';
import RoundLayout from '@/app/round/[roundId]/_layout';
import ScoreRoute from '@/app/round/[roundId]/score';
import GamesRoute from '@/app/round/[roundId]/games';
import { createTestRegistry } from './helpers/lowTotal';
import { BINGO_BANGO_BONGO_KEY, DEFAULT_BINGO_BANGO_BONGO_CONFIG } from '@/games/bingo-bango-bongo';
import { DEFAULT_STROKE_PLAY_CONFIG, STROKE_PLAY_KEY } from '@/games/stroke-play';
import { AwardRepository } from '@/infrastructure/database/sqlite/repositories/awardRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import {
  DEVICE,
  HOLE_1,
  PLAYER_JP,
  ROUND,
  USER,
  migratedDb,
  seedRound,
  sequentialIds,
} from './helpers/fixtures';

let mockServices: unknown;
let mockNetwork: object = {};
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-network', () => ({ useNetworkState: () => mockNetwork }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn(async () => undefined) }));
const mockAuth = { session: { user: { id: '00000000-0000-4000-8000-000000000001' } } };

const Stub = () => <View />;
const routes = {
  index: Stub,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': ScoreRoute,
  'round/[roundId]/games': GamesRoute,
  'round/[roundId]/gps': Stub,
  'round/[roundId]/round': Stub,
};

function useDatabase(db: SqlDatabase, ids = 's') {
  const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds(`m-${ids}`) });
  const scores = new ScoreRepository(db, queue, DEVICE, sequentialIds(ids));
  const awards = new AwardRepository(db, queue, DEVICE, sequentialIds(`a-${ids}`));
  mockServices = { db, scores, awards, registry: createTestRegistry() };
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
    const record = scores.recordScoreIn.bind(scores);
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(scores, 'recordScoreIn').mockImplementationOnce(async (tx, input) => {
      await slow;
      return record(tx, input);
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

  it('checks who may score again when a tap is saved', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    // Someone else became the organizer after this screen loaded.
    await db.run("UPDATE rounds SET created_by = 'someone-else' WHERE id = ?", [ROUND]);
    await press(view, 'Paul, 4, Par');
    expect(await view.findByText(/Paul's 4 on hole 1 wasn't saved/)).toBeTruthy();
    await press(view, 'JP, 4, Par');
    expect(await view.findByText('JP: 4 on hole 1')).toBeTruthy();
    expect(await savedScores(db)).toEqual([{ p: 'p-jp', h: 'h1', g: 4 }]);
  });

  it('never overwrites a score that changed somewhere else, and shows it', async () => {
    const { scores } = useDatabase(db);
    const { view } = await open();
    await view.findByText('Hole 1');
    await scores.recordScore({
      roundId: ROUND,
      roundPlayerId: PLAYER_JP,
      holeId: HOLE_1,
      grossScore: 6,
      updatedBy: USER,
    });
    await press(view, 'JP, 4, Par');
    expect(await view.findByText(/changed somewhere else first/)).toBeTruthy();
    expect(button(view, 'JP, 6, Double bogey')).toBeSelected();
    await press(view, 'JP, 4, Par');
    expect(await view.findByText('JP: 4 on hole 1')).toBeTruthy();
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

  const addGames = async () => {
    for (const [id, key, configuration] of [
      ['g1', STROKE_PLAY_KEY, DEFAULT_STROKE_PLAY_CONFIG],
      ['g2', BINGO_BANGO_BONGO_KEY, DEFAULT_BINGO_BANGO_BONGO_CONFIG],
    ] as const)
      await db.run(`INSERT INTO game_instances VALUES (?, 'r1', ?, 1, NULL, ?, 'ACTIVE')`, [
        id,
        key,
        JSON.stringify({ ...configuration, segments: ['OVERALL'] }),
      ]);
    // The seeded course has 3 of its 9 holes; games need them all.
    for (let n = 4; n <= 9; n++)
      await db.run(`INSERT INTO holes (id, course_id, hole_number, par) VALUES (?, 'c1', ?, 4)`, [
        `h${n}`,
        n,
      ]);
  };
  const picked = () =>
    db.all('SELECT kind, round_player_id AS p FROM hole_awards ORDER BY kind DESC');

  it('scores Stroke Play and Bingo Bango Bongo together from one screen', async () => {
    await addGames();
    const { view } = await open();
    await view.findByText('Hole 1');
    await press(view, 'JP, 5, Bogey');
    await press(view, 'Paul, 4, Par');
    expect(await view.findByText('Points still to pick')).toBeTruthy();
    await press(view, 'Bingo, JP');
    await press(view, 'Bango, JP');
    await press(view, 'Bongo, Nobody');
    expect(await view.findByText('Bongo: nobody on hole 1')).toBeTruthy();
    expect(view.getByText('Hole complete')).toBeTruthy();
    expect(view.getByText('Paul leads (4, E thru 1)')).toBeTruthy();
    expect(view.getByText('JP leads (2 pts thru 1)')).toBeTruthy();
    expect(await picked()).toEqual([
      { kind: 'FIRST_ON_GREEN', p: 'p-jp' },
      { kind: 'FIRST_IN_HOLE', p: null },
      { kind: 'CLOSEST_TO_PIN', p: 'p-jp' },
    ]);

    await press(view, /Game status/);
    expect(await view.findByText('Updated from the scores and points you enter.')).toBeTruthy();
    expect(view.getByText('One point each')).toBeTruthy();
    expect(view.getByLabelText(/^1\. JP, 2 pts, Thru 1/)).toBeTruthy();
    expect(view.getByLabelText('2. JP, 5 (+1), Thru 1')).toBeTruthy();
  });

  const tell = async (view: View_, text: string) => {
    await press(view, 'Tell Bogey');
    await fireEvent.changeText(view.getByLabelText('What happened'), text);
  };

  it('takes a spoken command for several players, once it is confirmed, and undoes it whole', async () => {
    await addGames();
    const { view } = await open();
    await view.findByText('Hole 1');
    await tell(view, 'JP 4, Paul bogey, bingo to Paul');
    expect(view.getByText('Hole 1: 5 (Bogey)')).toBeTruthy();
    expect(await savedScores(db)).toEqual([]);
    const save = button(view, 'Save');
    await fireEvent.press(save);
    await fireEvent.press(save);
    expect(await view.findByText('3 changes saved')).toBeTruthy();
    expect((await savedScores(db)).map((s) => s.g)).toEqual([4, 5]);
    expect(await db.all('SELECT id FROM local_mutations')).toHaveLength(3);
    expect(view.getByText('JP leads (4, E thru 1)')).toBeTruthy(); // the same engine as tapping
    await press(view, 'Undo');
    expect(await view.findByText('Those changes were undone')).toBeTruthy();
    expect(await savedScores(db)).toEqual([]);
    expect(await picked()).toEqual([]);
  });

  it('reads the preview aloud, never saving by itself, and stops when the words change', async () => {
    const speak = jest.mocked(Speech.speak).mockClear();
    const stop = jest.mocked(Speech.stop);
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    const { view } = await open();
    await view.findByText('Hole 1');
    await tell(view, 'JP 4');
    await press(view, 'Read It to Me');
    expect(speak.mock.calls[0]![0]).toBe('Hole 1. JP, 4, Par. Tap Save to keep it.');
    // The keyboard's microphone is off before Bogey talks.
    expect(dismiss.mock.invocationCallOrder[0]).toBeLessThan(speak.mock.invocationCallOrder[0]!);
    expect(await savedScores(db)).toEqual([]);

    stop.mockClear();
    const words = view.getByLabelText('What happened');
    await fireEvent.changeText(words, 'JP 4');
    expect(stop).not.toHaveBeenCalled();
    await fireEvent.changeText(words, 'JP 5');
    expect(stop).toHaveBeenCalled();

    await press(view, 'Read It to Me');
    await act(async () => speak.mock.calls[0]![1]!.onError!(new Error('late')));
    expect(button(view, 'Stop Reading')).toBeTruthy(); // the first reading ending changes nothing
    await act(async () => speak.mock.calls[1]![1]!.onError!(new Error('no voice')));
    expect(view.getByText(/couldn't read it aloud/)).toBeTruthy();
    await press(view, 'Save');
    expect(await view.findByText('JP, Hole 1: 5 (Bogey)')).toBeTruthy();
  });

  it('will not save what it did not understand', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    await tell(view, 'JP 4, Mike 5');
    expect(view.getByText(/don't know who "mike" is/)).toBeTruthy();
    expect(button(view, 'Save')).toBeDisabled();
    await fireEvent.changeText(view.getByLabelText('What happened'), 'JP 4, Paul 5');
    expect(button(view, 'Save')).toBeEnabled();
    await press(view, 'Cancel');
    expect(button(view, 'JP, 4, Par')).not.toBeSelected();
    expect(await savedScores(db)).toEqual([]);
  });

  it('keeps the words and says so when saving fails', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    await tell(view, 'JP 4, Paul 5');
    await db.exec('ALTER TABLE local_mutations RENAME TO broken');
    await press(view, 'Save');
    expect(await view.findByText('Nothing was saved. Please try again.')).toBeTruthy();
    expect(await savedScores(db)).toEqual([]);
    await db.exec('ALTER TABLE broken RENAME TO local_mutations');
    await press(view, 'Save');
    expect(await view.findByText('2 changes saved')).toBeTruthy();
  });

  it('changes, removes and undoes a point like a score', async () => {
    await addGames();
    const { view } = await open();
    await view.findByText('Hole 1');
    await press(view, 'Bingo, JP');
    await press(view, 'Bingo, Paul');
    expect(await view.findByText('Bingo: Paul on hole 1')).toBeTruthy();
    expect(button(view, 'Bingo, Paul')).toBeSelected();
    expect(button(view, 'Bingo, JP')).not.toBeSelected();
    await press(view, 'Bingo, Paul'); // the same answer again removes it
    expect(await view.findByText('Bingo: not picked on hole 1')).toBeTruthy();
    expect(await picked()).toEqual([]);
    await press(view, 'Undo');
    expect(await view.findByText('Bingo: Paul on hole 1')).toBeTruthy();
    await press(view, 'Undo');
    expect(await view.findByText('Bingo: JP on hole 1')).toBeTruthy();
    await press(view, 'Undo');
    await waitFor(() => expect(view.queryByRole('button', { name: 'Undo' })).toBeNull());
    expect(await picked()).toEqual([]);
  });

  it('says so when a point was not saved', async () => {
    await addGames();
    const { view } = await open();
    await view.findByText('Hole 1');
    await db.exec('ALTER TABLE local_mutations RENAME TO broken');
    await press(view, 'Bingo, JP');
    expect(await view.findByText(/Bingo on hole 1 wasn't saved/)).toBeTruthy();
    expect(button(view, 'Bingo, JP')).not.toBeSelected();
    expect(await picked()).toEqual([]);
  });

  it('keeps putts out of the way until they are asked for, then remembers the choice', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    await press(view, 'JP, 5, Bogey');
    await press(view, 'Paul, 6, Double bogey');
    await view.findByText('Paul: 6 on hole 1');
    expect(view.queryByText('Putts')).toBeNull();
    expect(view.queryByText('BINGO BANGO BONGO')).toBeNull();

    await fireEvent.press(view.getByRole('radio', { name: 'Just me' }));
    await press(view, 'JP, 2 putts');
    expect(await view.findByText('JP: 2 putts on hole 1')).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Paul, 2 putts' })).toBeNull();
    await view.unmount();

    const again = (await open()).view;
    await again.findByText('Hole 2');
    await press(again, 'JP, 3, Par');
    await again.findByText('JP: 3 on hole 2');
    await press(again, 'JP, 1 putt');
    expect(await again.findByText('JP: 1 putt on hole 2')).toBeTruthy();
    await press(again, 'JP, 1 putt');
    expect(await again.findByText('JP: putts removed on hole 2')).toBeTruthy();
    await press(again, 'Undo');
    expect(await again.findByText('JP: back to 1 putt on hole 2')).toBeTruthy();
    await press(again, 'Undo');
    expect(await again.findByText('JP: putts removed on hole 2')).toBeTruthy();
    const rows = await db.all('SELECT putts FROM score_events ORDER BY hole_id, round_player_id');
    expect(rows).toEqual([{ putts: 2 }, { putts: null }, { putts: null }]);
  });

  it('reaches four or more putts through +', async () => {
    const { view } = await open();
    await view.findByText('Hole 1');
    await fireEvent.press(view.getByRole('radio', { name: 'Everyone' }));
    await press(view, 'Paul, 6, Double bogey');
    await view.findByText('Paul: 6 on hole 1');
    await press(view, 'Paul, more putts');
    await press(view, 'Paul, 4 putts');
    expect(await view.findByText('Paul: 4 putts on hole 1')).toBeTruthy();
    expect(button(view, 'Paul, 4 putts entered. More putts')).toBeSelected();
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
