import { competitionConfigIssues, competitionResults, competitionSummary, DEFAULT_COMPETITION_CONFIG, isRecord, POINTS, unknownKeyIssues } from '../core/competitions.js';
import { individualCompletion, scoreIndividuals } from '../core/individual.js';
import { fromIssues } from '../../types/validation.js';
export const MODIFIED_STABLEFORD_KEY = 'modified-stableford';
export const SATURDAY_POINTS = {
    albatross: 8,
    eagle: 6,
    birdie: 4,
    par: 2,
    bogey: 0,
    doubleBogey: -2,
    perExtraStroke: -2
};
export const TRADITIONAL_POINTS = {
    albatross: 5,
    eagle: 4,
    birdie: 3,
    par: 2,
    bogey: 1,
    doubleBogey: 0,
    perExtraStroke: 0
};
export const DEFAULT_MODIFIED_STABLEFORD_CONFIG = {
    ...DEFAULT_COMPETITION_CONFIG,
    points: SATURDAY_POINTS
};
const OUTCOMES = [
    'albatross',
    'eagle',
    'birdie',
    'par',
    'bogey',
    'doubleBogey'
];
const POINT_KEYS = [
    ...OUTCOMES,
    'perExtraStroke'
];
export function pointsFor(gross, par, table) {
    const toPar = gross - par;
    if (toPar > 2) return table.doubleBogey + (toPar - 2) * table.perExtraStroke;
    return table[OUTCOMES[Math.max(0, toPar + 3)]];
}
function pointTableIssues(points) {
    if (!isRecord(points)) {
        return [
            {
                code: 'INVALID_POINTS',
                message: 'Choose a point table.',
                path: 'points'
            }
        ];
    }
    const issues = unknownKeyIssues(points, POINT_KEYS, 'points.');
    for (const key of POINT_KEYS){
        if (!Number.isInteger(points[key])) {
            issues.push({
                code: 'INVALID_POINTS',
                message: `Points for ${key} must be a whole number.`,
                path: `points.${key}`
            });
        }
    }
    if (issues.length > 0) return issues;
    const table = points;
    OUTCOMES.slice(1).forEach((key, i)=>{
        const betterKey = OUTCOMES[i];
        if (table[key] > table[betterKey]) {
            issues.push({
                code: 'INVALID_POINTS',
                message: `${key} cannot earn more points than ${betterKey}.`,
                path: `points.${key}`
            });
        }
    });
    if (table.perExtraStroke > 0) {
        issues.push({
            code: 'INVALID_POINTS',
            message: 'Extra strokes cannot earn points.',
            path: 'points.perExtraStroke'
        });
    }
    return issues;
}
const score = (context, config)=>scoreIndividuals(context, config, POINTS, (gross, hole)=>{
        const points = pointsFor(gross, hole.par, config.points);
        return {
            value: points,
            rank: points
        };
    });
export const modifiedStablefordModule = {
    key: MODIFIED_STABLEFORD_KEY,
    version: 1,
    name: 'Modified Stableford',
    description: 'Earn points for your score relative to par. Most points wins.',
    capabilities: [
        'INDIVIDUAL'
    ],
    validateConfiguration: (context, config)=>fromIssues([
            ...competitionConfigIssues(context, config, [
                'points'
            ]),
            ...isRecord(config) ? pointTableIssues(config.points) : []
        ]),
    initialize: (context, config)=>score({
            ...context,
            scores: []
        }, config),
    calculate (context, config) {
        const state = score(context, config);
        return {
            state,
            results: competitionResults(state.competitions, {
                resultType: 'MODIFIED_STABLEFORD_WIN',
                winnerType: 'PLAYER',
                unitsPerWin: config.unitsPerWin,
                style: POINTS
            }),
            summary: competitionSummary(state.competitions, POINTS)
        };
    },
    validateCompletion: (context, config)=>individualCompletion(context, config, score(context, config))
};
