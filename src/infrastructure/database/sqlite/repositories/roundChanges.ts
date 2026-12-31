import { canScorePlayer } from '@/domains/scoring/access';
import { findAward } from '@/domains/scoring/awards';
import type { RoundChange } from '@/domains/scoring/changes';
import type { RoundContext } from '@/games/core/types';
import type { RoundId, UserId } from '@/types/ids';
import type { SqlDatabase } from '../types';
import type { AwardRepository } from './awardRepository';
import { loadFactionRole, loadRoundContext } from './roundContextLoader';
import { InvalidScoreError, type ScoreRepository } from './scoreRepository';

/** Something was scored after the golfer saw the preview, so they need to look again. */
export class ChangedSinceError extends Error {
  constructor() {
    super('These scores changed after they were shown.');
    this.name = 'ChangedSinceError';
  }
}

export interface SaveChangesInput {
  roundId: RoundId;
  userId: UserId;
  changes: readonly RoundChange[];
  /** False for undo, which puts back what was there whatever came between. */
  checkUnchanged?: boolean;
}

/**
 * Saves several changes in one transaction: all of them, or none. Who may score is checked
 * again here from the saved round, so no caller can skip it. Returns the round as saved.
 */
export function saveRoundChanges(
  { db, scores, awards }: { db: SqlDatabase; scores: ScoreRepository; awards: AwardRepository },
  { roundId, userId, changes, checkUnchanged = true }: SaveChangesInput,
): Promise<RoundContext> {
  return db.transaction(async (tx) => {
    const before = await loadRoundContext(tx, roundId);
    if (!before) throw new InvalidScoreError('This round is not on this phone.');
    const factionRole = await loadFactionRole(tx, before.round.factionId, userId);
    const scorer = { userId, factionRole };
    const active = before.players.filter((p) => p.status === 'ACTIVE');

    for (const change of changes) {
      const { key } = change;
      const affected =
        change.kind === 'score'
          ? active.filter((p) => p.id === change.key.roundPlayerId)
          : active.filter((p) => p.scoringGroupId === change.key.scoringGroupId);
      const allowed =
        affected.length > 0 &&
        affected.every((p) => canScorePlayer(before.round, before.players, scorer, p)) &&
        before.holes.some((h) => h.id === key.holeId);
      if (!allowed) throw new InvalidScoreError('You may not enter this score.');

      const now =
        change.kind === 'score'
          ? before.scores.find(
              (s) => s.roundPlayerId === change.key.roundPlayerId && s.holeId === change.key.holeId,
            )
          : findAward(before.awards, change.key);
      if (checkUnchanged && (now?.id !== change.was?.id || now?.version !== change.was?.version))
        throw new ChangedSinceError();

      if (change.kind === 'score') {
        const { roundPlayerId, holeId } = change.key;
        if (change.next)
          await scores.recordScoreIn(tx, {
            roundId,
            ...change.key,
            grossScore: change.next.grossScore,
            putts: change.next.putts,
            fairwayResult: change.next.fairwayResult,
            gir: change.next.gir,
            penalties: change.next.penalties,
            updatedBy: userId,
          });
        else await scores.clearScoreIn(tx, roundPlayerId, holeId);
      } else if (change.next) {
        const { roundPlayerId } = change.next;
        await awards.recordAwardIn(tx, {
          ...change.key,
          roundId,
          roundPlayerId,
          updatedBy: userId,
        });
      } else await awards.clearAwardIn(tx, roundId, change.key);
    }
    return (await loadRoundContext(tx, roundId))!;
  });
}
