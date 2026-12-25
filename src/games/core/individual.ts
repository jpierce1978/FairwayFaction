import type { Hole } from '@/domains/courses/types';
import type { ValidationIssue } from '@/types/validation';
import {
  competitionCompletion,
  missingScoreIssues,
  scoreCompetition,
  scoreLookup,
  SEGMENTS,
  type CompetitionConfig,
  type CompetitionState,
  type HoleValue,
  type ScoringStyle,
} from './competitions';
import type { CompletionValidation, RoundContext } from './types';

export interface IndividualState {
  competitions: CompetitionState[];
}

/** Withdrawn players are not ranked. */
const entrantsOf = (context: RoundContext) => context.players.filter((p) => p.status === 'ACTIVE');

/** Scores every chosen segment as player against player. */
export function scoreIndividuals(
  context: RoundContext,
  config: CompetitionConfig,
  style: ScoringStyle,
  valueOf: (gross: number, hole: Hole) => HoleValue,
): IndividualState {
  const scoreOf = scoreLookup(context);
  const entrants = entrantsOf(context).map((player) => ({
    id: player.id,
    name: player.displayNameSnapshot,
    onHole: (hole: Hole) => {
      const gross = scoreOf(player.id, hole.id);
      return gross === undefined ? null : valueOf(gross, hole);
    },
  }));
  return {
    competitions: SEGMENTS.filter((s) => config.segments.includes(s)).map((segment) =>
      scoreCompetition(context, { segment, entrants }, config.tiebreak, style),
    ),
  };
}

export function individualCompletion(
  context: RoundContext,
  config: CompetitionConfig,
  state: IndividualState,
): CompletionValidation {
  const players = entrantsOf(context);
  const issues: ValidationIssue[] =
    players.length === 0
      ? [{ code: 'NO_PLAYERS', message: 'No active players in this game.' }]
      : missingScoreIssues(context, players, config.segments);
  return competitionCompletion(state.competitions, issues);
}
