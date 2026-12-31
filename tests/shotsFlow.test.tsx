import { View } from 'react-native';
import { act, fireEvent, renderRouter, waitFor } from 'expo-router/testing-library';
import MyBagRoute from '@/app/my-bag';
import RoundLayout from '@/app/round/[roundId]/_layout';
import GpsRoute from '@/app/round/[roundId]/gps';
import ScoreRoute from '@/app/round/[roundId]/score';
import type { GpsPoint } from '@/domains/courses/gps';
import { createProductionRegistry } from '@/games';
import { AwardRepository } from '@/infrastructure/database/sqlite/repositories/awardRepository';
import { CoursePointRepository } from '@/infrastructure/database/sqlite/repositories/coursePointRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import { ShotRepository } from '@/infrastructure/database/sqlite/repositories/shotRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { FakePhone } from './helpers/fakePhone';
import { DEVICE, ROUND, migratedDb, seedRound, sequentialIds, USER } from './helpers/fixtures';

let mockServices: unknown;
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-network', () => ({ useNetworkState: () => ({ isConnected: false }) }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));
const mockAuth = { session: { user: { id: '00000000-0000-4000-8000-000000000001' } } };

const Stub = () => <View />;
const routes = {
  index: Stub,
  'my-bag': MyBagRoute,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': ScoreRoute,
  'round/[roundId]/games': Stub,
  'round/[roundId]/gps': GpsRoute,
  'round/[roundId]/round': Stub,
};

/** On the equator, so a yard is the same everywhere: `yards` east of the tee. */
const at = (yards: number): GpsPoint => ({ latitude: 0, longitude: yards / 121_604.5 });

