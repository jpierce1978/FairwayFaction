import { fireEvent, renderRouter } from 'expo-router/testing-library';
import { View } from 'react-native';
import RoundLayout from '@/app/round/[roundId]/_layout';
import GamesRoute from '@/app/round/[roundId]/games';
import SettingsRoute from '@/app/settings';
import { readBuildInfo } from '@/domains/build';
import { puttingBoard } from '@/domains/scoring/putts';
import { createProductionRegistry } from '@/games';
import { BINGO_BANGO_BONGO_KEY, DEFAULT_BINGO_BANGO_BONGO_CONFIG } from '@/games/bingo-bango-bongo';
import { DEFAULT_MODIFIED_STABLEFORD_CONFIG } from '@/games/modified-stableford';
import { DEFAULT_STROKE_PLAY_CONFIG, STROKE_PLAY_KEY } from '@/games/stroke-play';
import { loadRoundContext } from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { asId } from '@/types/ids';
import { DEVICE, USER, migratedDb, sequentialIds } from './helpers/fixtures';
import { playRound } from './helpers/history';

let mockServices: object;
let mockNoGit = false;
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({
    session: { user: { id: '00000000-0000-4000-8000-000000000001' } },
    isDevelopmentMock: true,
  }),
}));
jest.mock('node:child_process', () => ({
  execFileSync: (...args: unknown[]) => {
    if (mockNoGit) throw new Error('spawn git ENOENT');
    return jest.requireActual('node:child_process').execFileSync(...args);
  },
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  ...jest.requireActual('expo-constants'),
  default: {
    ...jest.requireActual('expo-constants').default,
    expoConfig: { version: '0.1.0', extra: { build: { commit: 'abc1234', branch: 'topic' } } },
  },
}));

const Stub = () => <View />;
const open = (initialUrl: string) =>
  renderRouter(
    {
      'round/[roundId]/_layout': RoundLayout,
      'round/[roundId]/score': Stub,
      'round/[roundId]/games': GamesRoute,
      'round/[roundId]/gps': Stub,
      'round/[roundId]/round': Stub,
      settings: SettingsRoute,
    },
    { initialUrl },
  );

