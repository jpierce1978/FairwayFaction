import type { Scorer } from '@/domains/scoring/access';
import { reverseChanges } from '@/domains/scoring/changes';
import { scoringGroups } from '@/domains/scoring/entry';
import { readback } from '@/domains/voice/readback';
import { planScoreCommand } from '@/domains/voice/scorePlan';
import type { RoundContext } from '@/games/core/types';
import { AwardRepository } from '@/infrastructure/database/sqlite/repositories/awardRepository';
import {
  ChangedSinceError,
  saveRoundChanges,
} from '@/infrastructure/database/sqlite/repositories/roundChanges';
import { loadRoundContext } from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { asId, type UserId } from '@/types/ids';
import {
  DEVICE,
  HOLE_1,
  PLAYER_PAUL,
  ROUND,
  USER,
  migratedDb,
  seedRound,
  sequentialIds,
} from './helpers/fixtures';

const POINTS = [
  {
    game: 'Bingo Bango Bongo',
    prompts: [
      { kind: 'FIRST_ON_GREEN' as const, name: 'Bingo', detail: '' },
      { kind: 'CLOSEST_TO_PIN' as const, name: 'Bango', detail: '' },
      { kind: 'FIRST_IN_HOLE' as const, name: 'Bongo', detail: '' },
    ],
  },
];
const STRANGER = asId<'UserId'>('00000000-0000-4000-8000-000000000099') as UserId;

describe('planning and saving a spoken command', () => {
  let db: SqlDatabase;
  let repos: { db: SqlDatabase; scores: ScoreRepository; awards: AwardRepository };
  beforeEach(async () => {
    db = await migratedDb();
    await seedRound(db);
    const queue = new MutationQueue({ deviceId: DEVICE, generateId: sequentialIds('m') });
    repos = {
      db,
      scores: new ScoreRepository(db, queue, DEVICE, sequentialIds('s')),
      awards: new AwardRepository(db, queue, DEVICE, sequentialIds('a')),
    };
  });

  const context = async () => (await loadRoundContext(db, ROUND))!;
  const plan = (text: string, c: RoundContext, userId = USER, awards = POINTS) => {
    const scorer: Scorer = { userId, factionRole: null };
    const group = scoringGroups(c, scorer)[0]!;
    return planScoreCommand(text, { context: c, scorer, group, holeId: HOLE_1, awards });
  };
  const save = (changes: ReturnType<typeof plan>['changes'], userId = USER) =>
    saveRoundChanges(repos, { roundId: ROUND, userId, changes });
  const saved = async () =>
    (await context()).scores.map((s) => [s.roundPlayerId, s.holeId, s.grossScore, s.putts]);
  const queued = async () => (await db.all('SELECT id FROM local_mutations')).length;

  it('shows what would change, then saves all of it with its queued changes', async () => {
    const p = plan('JP birdie with 1 putt, Paul 5, bingo to Paul', await context());
    expect(p.lines.map((l) => `${l.title} ${l.detail}`)).toEqual([
      'JP Hole 1: 3 (Birdie), 1 putt',
      'Paul Hole 1: 5 (Bogey)',
      'Bingo Hole 1: Paul',
    ]);
    expect(p.canSave).toBe(true);
    expect(await saved()).toEqual([]); // looking changes nothing
    const after = await save(p.changes);
    expect(after.awards[0]?.roundPlayerId).toBe(PLAYER_PAUL);
    expect(await saved()).toEqual([
      ['p-jp', 'h1', 3, 1],
      ['p-paul', 'h1', 5, null],
    ]);
    expect(await queued()).toBe(3);
  });

  it('saves the same command only once', async () => {
    const p = plan('JP 4, Paul 5', await context());
    await save(p.changes);
    await expect(save(p.changes)).rejects.toThrow(ChangedSinceError);
    const again = plan('JP 4, Paul 5', await context());
    expect(again.canSave).toBe(false);
    expect(again.lines.map((l) => l.was)).toEqual(['already saved', 'already saved']);
    expect(await queued()).toBe(2);
  });

  it('saves nothing at all when one score changed after the preview', async () => {
    const p = plan('JP 4, Paul 5', await context());
    await repos.scores.recordScore({
      roundId: ROUND,
      roundPlayerId: PLAYER_PAUL,
      holeId: HOLE_1,
      grossScore: 7,
      updatedBy: USER,
    });
    await expect(save(p.changes)).rejects.toThrow(ChangedSinceError);
    expect(await saved()).toEqual([['p-paul', 'h1', 7, null]]);
  });

  it('shows the score a correction replaces, and undoing puts everything back', async () => {
    await save(plan('JP 5 with 2 putts', await context()).changes);
    const p = plan('JP 6, Paul 4, bingo JP', await context());
    expect(p.lines[0]).toMatchObject({
      detail: 'Hole 1: 6 (Double bogey), 2 putts',
      was: 'was 5, 2 putts',
    });
    await save(p.changes);
    await saveRoundChanges(repos, {
      roundId: ROUND,
      userId: USER,
      changes: reverseChanges(p.changes),
      checkUnchanged: false,
    });
    expect(await saved()).toEqual([['p-jp', 'h1', 5, 2]]);
    expect((await context()).awards).toEqual([]);
  });

  it('says the hole once, what is replaced, and what is unclear', async () => {
    await save(plan('JP 5', await context()).changes);
    const c = await context();
    expect(readback(plan('JP 9 with 1 putt, Paul 4, on hole 1', c))).toBe(
      'Hole 1. JP, 9, plus 5 to par, 1 putt, was 5. Paul, 4, Par. Tap Save to keep it.',
    );
    expect(readback(plan('Mike 4', c))).toBe(
      'I don\'t know who "mike" is. Use a name from this round.',
    );
  });

  it('refuses to score for someone else, in the preview and again when saving', async () => {
    await db.run('UPDATE rounds SET created_by = ? WHERE id = ?', [STRANGER, ROUND]);
    const c = await context();
    const p = plan('JP 4, Paul 5', c); // JP is no longer the organizer, and shares no group with Paul
    expect(p.problems).toEqual([
      "You can't enter scores for Paul. Their group or the organizer does.",
    ]);
    expect(p.canSave).toBe(false);
    const asOrganizer = plan('JP 4, Paul 5', c, STRANGER);
    expect(asOrganizer.canSave).toBe(true);
    await expect(save(asOrganizer.changes, USER)).rejects.toThrow('You may not enter this score.');
    expect(await saved()).toEqual([]); // JP's own 4 was not saved either
  });

  it('refuses a finished round', async () => {
    const p = plan('JP 4', await context());
    await db.run("UPDATE rounds SET status = 'COMPLETE' WHERE id = ?", [ROUND]);
    await expect(save(p.changes)).rejects.toThrow('not open for scoring');
    expect(plan('JP 4', await context()).problems).toEqual(['This round is not open for scoring.']);
  });

  it('asks about putts that cannot be right and points nobody is playing for', async () => {
    const c = await context();
    expect(plan('JP 3 with 3 putts', c).problems[0]).toMatch(/Putts must be fewer/);
    expect(plan('JP two putts', c).problems[0]).toMatch(/Say JP's score/);
    expect(plan('JP 44', c).problems[0]).toMatch(/from 1 to 30/);
    expect(plan('bingo JP', c, USER, []).problems.join()).toMatch(/don't|didn't|No game/);
  });
});
