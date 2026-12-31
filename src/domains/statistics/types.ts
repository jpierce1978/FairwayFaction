import type { IsoTimestamp } from '@/types/common';
import type { GameWinnerType } from '@/domains/games/types';
import type { FactionId, RoundId } from '@/types/ids';

/** How many holes of one par were played in one number of strokes on a single card. */
export interface HoleTally {
  /** Null when nobody set the hole's par: the strokes count, but not against par. */
  par: number | null;
  strokes: number;
  count: number;
}

/** How many holes took one number of putts on a single card. */
export interface PuttTally {
  putts: number;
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
  /** Only holes where putts were entered. */
  putts: PuttTally[];
}

/** One decided competition. A tie or an undecided game has none. */
export interface StatResult {
  gameKey: string;
  winnerType: GameWinnerType;
  winnerId: string;
  /** Set when only some of the round was in it, e.g. one group. Null means everyone. */
  entrantIds: string[] | null;
}

/** What statistics read from one finished round. Always derived from scores and saved results. */
export interface StatRound {
  id: RoundId;
  /** The group it counted for, if any. */
  factionId: FactionId | null;
  courseName: string;
  courseHoles: number;
  playedAt: IsoTimestamp;
  players: StatPlayer[];
  results: StatResult[];
}
