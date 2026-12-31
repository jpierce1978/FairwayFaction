import { buildRoundCheck, openMessages } from '@/domains/rounds/finish';
import { AWARD_KINDS } from '@/domains/scoring/awards';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { SyncService } from '@/infrastructure/sync/syncService';
import { CLEAR, pretendCloud, type Weather } from './helpers/cloud';
import { USER } from './helpers/fixtures';
import { PARS } from './helpers/scoring';
import {
  makeCourse,
  NAMES,
  openPhone,
  registry,
  seeded,
  setUp,
  startRound,
} from './helpers/simulation';

const CONDITIONS: [string, { offline: number; weather: Weather }][] = [
  ['no signal until the clubhouse', { offline: 1, weather: CLEAR }],
  ['signal on some holes', { offline: 0.5, weather: CLEAR }],
  ['one bar: requests fail', { offline: 0.2, weather: { dropped: 0.6, answerLost: 0, retry: 0 } }],
  ['answers get lost', { offline: 0.2, weather: { dropped: 0, answerLost: 0.6, retry: 0 } }],
  [
    'some changes have to be resent',
    { offline: 0, weather: { dropped: 0, answerLost: 0, retry: 0.3 } },
  ],
  ['everything at once', { offline: 0.3, weather: { dropped: 0.3, answerLost: 0.3, retry: 0.3 } }],
];

describe('sending a round to the cloud', () => {
  it.each(CONDITIONS)('%s: the cloud ends up exactly like the phone', async (_, condition) => {
    for (const seed of [1, 2, 3]) {
      const random = seeded(seed);
      const phone = await openPhone();
      const { db, queue } = phone;
      const cloud = pretendCloud(random);
      let online = false;
      const sync = new SyncService({
        db,
        queue,
        transport: cloud.transport,
        connectivity: { isOnline: async () => online },
        batchSize: 10,
      });
      cloud.setWeather(condition.weather);
      const course = await makeCourse(phone, PARS);
      const games = ['stroke-play/overall', 'bingo-bango-bongo/standard'];
      const round = await startRound(phone, setUp(course, NAMES.slice(0, 5), games));
      const { round: r, players } = round.context;

      // The app is closed after a request arrived and before its answer; then it is opened again.
      const closeWhileSending = async () => {
        cloud.receive(await queue.claimBatch(db, 10));
        await queue.releaseStuck(db);
      };
      const step = async () => {
        online = !random.chance(condition.offline);
        if (online && random.chance(0.05)) return closeWhileSending();
        await sync.sync();
      };
      await step();
      for (const hole of course.holes) {
        for (const player of players) {
          const input = {
            roundId: r.id,
            roundPlayerId: player.id,
            holeId: hole.id,
            updatedBy: USER,
          };
          const taps = 1 + random.below(3);
          for (let i = 0; i < taps; i++) {
            await phone.scores.recordScore({ ...input, grossScore: 1 + random.below(9) });
            if (random.chance(0.2)) await step();
            else if (random.chance(0.05)) await closeWhileSending();
          }
          if (random.chance(0.15)) {
            await phone.scores.clearScore(player.id, hole.id);
            if (random.chance(0.5)) await phone.scores.recordScore({ ...input, grossScore: 5 });
          }
        }
        const [first] = players;
        for (const kind of AWARD_KINDS)
          await phone.awards.recordAward({
            roundId: r.id,
            holeId: hole.id,
            kind,
            scoringGroupId: first!.scoringGroupId,
            roundPlayerId: random.chance(0.1) ? null : first!.id,
            updatedBy: USER,
          });
        await step();
      }
      const finish = async () => {
        const context = (await loadRoundContext(db, r.id))!;
        const check = buildRoundCheck(registry, context, await loadGameInstances(db, r.id));
        await phone.rounds.finishRound(r.id, USER, openMessages(check));
      };
      await finish();
      await step();
      await phone.rounds.reopenRound(r.id, USER);
      await step();
      await finish();

      // Back at the clubhouse, on good Wi-Fi.
      cloud.setWeather(CLEAR);
      online = true;
      await sync.sync();

      const counts = await queue.countByStatus(db);
      expect({ seed, ...counts }).toMatchObject({
        seed,
        PENDING: 0,
        SYNCING: 0,
        FAILED: 0,
        CONFLICT: 0,
      });
      const context = (await loadRoundContext(db, r.id))!;
      const withoutLocal = <T extends { syncStatus: unknown }>({ syncStatus: _, ...row }: T) => row;
      const byId = (rows: readonly { id: string }[]) =>
        Object.fromEntries(rows.map((row) => [row.id, row]));
      expect({ seed, ...cloud.of('score_event') }).toEqual({
        seed,
        ...byId(context.scores.map(withoutLocal)),
      });
      expect(cloud.of('hole_award')).toEqual(byId(context.awards.map(withoutLocal)));
      expect(cloud.of('round')).toEqual({ [r.id]: context.round });
      expect(cloud.of('round_player')).toEqual(byId(context.players));
      expect(Object.keys(cloud.of('game_result')).sort()).toEqual(
        (await db.all<{ id: string }>('SELECT id FROM game_results ORDER BY id')).map((g) => g.id),
      );
    }
  });
});
