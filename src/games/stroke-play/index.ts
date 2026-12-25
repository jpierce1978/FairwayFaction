import {
  competitionConfigIssues,
  competitionResults,
  competitionSummary,
  DEFAULT_COMPETITION_CONFIG,
  STROKES,
  type CompetitionConfig,
} from '@/games/core/competitions';
import {
  individualCompletion,
  scoreIndividuals,
  type IndividualState,
} from '@/games/core/individual';
import type { GameModule, RoundContext } from '@/games/core/types';
import { fromIssues } from '@/types/validation';

/** Lowest gross total wins each chosen segment. */
export type StrokePlayConfig = CompetitionConfig;

export const STROKE_PLAY_KEY = 'stroke-play';
export const DEFAULT_STROKE_PLAY_CONFIG: StrokePlayConfig = DEFAULT_COMPETITION_CONFIG;

const score = (context: RoundContext, config: StrokePlayConfig): IndividualState =>
  scoreIndividuals(context, config, STROKES, (gross, hole) => ({
    value: gross,
    rank: gross - hole.par,
  }));

export const strokePlayModule: GameModule<StrokePlayConfig, IndividualState> = {
  key: STROKE_PLAY_KEY,
  version: 1,
  name: 'Stroke Play',
  description: 'Lowest total strokes wins.',
  capabilities: ['INDIVIDUAL'],

  validateConfiguration: (context, config) => fromIssues(competitionConfigIssues(context, config)),

  initialize: (context, config) => score({ ...context, scores: [] }, config),

  calculate(context, config) {
    const state = score(context, config);
    return {
      state,
      results: competitionResults(state.competitions, {
        resultType: 'STROKE_PLAY_WIN',
        winnerType: 'PLAYER',
        unitsPerWin: config.unitsPerWin,
        style: STROKES,
      }),
      summary: competitionSummary(state.competitions, STROKES),
    };
  },

  validateCompletion: (context, config) =>
    individualCompletion(context, config, score(context, config)),
};
