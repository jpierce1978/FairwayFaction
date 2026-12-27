import {
  competitionCompletion,
  missingScoreIssues,
  scoreCompetition,
  scoreLookup,
  SEGMENTS,
} from './competitions.js';
const entrantsOf = (context) => context.players.filter((p) => p.status === 'ACTIVE');
export function scoreIndividuals(context, config, style, valueOf) {
  const scoreOf = scoreLookup(context);
  const entrants = entrantsOf(context).map((player) => ({
    id: player.id,
    name: player.displayNameSnapshot,
    onHole: (hole) => {
      const gross = scoreOf(player.id, hole.id);
      return gross === undefined ? null : valueOf(gross, hole);
    },
  }));
  return {
    competitions: SEGMENTS.filter((s) => config.segments.includes(s)).map((segment) =>
      scoreCompetition(
        context,
        {
          segment,
          entrants,
        },
        config.tiebreak,
        style,
      ),
    ),
  };
}
export function individualCompletion(context, config, state) {
  const players = entrantsOf(context);
  const issues =
    players.length === 0
      ? [
          {
            code: 'NO_PLAYERS',
            message: 'No active players in this game.',
          },
        ]
      : missingScoreIssues(context, players, config.segments);
  return competitionCompletion(state.competitions, issues);
}
