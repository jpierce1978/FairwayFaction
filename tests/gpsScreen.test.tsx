import { AppState, Linking, View } from 'react-native';
import { act, fireEvent, renderRouter, waitFor } from 'expo-router/testing-library';
import RoundLayout from '@/app/round/[roundId]/_layout';
import GpsRoute from '@/app/round/[roundId]/gps';
import ScoreRoute from '@/app/round/[roundId]/score';
import { distanceBetween, type GpsPoint, type LocationFix } from '@/domains/courses/gps';
import { MAPPED_COURSES } from '@/domains/courses/mappedGreens';
import { createProductionRegistry } from '@/games';
import { AwardRepository } from '@/infrastructure/database/sqlite/repositories/awardRepository';
import { CoursePointRepository } from '@/infrastructure/database/sqlite/repositories/coursePointRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import type { LocationAccess } from '@/infrastructure/location/locationService';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { DEVICE, ROUND, migratedDb, seedRound, sequentialIds } from './helpers/fixtures';

let mockServices: unknown;
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-network', () => ({ useNetworkState: () => ({ isConnected: false }) }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));
const mockAuth = { session: { user: { id: '00000000-0000-4000-8000-000000000001' } } };

const Stub = () => <View />;
const routes = {
  index: Stub,
  'round/[roundId]/_layout': RoundLayout,
  'round/[roundId]/score': ScoreRoute,
  'round/[roundId]/games': Stub,
  'round/[roundId]/gps': GpsRoute,
  'round/[roundId]/round': Stub,
};

