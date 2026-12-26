import type { IsoTimestamp } from '@/types/common';
import type { GameWinnerType } from '@/domains/games/types';
import type { RoundId } from '@/types/ids';

/** How many holes of one par were played in one number of strokes on a single card. */
export interface HoleTally {
  par: number;
  strokes: number;
  count: number;
}

export interface StatPlayer {
  roundPlayerId: string;
  /** The user or guest id: the same golfer in every round. Never matched by name. */
  personId: string;
  name: string;
  teamId: string | null;
  withdrawn: boolean;
  /** Empty when no score was entered. */
  holes: HoleTally[];
}

/** One decided competition. A tie or an undecided game has none. */
export interface StatResult {
  gameKey: string;
  winnerType: GameWinnerType;
  winnerId: string;
}

/** What statistics read from one finished round. Always derived from scores and saved results. */
export interface StatRound {
  id: RoundId;
  courseName: string;
  courseHoles: number;
  playedAt: IsoTimestamp;
  players: StatPlayer[];
  results: StatResult[];
}