describe('shot tracking', () => {
  let db: SqlDatabase;
  let phone: FakePhone;
  let shots: ShotRepository;
  beforeEach(async () => {
    db = await migratedDb();
    await seedRound(db);
    phone = new FakePhone();
    shots = new ShotRepository(db, sequentialIds('shot'));
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    mockServices = {
      db,
      shots,
      location: phone,
      coursePoints: new CoursePointRepository(db, sequentialIds('cp')),
      scores: new ScoreRepository(db, queue, DEVICE, sequentialIds('s')),
      awards: new AwardRepository(db, queue, DEVICE, sequentialIds('a')),
      registry: createProductionRegistry(),
    };
  });

  const open = (url = `/round/${ROUND}/gps`) => renderRouter(routes, { initialUrl: url });
  type View_ = Awaited<ReturnType<typeof open>>;
  const press = (view: View_, name: string | RegExp) =>
    fireEvent.press(view.getByRole('button', { name }));
  const rows = () =>
    db.all<{ hole_id: string; club: string | null; yards: number | null; counts: number }>(
      'SELECT hole_id, club, ROUND(distance_yards) AS yards, counts FROM shots ORDER BY started_at_ms, id',
    );
  const track = async (view: View_, from: number, to: number, club: string) => {
    await phone.standAt(at(from));
    await press(view, 'Track Shot');
    await view.findByText('YOUR SHOT');
    await phone.standAt(at(to));
    await press(view, `Save as ${club}`);
    await view.findByText(`${club}: ${to - from} yards`);
  };

  /** Both taps land before the screen redraws. */
  const twice = (button: Parameters<typeof fireEvent.press>[0]) =>
    act(async () => {
      await fireEvent.press(button);
      await fireEvent.press(button);
    });

  it('takes two taps a shot, keeps every shot on its hole, and never touches a score', async () => {
    const view = await open();
    await view.findByText('Hole 1');
    await track(view, 0, 237, 'Driver');
    await track(view, 237, 385, '7 Iron');
    expect(view.getByText('1. Driver')).toBeTruthy();
    expect(view.getByText('2. 7 Iron')).toBeTruthy();
    await press(view, 'Go forward to hole 2');
    expect(view.queryByText('1. Driver')).toBeNull();
    await track(view, 500, 640, '8 Iron');
    expect(await rows()).toEqual([
      { hole_id: 'h1', club: 'driver', yards: 237, counts: 1 },
      { hole_id: 'h1', club: '7-iron', yards: 148, counts: 1 },
      { hole_id: 'h2', club: '8-iron', yards: 140, counts: 1 },
    ]);
    expect(await db.all('SELECT id FROM score_events')).toEqual([]);
    // Nothing about where the golfer stood is queued to leave the phone.
    expect(await db.all('SELECT id FROM local_mutations')).toEqual([]);
  });

  it('keeps the starting spot when the app closes on the way to the ball', async () => {
    const view = await open();
    await phone.standAt(at(0));
    await press(view, 'Track Shot');
    await view.findByText('YOUR SHOT');
    await view.unmount();
    const again = await open();
    await phone.standAt(at(201));
    await again.findByText('201 yards');
    await press(again, 'Save as 4 Hybrid');
    await again.findByText('4 Hybrid: 201 yards');
  });

  it('waits for a distance it can stand behind before offering clubs', async () => {
    const view = await open();
    await phone.standAt(at(0), 18);
    expect(view.getByRole('button', { name: 'Track Shot' })).toBeDisabled();
    await phone.standAt(at(0));
    await press(view, 'Track Shot');
    await view.findByText(/Go to your ball/);
    await phone.standAt(at(150), 40);
    expect(view.getByText(/Waiting for a better GPS signal/)).toBeTruthy();
    await phone.standAt(at(150), 4, 20_000);
    expect(view.getByText(/Waiting for your position/)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Save as Driver' })).toBeNull();
    await phone.standAt(at(150));
    expect(view.getByRole('button', { name: 'Save as Driver' })).toBeTruthy();
  });

  it('never moves a shot to another hole', async () => {
    const view = await open();
    await phone.standAt(at(0));
    await press(view, 'Track Shot');
    await view.findByText('YOUR SHOT');
    await press(view, 'Go forward to hole 2');
    await phone.standAt(at(200));
    expect(view.getByText('You started a shot on hole 1')).toBeTruthy();
    expect(view.queryByRole('button', { name: /^Save as/ })).toBeNull();
    expect(view.queryByRole('button', { name: 'Track Shot' })).toBeNull();
    await press(view, 'Back to Hole 1');
    await press(view, 'Save as Driver');
    await view.findByText('Driver: 200 yards');
    expect((await rows())[0]!.hole_id).toBe('h1');
  });

  it('undoes a wrong club back to the ball, and a cancelled shot back to its start', async () => {
    const view = await open();
    await phone.standAt(at(0));
    await press(view, 'Track Shot');
    await view.findByText('YOUR SHOT');
    await phone.standAt(at(160));
    await press(view, 'Save as 5 Iron');
    await view.findByText('5 Iron: 160 yards');
    await press(view, 'Undo');
    await view.findByText('160 yards');
    await press(view, 'Save as 6 Iron');
    await view.findByText('6 Iron: 160 yards');
    expect(await rows()).toHaveLength(1);
    await press(view, 'Track Shot');
    await view.findByText('YOUR SHOT');
    await press(view, 'Cancel Shot');
    await view.findByText('Shot cancelled');
    expect(await rows()).toHaveLength(1);
    await press(view, 'Undo');
    await view.findByText('YOUR SHOT');
  });

  it('saves once for a double tap', async () => {
    const view = await open();
    await phone.standAt(at(0));
    const start = view.getByRole('button', { name: 'Track Shot' });
    await twice(start);
    await view.findByText('YOUR SHOT');
    await phone.standAt(at(180));
    const club = view.getByRole('button', { name: 'Save as 5 Wood' });
    await twice(club);
    await view.findByText('5 Wood: 180 yards');
    expect(await rows()).toHaveLength(1);
    expect(view.queryByText(/Couldn't save/)).toBeNull();
  });

  it('corrects, leaves out and deletes a saved shot', async () => {
    const view = await open();
    await view.findByText('Hole 1');
    await track(view, 0, 60, '7 Iron');
    await press(view, '1. 7 Iron, 60 yards. Change');
    await press(view, 'Change to Sand Wedge');
    await view.findByText('Now Sand Wedge');
    await press(view, '1. Sand Wedge, 60 yards. Change');
    await press(view, 'Mishit or Penalty: Leave Out');
    await view.findByText('Left out of club distances');
    expect(await rows()).toEqual([{ hole_id: 'h1', club: 'sand-wedge', yards: 60, counts: 0 }]);
    await press(view, /^1\. Sand Wedge/);
    await press(view, 'Delete Shot');
    await view.findByText('Sand Wedge shot deleted');
    expect(await rows()).toEqual([]);
    await press(view, 'Undo');
    await view.findByText('1. Sand Wedge');
    expect((await rows())[0]!.counts).toBe(0);
  });

  it('says when a shot was not saved, and keeps it in play', async () => {
    const view = await open();
    await phone.standAt(at(0));
    await press(view, 'Track Shot');
    await view.findByText('YOUR SHOT');
    await phone.standAt(at(150));
    jest.spyOn(shots, 'save').mockRejectedValueOnce(new Error('disk full'));
    await press(view, 'Save as Driver');
    await view.findByText("Couldn't save that. Please try again.");
    await press(view, 'Save as Driver');
    await view.findByText('Driver: 150 yards');
  });

  it.each([
    ['someone who is not playing', `UPDATE round_players SET user_id = 'other' WHERE id = 'p-jp'`],
    ['a finished round', `UPDATE rounds SET status = 'COMPLETE'`],
  ])('is not offered to %s', async (_who, sql) => {
    await db.run(sql);
    const view = await open();
    await phone.standAt(at(0));
    expect(view.getByText(/GPS is good/)).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Track Shot' })).toBeNull();
    expect(view.getByRole('button', { name: 'Enter Score' })).toBeTruthy();
  });

  it('works out typical distances in My Bag, and remembers which clubs are carried', async () => {
    const view = await open();
    await view.findByText('Hole 1');
    for (const yards of [150, 152, 148, 155, 30]) await track(view, 0, yards, '7 Iron');
    await view.unmount();
    const bag = await open('/my-bag');
    await press(bag, '7 Iron, typically 150 yards, 5 shots, 30 to 155 yd');
    await press(bag, /^Test Course, hole 1, 30 yards/);
    await press(bag, 'Mishit or Penalty: Leave Out');
    await bag.findByRole('button', { name: /^7 Iron, 4 shots, 148 to 155 yd/ });
    await press(bag, 'Choose My Clubs');
    await fireEvent.press(bag.getByRole('checkbox', { name: '3 Iron' }));
    await bag.findByText('3 Iron added');
    await waitFor(async () => expect(await shots.bag(USER)).toContain('3-iron'));
    await press(bag, 'Undo');
    await waitFor(async () => expect(await shots.bag(USER)).not.toContain('3-iron'));
  });
});
