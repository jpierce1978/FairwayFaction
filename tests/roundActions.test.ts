import type { Buckets, RoundSetup } from '@/domains/rounds/setup';
import { buildRound, emptySetup, guestPlayer, memberPlayer } from '@/domains/rounds/setup';
import { buildRoundCheck, openMessages } from '@/domains/rounds/finish';
import {
  clearScore,
  enterScore,
  pickAward,
  pickPutts,
  type RoundAction,
} from '@/domains/scoring/actions';
import { reverseChanges } from '@/domains/scoring/changes';
import { AWARD_KINDS } from '@/domains/scoring/awards';
import { scoringGroups } from '@/domains/scoring/entry';
import { awardsNeeded } from '@/domains/games/status';
import { commandAction, planScoreCommand } from '@/domains/voice/scorePlan';
import { createDevelopmentRegistry } from '@/games';
import { calculateGames } from '@/games/core/engine';
import type { RoundContext } from '@/games/core/types';
import { playableGames } from '@/games/options';
import { AwardRepository } from '@/infrastructure/database/sqlite/repositories/awardRepository';
import { CourseRepository } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { saveRoundChanges } from '@/infrastructure/database/sqlite/repositories/roundChanges';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { RoundId } from '@/types/ids';
import { DEVICE, USER, migratedDb, sequentialIds } from './helpers/fixtures';
import { PARS } from './helpers/scoring';

const registry = createDevelopmentRegistry();
const NAMES = [
  'Paul',
  'Leah',
  'Enrique',
  'Sam',
  'Dana',
  'Omar',
  'Kim',
  'Victor',
  'Grace',
  'Bill',
  'Tess',
];

/** A real saved round, set up the way Start Round does it. */
async function startRound(playerCount: number, games: string[], holes: 9 | 18 = 18) {
  const db = await migratedDb();
  const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
  const rounds = new RoundRepository(db, queue, registry, sequentialIds('r'));
  const repos = {
    db,
    scores: new ScoreRepository(db, queue, DEVICE, sequentialIds('s')),
    awards: new AwardRepository(db, queue, DEVICE, sequentialIds('a')),
  };
  const course = await new CourseRepository(db, queue, sequentialIds('c')).create({
    name: 'Test Links',
    numberOfHoles: holes,
    pars: PARS.slice(0, holes),
    timezone: 'UTC',
    createdBy: USER,
  });
  const guests = NAMES.slice(0, playerCount - 1).map((name) => guestPlayer(`g-${name}`, name));
  const me = memberPlayer(USER, 'JP', null);
  const setup: RoundSetup = {
    ...emptySetup(me),
    players: [me, ...guests],
    games: playableGames(registry)
      .filter((g) => games.includes(g.module.key))
      .map((g) => ({ key: g.module.key, optionId: g.options[0].id })),
    teams: null as Buckets | null,
  };
  const id = await rounds.startRound(
    buildRound(
      { ...setup, course },
      { registry, userId: USER, generateId: sequentialIds('n'), now: '2026-12-31T12:00:00.000Z' },
    ),
  );
  let context = (await loadRoundContext(db, id))!;
  const run = async (action: RoundAction | null) => {
    if (action)
      context = await saveRoundChanges(repos, {
        roundId: id,
        userId: USER,
        changes: action.changes,
      });
    return action;
  };
  return {
    db,
    id,
    rounds,
    repos,
    run,
    now: () => context,
    instances: await loadGameInstances(db, id),
  };
}
type TestRound = Awaited<ReturnType<typeof startRound>>;

/** Repeatable scores that differ by player and hole, between birdie and triple. */
const strokes = (player: number, hole: number) => PARS[hole]! - 1 + ((player * 7 + hole * 5) % 5);
const putts = (player: number, hole: number) =>
  Math.min((player * 3 + hole) % 4, strokes(player, hole) - 1);

const facts = (c: RoundContext) => ({
  scores: c.scores.map((s) => [s.roundPlayerId, s.holeId, s.grossScore, s.putts]).sort(),
  awards: c.awards.map((a) => [a.holeId, a.scoringGroupId, a.kind, a.roundPlayerId]).sort(),
});
const standings = (r: TestRound) =>
  calculateGames(registry, r.now(), r.instances).map((o) => [o.status, o.summary, o.results]);

async function playByTapping(r: TestRound, withPoints: boolean) {
  const { holes } = r.now();
  for (const [h, hole] of holes.entries()) {
    for (const [p, player] of r.now().players.entries()) {
      const key = { roundPlayerId: player.id, holeId: hole.id };
      await r.run(enterScore(r.now(), key, strokes(p, h)));
      await r.run(pickPutts(r.now(), key, putts(p, h)));
    }
    if (!withPoints) continue;
    for (const group of scoringGroups(r.now(), { userId: USER, factionRole: null }))
      for (const [k, kind] of AWARD_KINDS.entries()) {
        const winner = group.players[(h + k) % group.players.length]!;
        const key = { holeId: hole.id, scoringGroupId: winner.scoringGroupId, kind };
        await r.run(pickAward(r.now(), key, kind, winner.id));
      }
  }
}

