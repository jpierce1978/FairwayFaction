import type { RoundContext } from '@/games/core/types';
import type { HoleId, RoundPlayerId } from '@/types/ids';
import { findAward, type AwardKey } from './awards';
import type { AwardChange, RoundChange, ScoreChange } from './changes';
import { formatPutts } from './putts';

/**
 * Everything a golfer can do to a round's scores, whatever they did it with. A tap and a spoken
 * command both become a RoundAction, and `saveRoundChanges` is the one way to save it, so they
 * share the same rules, checks and undo.
 */
export interface RoundAction {
  changes: readonly RoundChange[];
  /** Said once it is saved: "JP: 4 on hole 6". */
  saved: string;
  /** Said when it was not. */
  failed: string;
  /** Said once it has been taken back. */
  undone: string;
}

type ScoreKey = ScoreChange['key'];

/**
 * A score for one player on one hole. Putts left out stay as they are, unless they no longer
 * fit under the new score.
 */
export function changeScore(
  context: RoundContext,
  key: ScoreKey,
  next: { grossScore: number; putts?: number | null },
): ScoreChange {
  const was = findScore(context, key);
  const kept = was?.putts != null && was.putts < next.grossScore ? was.putts : null;
  const putts = next.putts === undefined ? kept : next.putts;
  return { kind: 'score', key, was, next: { grossScore: next.grossScore, putts } };
}

export function removeScore(context: RoundContext, key: ScoreKey): ScoreChange {
  return { kind: 'score', key, was: findScore(context, key), next: null };
}

/** A null player means nobody earned it. */
export function changeAward(
  context: RoundContext,
  key: AwardKey,
  roundPlayerId: RoundPlayerId | null,
): AwardChange {
  const was = findAward(context.awards, key) ?? null;
  return { kind: 'award', key, was, next: { roundPlayerId } };
}

/** Already saved exactly like this. Entering a disputed score again is a change: it settles it. */
export function changesNothing(change: RoundChange): boolean {
  if (!change.was || !change.next) return !change.was && !change.next;
  if (change.was.syncStatus === 'CONFLICT') return false;
  return change.kind === 'score'
    ? change.was.grossScore === change.next.grossScore && change.was.putts === change.next.putts
    : change.was.roundPlayerId === change.next.roundPlayerId;
}

// --- What a tap does. Null when there is nothing to change. ---

export function enterScore(
  context: RoundContext,
  key: ScoreKey,
  gross: number,
): RoundAction | null {
  const change = changeScore(context, key, { grossScore: gross });
  const { name, hole } = whereIs(context, key);
  return action(change, {
    saved: `${name}: ${gross} on hole ${hole}`,
    failed: `${name}'s ${gross} on hole ${hole} wasn't saved.`,
    undone: scoreUndone(change, name, hole),
  });
}

export function clearScore(context: RoundContext, key: ScoreKey): RoundAction | null {
  const change = removeScore(context, key);
  const { name, hole } = whereIs(context, key);
  return action(change, {
    saved: `${name}: hole ${hole} cleared`,
    failed: `${name}'s score on hole ${hole} wasn't cleared.`,
    undone: scoreUndone(change, name, hole),
  });
}

/** Picking the number already shown removes it. Needs a score that the putts fit under. */
export function pickPutts(
  context: RoundContext,
  key: ScoreKey,
  picked: number,
): RoundAction | null {
  const score = findScore(context, key);
  if (!score || picked >= score.grossScore) return null;
  const putts = score.putts === picked ? null : picked;
  const { name, hole } = whereIs(context, key);
  return action(changeScore(context, key, { grossScore: score.grossScore, putts }), {
    saved:
      putts === null
        ? `${name}: putts removed on hole ${hole}`
        : `${name}: ${formatPutts(putts)} on hole ${hole}`,
    failed: `${name}'s putts on hole ${hole} weren't saved.`,
    undone:
      score.putts === null
        ? `${name}: putts removed on hole ${hole}`
        : `${name}: back to ${formatPutts(score.putts)} on hole ${hole}`,
  });
}

/** Picking the same answer again removes it. */
export function pickAward(
  context: RoundContext,
  key: AwardKey,
  label: string,
  playerId: RoundPlayerId | null,
): RoundAction | null {
  const change = changeAward(context, key, playerId);
  const { was } = change;
  const again = was !== null && was.roundPlayerId === playerId;
  const next = again ? null : change.next;
  const hole = holeNumber(context, key.holeId);
  const say = (award: { roundPlayerId: RoundPlayerId | null } | null) =>
    `${label}: ${award ? playerName(context, award.roundPlayerId, 'nobody') : 'not picked'} on hole ${hole}`;
  return action(
    { ...change, next },
    { saved: say(next), failed: `${label} on hole ${hole} wasn't saved.`, undone: say(was) },
  );
}

function action(change: RoundChange, words: Omit<RoundAction, 'changes'>): RoundAction | null {
  return changesNothing(change) ? null : { changes: [change], ...words };
}

function scoreUndone({ was }: ScoreChange, name: string, hole: number): string {
  return was
    ? `${name}: back to ${was.grossScore} on hole ${hole}`
    : `${name}: hole ${hole} is empty again`;
}

const findScore = (context: RoundContext, key: ScoreKey) =>
  context.scores.find((s) => s.roundPlayerId === key.roundPlayerId && s.holeId === key.holeId) ??
  null;

const playerName = (context: RoundContext, id: RoundPlayerId | null, otherwise: string) =>
  context.players.find((p) => p.id === id)?.displayNameSnapshot ?? otherwise;

const holeNumber = (context: RoundContext, id: HoleId) =>
  context.holes.find((h) => h.id === id)?.holeNumber ?? 0;

const whereIs = (context: RoundContext, key: ScoreKey) => ({
  name: playerName(context, key.roundPlayerId, 'Player'),
  hole: holeNumber(context, key.holeId),
});