describe('the Games tab', () => {
  let db: SqlDatabase;
  const registry = createProductionRegistry();
  const GAMES = [
    { key: STROKE_PLAY_KEY, configuration: DEFAULT_STROKE_PLAY_CONFIG },
    { key: BINGO_BANGO_BONGO_KEY, configuration: DEFAULT_BINGO_BANGO_BONGO_CONFIG },
    { key: 'modified-stableford', configuration: DEFAULT_MODIFIED_STABLEFORD_CONFIG },
  ];
  const play = (games: typeof GAMES | []) =>
    playRound(
      db,
      new RoundRepository(
        db,
        new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') }),
        registry,
        sequentialIds('r'),
      ),
      registry,
      // Course 9 opens par 4, 5: JP and Paul are level, Ann is behind.
      {
        id: 'live',
        day: 1,
        holes: 9,
        cards: { JP: [4, 5], Paul: [4, 5], Ann: [6, 6] },
        games,
        finish: false,
      },
    );
  const putts = (name: string, hole: number, n: number) =>
    db.run('UPDATE score_events SET putts = ? WHERE id = ?', [n, `live-${name}-${hole - 1}`]);

  beforeEach(async () => {
    db = await migratedDb();
    mockServices = { db, registry, deviceId: 'device-1234' };
  });

  it('lists everyone in every active game, with ties, details and putting', async () => {
    await play(GAMES);
    for (const [i, kind] of ['FIRST_ON_GREEN', 'CLOSEST_TO_PIN', 'FIRST_IN_HOLE'].entries())
      await db.run(
        `INSERT INTO hole_awards (id, round_id, hole_id, kind, round_player_id, updated_at, updated_by, device_id)
         VALUES (?, 'live', 'course-9-1', ?, ?, 't', ?, 'd')`,
        [`a${i}`, kind, i === 2 ? 'live-Paul' : 'live-Ann', USER],
      );
    await putts('JP', 1, 1);
    await putts('JP', 2, 2);
    await putts('Ann', 1, 3);

    const view = await open('/round/live/games');
    const pars = (
      await db.all<{ par: number }>('SELECT par FROM holes ORDER BY hole_number')
    ).slice(0, 2);
    const toPar = 9 - pars[0]!.par - pars[1]!.par;
    const label = toPar === 0 ? 'E' : toPar > 0 ? `+${toPar}` : `${toPar}`;
    await view.findByText('STROKE PLAY');
    // Stroke Play, with the shared lead shown as shared.
    expect(view.getByLabelText(`Tied 1. JP, 9 (${label}), Thru 2`)).toBeTruthy();
    expect(view.getByLabelText(`Tied 1. Paul, 9 (${label}), Thru 2`)).toBeTruthy();
    expect(view.getByLabelText(/^3\. Ann, 12 \(\+\d\), Thru 2$/)).toBeTruthy();
    // Bingo Bango Bongo in the same round.
    expect(view.getByText('BINGO BANGO BONGO')).toBeTruthy();
    expect(view.getByLabelText('1. Ann, 2 pts, Thru 1, Bingo 1 • Bango 1 • Bongo 0')).toBeTruthy();
    expect(view.getByLabelText('2. Paul, 1 pt, Thru 1, Bingo 0 • Bango 0 • Bongo 1')).toBeTruthy();
    expect(view.getByLabelText('3. JP, 0 pts, Thru 1, Bingo 0 • Bango 0 • Bongo 0')).toBeTruthy();
    expect(view.getAllByLabelText(/pts.*Gross 9/)).toHaveLength(2);
    // Putting only for those whose putts were entered.
    expect(
      view.getByLabelText(
        '1. JP, 3 putts, 2 holes, 1.5 a hole • One-putts 1 • Three-putts or more 0',
      ),
    ).toBeTruthy();
    expect(
      view.getByLabelText(
        '2. Ann, 3 putts, 1 hole, 3.0 a hole • One-putts 0 • Three-putts or more 1',
      ),
    ).toBeTruthy();
    expect(view.queryByLabelText(/Paul.*putts/)).toBeNull();
  });

  it('shows new scores when the tab is opened again', async () => {
    await play([GAMES[0]!] as typeof GAMES);
    const view = await open('/round/live/games');
    await view.findByText(/^JP, Paul tied for the lead/);
    await fireEvent.press(view.getByRole('button', { name: /Score/ }));
    await db.run(`UPDATE score_events SET gross_score = 3 WHERE id = 'live-Paul-0'`);
    await fireEvent.press(view.getByRole('button', { name: /Games/ }));
    expect(await view.findByText(/^Paul leads \(8/)).toBeTruthy();
    expect(view.getByLabelText(/^2\. JP, 9/)).toBeTruthy();
  });

  it('still shows putting without games, and nothing about putts when none were entered', async () => {
    await play([]);
    const context = (await loadRoundContext(db, asId<'RoundId'>('live')))!;
    expect(puttingBoard(context)).toBeNull();
    await putts('JP', 1, 0);
    await putts('Paul', 1, 0);
    const view = await open('/round/live/games');
    expect(await view.findByText('No games in this round.')).toBeTruthy();
    expect(view.getByLabelText(/^Tied 1\. JP, 0 putts, 1 hole/)).toBeTruthy();
  });
});

describe('build information', () => {
  it('Settings shows the version, commit and branch', async () => {
    mockServices = { deviceId: 'device-1234' };
    const view = await open('/settings');
    for (const row of ['Version: 0.1.0', 'Commit: abc1234', 'Branch: topic'])
      expect(view.getByLabelText(row)).toBeTruthy();
  });

  it('says unknown when nothing was recorded', () => {
    const unknown = { version: 'unknown', commit: 'unknown', branch: 'unknown' };
    expect(readBuildInfo(null)).toEqual(unknown);
    expect(readBuildInfo({ extra: { build: { commit: null } } })).toEqual(unknown);
  });

  it('the app configuration loads with and without git, keeping what app.json says', () => {
    const config = { name: 'X', extra: { kept: 1 } };
    const load = () => jest.requireActual('../app.config.js')({ config });
    expect(load()).toMatchObject({ name: 'X', extra: { kept: 1, build: {} } });
    mockNoGit = true;
    expect(load().extra.build).toEqual({ commit: null, branch: null });
  });
});