/** A phone whose position the test moves by hand. */
class FakePhone {
  switchedOn = true;
  granted: LocationAccess = { status: 'granted', precise: true };
  answer: LocationAccess = this.granted;
  asked = 0;
  listeners = new Set<{ onFix: (fix: LocationFix) => void; onError: () => void }>();
  isSwitchedOn = async () => this.switchedOn;
  access = async () => this.granted;
  requestAccess = async () => {
    this.asked += 1;
    this.granted = this.answer;
    return this.answer;
  };
  watch = async (onFix: (fix: LocationFix) => void, onError: () => void) => {
    const listener = { onFix, onError };
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  async standAt(point: GpsPoint, horizontalAccuracyMeters: number | null = 4, ageMs = 0) {
    await waitFor(() => expect(this.listeners.size).toBe(1));
    await act(async () =>
      this.listeners.forEach((l) =>
        l.onFix({ point, horizontalAccuracyMeters, measuredAtMs: Date.now() - ageMs }),
      ),
    );
  }
}

const moore = MAPPED_COURSES.find((c) => c.key === 'moore')!;
const TEE = { latitude: 35.3155, longitude: -97.5075 };

describe('GPS tab', () => {
  let db: SqlDatabase;
  let phone: FakePhone;
  beforeEach(async () => {
    db = await migratedDb();
    await seedRound(db);
    phone = new FakePhone();
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    mockServices = {
      db,
      location: phone,
      coursePoints: new CoursePointRepository(db, sequentialIds('cp')),
      scores: new ScoreRepository(db, queue, DEVICE, sequentialIds('s')),
      awards: new AwardRepository(db, queue, DEVICE, sequentialIds('a')),
      registry: createProductionRegistry(),
    };
  });

  const open = (tab = 'gps') => renderRouter(routes, { initialUrl: `/round/${ROUND}/${tab}` });
  type View_ = Awaited<ReturnType<typeof open>>;
  const press = (view: View_, name: string | RegExp) =>
    fireEvent.press(view.getByRole('button', { name }));

  /** Turns the seeded course into an 18-hole one with this name. */
  async function playEighteen(name: string) {
    await db.run('UPDATE courses SET name = ?, number_of_holes = 18', [name]);
    for (let n = 4; n <= 18; n++)
      await db.run(`INSERT INTO holes (id, course_id, hole_number, par) VALUES (?, 'c1', ?, 4)`, [
        `h${n}`,
        n,
      ]);
  }

  it('asks for location only when the golfer turns GPS on', async () => {
    phone.granted = { status: 'ask', precise: true };
    phone.answer = { status: 'granted', precise: true };
    const view = await open();
    await view.findByText('See your distances');
    expect(phone.asked).toBe(0);
    await press(view, 'Turn On GPS');
    expect(await view.findByText('Finding your position…')).toBeTruthy();
    expect(phone.asked).toBe(1);
  });

  it('explains a refusal, and picks up again after the golfer changes the setting', async () => {
    const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    const listen = jest.spyOn(AppState, 'addEventListener');
    phone.granted = { status: 'denied', precise: true };
    const view = await open();
    await view.findByText('Location is not allowed');
    await press(view, 'Open Settings');
    expect(openSettings).toHaveBeenCalled();
    phone.granted = { status: 'granted', precise: true };
    const changes = listen.mock.calls.filter(([type]) => type === 'change');
    await act(async () => changes.forEach(([, handler]) => handler('active')));
    expect(await view.findByText('Finding your position…')).toBeTruthy();
    // And it stops using the battery in the background.
    await act(async () => changes.forEach(([, handler]) => handler('background')));
    expect(phone.listeners.size).toBe(0);
  });

  it('covers location switched off, a rough area, and GPS failing', async () => {
    phone.switchedOn = false;
    const view = await open();
    await view.findByText('Location is switched off');
    phone.switchedOn = true;
    phone.granted = { status: 'granted', precise: false };
    await press(view, 'Try Again');
    await view.findByText('Your phone is sharing only a rough area');
    await act(async () => phone.listeners.forEach((l) => l.onError()));
    await view.findByText("GPS isn't answering");
    phone.granted = { status: 'granted', precise: true };
    await press(view, 'Try Again');
    await view.findByText('Finding your position…');
  });

  it('marks a green on any course, measures to it, and has it next time', async () => {
    const view = await open();
    await view.findByText('No green points for this hole yet');
    const green = moore.greens[0]!.center;
    await phone.standAt(green);
    await press(view, "Mark Where I'm Standing");
    await press(view, 'Center of green');
    expect(await view.findByText('Center of green marked on hole 1')).toBeTruthy();
    expect(view.getByLabelText('Center of green, 0 yards')).toBeTruthy();
    expect(view.getByLabelText('Front of green, no distance')).toBeTruthy();
    await phone.standAt(TEE);
    const yards = Math.round(distanceBetween(TEE, green));
    expect(view.getByLabelText(`Center of green, ${yards} yards`)).toBeTruthy();
    // Nothing about where the golfer stood is queued to leave the phone.
    expect(await db.all('SELECT id FROM local_mutations')).toEqual([]);
    await view.unmount();
    const again = await open();
    await phone.standAt(TEE);
    expect(await again.findByLabelText(`Center of green, ${yards} yards`)).toBeTruthy();
  });

  it('replaces, removes and undoes marks', async () => {
    const view = await open();
    await phone.standAt(moore.greens[0]!.front);
    for (const point of [moore.greens[0]!.front, moore.greens[0]!.back]) {
      await phone.standAt(point);
      await press(view, "Mark Where I'm Standing");
      await press(view, 'Center of green');
      await view.findByLabelText('Center of green, 0 yards');
    }
    expect(await db.all('SELECT id FROM course_points')).toHaveLength(1);
    await press(view, 'Undo');
    await waitFor(() => expect(view.queryByLabelText('Center of green, 0 yards')).toBeNull());
    await phone.standAt(moore.greens[0]!.front);
    await view.findByLabelText('Center of green, 0 yards');
    await press(view, "Mark Where I'm Standing");
    await press(view, 'Remove Center of green');
    await view.findByText('No green points for this hole yet');
    await press(view, 'Undo');
    await view.findByLabelText('Center of green, 0 yards');
  });

  it('will not mark from a poor position, and hides distances when it is weak or old', async () => {
    await playEighteen('Moore');
    const view = await open();
    await phone.standAt(TEE, 18);
    await view.findByText('Distances are approximate (within 20 yards)');
    await press(view, "Mark Where I'm Standing");
    expect(view.getByRole('button', { name: 'Bunker' })).toBeDisabled();
    await phone.standAt(TEE, 60);
    expect(view.getByText(/GPS signal is too weak/)).toBeTruthy();
    expect(view.getByLabelText('Center of green, no distance')).toBeTruthy();
    await phone.standAt(TEE, 4, 20_000);
    expect(view.getByText(/Position is out of date/)).toBeTruthy();
    expect(view.getByLabelText('Center of green, no distance')).toBeTruthy();
  });

  it('says when a mark was not saved', async () => {
    const view = await open();
    await phone.standAt(TEE);
    await db.exec('ALTER TABLE course_points RENAME TO broken');
    await press(view, "Mark Where I'm Standing");
    await press(view, 'Water');
    expect(await view.findByText("Couldn't save that. Please try again.")).toBeTruthy();
    expect(view.queryByText(/marked on hole/)).toBeNull();
  });

  it('walks all 18 holes at Moore offline, one tap per hole', async () => {
    await playEighteen('Moore Golf & Athletic Club');
    const view = await open();
    for (const [i, green] of moore.greens.entries()) {
      await view.findByText(`Hole ${i + 1}`);
      await phone.standAt(green.front);
      const center = Math.round(distanceBetween(green.front, green.center));
      expect(view.getByLabelText('Front of green, 0 yards')).toBeTruthy();
      expect(view.getByLabelText(`Center of green, ${center} yards`)).toBeTruthy();
      await press(view, `Go forward to hole ${i === 17 ? 1 : i + 2}`);
    }
    await view.findByText('Hole 1');
    expect(view.getByText(/OpenStreetMap contributors/)).toBeTruthy();
  });

  it('never shows a guessed par as fact', async () => {
    await db.run('UPDATE holes SET par_is_guess = 1');
    const view = await open();
    expect(await view.findByText('Par not set')).toBeTruthy();
    expect(view.queryByText('Par 4')).toBeNull();
  });

  it('offers mapped greens to a course typed in under another name, and can stop using them', async () => {
    await playEighteen('My home course');
    const view = await open();
    await phone.standAt(moore.greens[0]!.front);
    await view.findByText('Are you at Moore Golf & Athletic Club?');
    await press(view, 'Use Mapped Greens');
    await view.findByLabelText('Front of green, 0 yards');
    await press(view, "Mark Where I'm Standing");
    await press(view, 'Stop Using Mapped Greens');
    await view.findByText('Are you at Moore Golf & Athletic Club?');
  });

  it('stays on the same hole as Score, both ways, and stops when the tab is left', async () => {
    const view = await open('score');
    await view.findByText('JP');
    await press(view, 'Go forward to hole 2');
    await fireEvent.press(view.getByRole('button', { name: /^GPS/ }));
    await phone.standAt(TEE);
    await press(view, 'Go forward to hole 3');
    await press(view, 'Enter Score');
    expect(view).toHavePathname(`/round/${ROUND}/score`);
    expect(await view.findByRole('button', { name: /^Hole 3, Par 5/ })).toBeTruthy();
    expect(phone.listeners.size).toBe(0);
  });
});
