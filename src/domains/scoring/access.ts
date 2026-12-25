import type { FactionRole } from '@/domains/factions/types';
import { can, resolveCapabilities } from '@/domains/permissions';
import type { Round, RoundPlayer } from '@/domains/rounds/types';
import type { UserId } from '@/types/ids';

/** Who is asking to score. factionRole is null when they are not an active member of the round's faction. */
export interface Scorer {
  userId: UserId;
  factionRole: FactionRole | null;
}

/**
 * Whether the scorer may enter or correct this player's scores. Mirrors `can_score_player`
 * in the Supabase RLS policies: round managers score anyone, players score themselves,
 * and members of a scoring group score that group.
 */
export function canScorePlayer(
  round: Round,
  players: readonly RoundPlayer[],
  scorer: Scorer,
  player: RoundPlayer,
): boolean {
  const me = players.find((p) => p.userId === scorer.userId);
  const caps = resolveCapabilities({
    factionRole: scorer.factionRole,
    isRoundCreator: round.createdBy === scorer.userId,
    isRoundParticipant: me !== undefined,
    isInScoringGroup:
      me !== undefined &&
      player.scoringGroupId !== null &&
      me.scoringGroupId === player.scoringGroupId,
  });
  return (
    can(caps, 'score.correct_any') ||
    can(caps, 'round.score_group') ||
    (player.userId === scorer.userId && can(caps, 'round.score_self'))
  );
}

/** Scores are entered while a round is being played or checked; otherwise they are view only. */
export function isRoundOpenForScoring(round: Pick<Round, 'status'>): boolean {
  return round.status === 'ACTIVE' || round.status === 'FINALIZING';
}
