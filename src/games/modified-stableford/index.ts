import {
  competitionConfigIssues,
  competitionResults,
  competitionSummary,
  DEFAULT_COMPETITION_CONFIG,
  isRecord,
  parsNeededIssues,
  POINTS,
  scoreLookup,
  segmentHoles,
  STROKES,
  unknownKeyIssues,
  type CompetitionConfig,
} from '@/games/core/competitions';
import {
  individualCompletion,
  scoreIndividuals,
  type IndividualState,
} from '@/games/core/individual';
import type { GameModule, RoundContext } from '@/games/core/types';
import { fromIssues, type ValidationIssue } from '@/types/validation';

/** Points for a hole by its score relative to par. */
export interface PointTable {
  /** Three under par or better. */
  albatross: number;
  eagle: number;
  birdie: number;
  par: number;
  bogey: number;
  doubleBogey: number;
  /** Added again for every stroke beyond double bogey (zero or negative). */
  perExtraStroke: number;
}

/** Highest point total wins each chosen segment. */
export interface ModifiedStablefordConfig extends CompetitionConfig {
  points: PointTable;
}

export const MODIFIED_STABLEFORD_KEY = 'modified-stableford';

export const SATURDAY_POINTS: PointTable = {
  albatross: 8,
  eagle: 6,
  birdie: 4,
  par: 2,
  bogey: 0,
  doubleBogey: -2,
  perExtraStroke: -2,
};

export const TRADITIONAL_POINTS: PointTable = {
  albatross: 5,
  eagle: 4,
  birdie: 3,
  par: 2,
  bogey: 1,
  doubleBogey: 0,
  perExtraStroke: 0,
};

export const DEFAULT_MODIFIED_STABLEFORD_CONFIG: ModifiedStablefordConfig = {
  ...DEFAULT_COMPETITION_CONFIG,
  points: SATURDAY_POINTS,
};

/** Best to worst. */
const OUTCOMES = ['albatross', 'eagle', 'birdie', 'par', 'bogey', 'doubleBogey'] as const;
const POINT_KEYS = [...OUTCOMES, 'perExtraStroke'] as const;

export function pointsFor(gross: number, par: number, table: PointTable): number {
  const toPar = gross - par;
  if (toPar > 2) return table.doubleBogey + (toPar - 2) * table.perExtraStroke;
  // Index 0 is three under par; anything better scores the same.
  return table[OUTCOMES[Math.max(0, toPar + 3)]!];
}

function pointTableIssues(points: unknown): ValidationIssue[] {
  if (!isRecord(points)) {
    return [{ code: 'INVALID_POINTS', message: 'Choose a point table.', path: 'points' }];
  }
  const issues = unknownKeyIssues(points, POINT_KEYS, 'points.');
  for (const key of POINT_KEYS) {
    if (!Number.isInteger(points[key])) {
      issues.push({
        code: 'INVALID_POINTS',
        message: `Points for ${key} must be a whole number.`,
        path: `points.${key}`,
      });
    }
  }
  if (issues.length > 0) return issues;

  const table = points as unknown as PointTable;
  OUTCOMES.slice(1).forEach((key, i) => {
    const betterKey = OUTCOMES[i]!;
    if (table[key] > table[betterKey]) {
      issues.push({
        code: 'INVALID_POINTS',
        message: `${key} cannot earn more points than ${betterKey}.`,
        path: `points.${key}`,
      });
    }
  });
  if (table.perExtraStroke > 0) {
    issues.push({
      code: 'INVALID_POINTS',
      message: 'Extra strokes cannot earn points.',
      path: 'points.perExtraStroke',
    });
  }
  return issues;
}

const score = (context: RoundContext, config: ModifiedStablefordConfig): IndividualState =>
  scoreIndividuals(context, config, POINTS, (gross, hole) => {
    const points = pointsFor(gross, hole.par, config.points);
    return { value: points, rank: points };
  });

export const modifiedStablefordModule: GameModule<ModifiedStablefordConfig, IndividualState> = {
  key: MODIFIED_STABLEFORD_KEY,
  version: 1,
  name: 'Modified Stableford',
  description: 'Earn points for your score relative to par. Most points wins.',
  capabilities: ['INDIVIDUAL'],

  validateConfiguration: (context, config) =>
    fromIssues([
      ...parsNeededIssues(context, 'Modified Stableford'),
      ...competitionConfigIssues(context, config, ['points']),
      ...(isRecord(config) ? pointTableIssues(config.points) : []),
    ]),

  initialize: (context, config) => score({ ...context, scores: [] }, config),

  calculate(context, config) {
    const state = score(context, config);
    const scoreOf = scoreLookup(context);
    return {
      state,
      results: competitionResults(state.competitions, {
        resultType: 'MODIFIED_STABLEFORD_WIN',
        winnerType: 'PLAYER',
        unitsPerWin: config.unitsPerWin,
        style: POINTS,
      }),
      summary: competitionSummary(state.competitions, POINTS, (c, playerId) => {
        const played = segmentHoles(context, c.segment).flatMap((hole) => {
          const gross = scoreOf(playerId, hole.id);
          return gross === undefined ? [] : [{ gross, par: hole.par }];
        });
        const total = played.reduce((sum, h) => sum + h.gross, 0);
        return `Gross ${STROKES.board({
          total,
          rankValue: played.reduce((sum, h) => sum + h.gross - h.par, 0),
        })}`;
      }),
    };
  },

  validateCompletion: (context, config) =>
    individualCompletion(context, config, score(context, config)),
};