/** One sentence per hole for the whole field, always spoken from the first hole. */
async function playBySpeaking(r: TestRound, withPoints: boolean) {
  const scorer = { userId: USER, factionRole: null };
  const { holes, players } = r.now();
  for (const [h, hole] of holes.entries()) {
    const groups = scoringGroups(r.now(), scorer);
    for (const group of groups) {
      const words = group.players.map((player) => {
        const p = players.findIndex((x) => x.id === player.id);
        return `${player.displayNameSnapshot} ${strokes(p, h)} with ${putts(p, h)} putts`;
      });
      if (withPoints)
        for (const [k, name] of ['bingo', 'bango', 'bongo'].entries())
          words.push(
            `${name} to ${group.players[(h + k) % group.players.length]!.displayNameSnapshot}`,
          );
      const plan = planScoreCommand(`Hole ${hole.holeNumber}: ${words.join(', ')}`, {
        context: r.now(),
        scorer,
        group,
        holeId: holes[0]!.id,
        awards: awardsNeeded(registry, r.instances),
      });
      expect(plan.problems).toEqual([]);
      await r.run(commandAction(plan));
    }
  }
}

describe('one set of actions behind taps and voice', () => {
  it.each<[number, 9 | 18, string[]]>([
    [1, 18, ['stroke-play']],
    [2, 9, ['stroke-play', 'bingo-bango-bongo']],
    [3, 18, ['modified-stableford', 'bingo-bango-bongo']],
    [4, 18, ['stroke-play', 'best-ball', 'bingo-bango-bongo']],
    [5, 18, ['stroke-play', 'modified-stableford']],
    [12, 18, ['stroke-play', 'modified-stableford', 'best-ball', 'bingo-bango-bongo']],
  ])(
    '%i golfers, %i holes, %j: a spoken round ends exactly like a tapped one',
    async (n, holes, games) => {
      const withPoints = games.includes('bingo-bango-bongo');
      const tapped = await startRound(n, games, holes);
      const spoken = await startRound(n, games, holes);
      await playByTapping(tapped, withPoints);
      await playBySpeaking(spoken, withPoints);

      expect(spoken.now().scores).toHaveLength(n * holes);
      expect(facts(spoken.now())).toEqual(facts(tapped.now()));
      expect(spoken.instances).toHaveLength(games.length);
      expect(standings(spoken)).toEqual(standings(tapped));

      const check = buildRoundCheck(registry, spoken.now(), spoken.instances);
      expect(check.blocked).toBeFalsy();
      await spoken.rounds.finishRound(spoken.id as RoundId, USER, openMessages(check));
      expect((await loadRoundContext(spoken.db, spoken.id))!.round.status).toBe('COMPLETE');
    },
  );

  it('undoes taps and commands together, back to an empty card', async () => {
    const r = await startRound(2, []);
    const [jp, paul] = r.now().players.map((p) => p.id);
    const holeId = r.now().holes[0]!.id;
    const key = { roundPlayerId: jp!, holeId };
    const scorer = { userId: USER, factionRole: null };
    const history: RoundAction[] = [];
    const states = [facts(r.now())];
    const act = async (a: RoundAction | null) => {
      history.push((await r.run(a))!);
      states.push(facts(r.now()));
    };
    await act(enterScore(r.now(), key, 5));
    await act(pickPutts(r.now(), key, 2));
    await act(
      commandAction(
        planScoreCommand('JP 2, Paul 6 with 3 putts', {
          context: r.now(),
          scorer,
          group: scoringGroups(r.now(), scorer)[0]!,
          holeId,
          awards: [],
        }),
      ),
    );
    await act(clearScore(r.now(), { roundPlayerId: paul!, holeId }));
    expect(history.map((a) => a.undone)).toEqual([
      'JP: hole 1 is empty again',
      'JP: putts removed on hole 1',
      'Those changes were undone',
      'Paul: back to 6 on hole 1',
    ]);
    for (const [i, action] of [...history.entries()].reverse()) {
      await saveRoundChanges(r.repos, {
        roundId: r.id,
        userId: USER,
        changes: reverseChanges(action.changes),
        checkUnchanged: false,
      });
      expect(facts((await loadRoundContext(r.db, r.id))!)).toEqual(states[i]);
    }
  });

  it('has nothing to do for a repeated or impossible tap', async () => {
    const r = await startRound(1, []);
    const key = { roundPlayerId: r.now().players[0]!.id, holeId: r.now().holes[0]!.id };
    expect(clearScore(r.now(), key)).toBeNull();
    expect(pickPutts(r.now(), key, 2)).toBeNull(); // no score yet
    await r.run(enterScore(r.now(), key, 4));
    expect(enterScore(r.now(), key, 4)).toBeNull();
    expect(pickPutts(r.now(), key, 4)).toBeNull(); // as many putts as strokes
  });
});
