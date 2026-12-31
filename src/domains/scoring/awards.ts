import type { IsoTimestamp } from '@/types/common';
import type {
  DeviceId,
  HoleAwardId,
  HoleId,
  RoundId,
  RoundPlayerId,
  ScoringGroupId,
  UserId,
} from '@/types/ids';
import type { ScoreSyncStatus } from './types';

/** Things that happen on a hole that strokes cannot tell you. Facts of the round, not of one game. */
export const AWARD_KINDS = ['FIRST_ON_GREEN', 'CLOSEST_TO_PIN', 'FIRST_IN_HOLE'] as const;
export type AwardKind = (typeof AWARD_KINDS)[number];

/** Which award: one of each kind per hole for every group playing together. */
export interface AwardKey {
  holeId: HoleId;
  /** Null for players who were not put in a group. */
  scoringGroupId: ScoringGroupId | null;
  kind: AwardKind;
}

/** Who earned an award. Not recorded yet is no row at all, which is never the same as nobody. */
export interface HoleAward extends AwardKey {
  id: HoleAwardId;
  roundId: RoundId;
  /** Null when the group agreed that nobody earned it, e.g. a tie. */
  roundPlayerId: RoundPlayerId | null;
  updatedAt: IsoTimestamp;
  updatedBy: UserId;
  deviceId: DeviceId;
  version: number;
  /** Local-only bookkeeping, as on ScoreEvent. */
  syncStatus: ScoreSyncStatus;
}

/** How a game asks for an award while scoring, in its own words. */
export interface AwardPrompt {
  kind: AwardKind;
  /** "Bingo" */
  name: string;
  /** "First on the green" */
  detail: string;
}

export function findAward(awards: readonly HoleAward[], key: AwardKey): HoleAward | undefined {
  return awards.find(
    (a) =>
      a.holeId === key.holeId && a.scoringGroupId === key.scoringGroupId && a.kind === key.kind,
  );
}
