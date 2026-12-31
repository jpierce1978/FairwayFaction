import type { HoleId, RoundPlayerId } from '@/types/ids';
import type { AwardKey, HoleAward } from './awards';
import type { ScoreEvent } from './types';

/**
 * Several score and award changes that are saved together or not at all. Each one carries what
 * the golfer saw it replacing, so a change made since then is noticed instead of overwritten.
 */
export type ScoreDraft = Pick<ScoreEvent, 'grossScore' | 'putts'> &
  Partial<Pick<ScoreEvent, 'fairwayResult' | 'gir' | 'penalties'>>;

export interface ScoreChange {
  kind: 'score';
  key: { roundPlayerId: RoundPlayerId; holeId: HoleId };
  was: ScoreEvent | null;
  /** Null clears the score. */
  next: ScoreDraft | null;
}

export interface AwardChange {
  kind: 'award';
  key: AwardKey;
  was: HoleAward | null;
  /** Null means not picked; a null player means nobody. */
  next: Pick<HoleAward, 'roundPlayerId'> | null;
}

export type RoundChange = ScoreChange | AwardChange;

/** Puts back what the changes replaced, last one first. */
export function reverseChanges(changes: readonly RoundChange[]): RoundChange[] {
  return changes
    .map((c): RoundChange =>
      c.kind === 'score' ? { ...c, was: null, next: c.was } : { ...c, was: null, next: c.was },
    )
    .reverse();
}
