import { competitionCompletion, competitionConfigIssues, competitionResults, competitionSummary, DEFAULT_COMPETITION_CONFIG, holesInPlay, isRecord, missingScoreIssues, scoreCompetition, scoreLookup, SEGMENTS, STROKES } from '../core/competitions.js';
import { fromIssues } from '../../types/validation.js';
export const BEST_BALL_KEY = 'best-ball';
export const DEFAULT_BEST_BALL_CONFIG = {
    ...DEFAULT_COMPETITION_CONFIG,
    ballsCounted: 1,
    ballScoring: 'COMBINED'
};
export const TWO_LOW_BALLS_CONFIG = {
    basis: 'GROSS',
    segments: [
        'FRONT',
        'BACK'
    ],
    tiebreak: 'LAST_6_3_1',
    unitsPerWin: 1,
    ballsCounted: 2,
    ballScoring: 'SEPARATE'
};
function membersOf(context, teamId) {
    const ids = new Set(context.teamMembers.filter((m)=>m.teamId === teamId).map((m)=>m.roundPlayerId));
    return context.players.filter((p)=>ids.has(p.id)).sort((a, b)=>a.startOrder - b.startOrder || (a.id < b.id ? -1 : 1));
}
function countedBalls(members, hole, ballsCounted, scoreOf) {
    const balls = [];
    for (const player of members){
        const grossScore = scoreOf(player.id, hole.id);
        if (grossScore !== undefined) balls.push({
            roundPlayerId: player.id,
            grossScore
        });
        else if (player.status === 'ACTIVE') return null;
    }
    if (balls.length < ballsCounted) return null;
    return balls.sort((a, b)=>a.grossScore - b.grossScore).slice(0, ballsCounted);
}
function score(context, config) {
    const scoreOf = scoreLookup(context);
    const holes = holesInPlay(context, config.segments);
    const teams = context.teams.map((team)=>{
        const members = membersOf(context, team.id);
        const byHole = new Map();
        for (const hole of holes){
            const counted = countedBalls(members, hole, config.ballsCounted, scoreOf);
            if (counted) byHole.set(hole.id, counted);
        }
        return {
            team,
            byHole
        };
    });
    const entrantsFor = (ball)=>teams.map(({ team, byHole })=>({
                id: team.id,
                name: team.name,
                onHole: (hole)=>{
                    const counted = byHole.get(hole.id);
                    if (!counted) return null;
                    const used = ball === undefined ? counted : counted.slice(ball - 1, ball);
                    const value = used.reduce((sum, b)=>sum + b.grossScore, 0);
                    return {
                        value,
                        rank: value - hole.par * used.length
                    };
                }
            }));
    const balls = config.ballScoring === 'SEPARATE' ? Array.from({
        length: config.ballsCounted
    }, (_, i)=>i + 1) : [
        undefined
    ];
    return {
        competitions: SEGMENTS.filter((s)=>config.segments.includes(s)).flatMap((segment)=>balls.map((ball)=>scoreCompetition(context, {
                    segment,
                    ball,
                    entrants: entrantsFor(ball)
                }, config.tiebreak, STROKES))),
        teamHoles: teams.flatMap(({ team, byHole })=>[
                ...byHole
            ].map(([holeId, counted])=>({
                    teamId: team.id,
                    holeId,
                    counted
                })))
    };
}
function teamIssues(context, ballsCounted) {
    if (context.teams.length === 0) {
        return [
            {
                code: 'NO_TEAMS',
                message: 'Best Ball needs at least one team.',
                path: 'teams'
            }
        ];
    }
    const issues = [];
    for (const team of context.teams){
        const size = membersOf(context, team.id).length;
        if (size < ballsCounted) {
            issues.push({
                code: 'TEAM_TOO_SMALL',
                message: `${team.name} has ${size} player(s) but ${ballsCounted} score(s) count per hole.`,
                path: `teams.${team.id}`
            });
        }
    }
    for (const player of context.players){
        const teamIds = context.teamMembers.filter((m)=>m.roundPlayerId === player.id).map((m)=>m.teamId);
        if (new Set(teamIds).size > 1) {
            issues.push({
                code: 'PLAYER_ON_TWO_TEAMS',
                message: `${player.displayNameSnapshot} is on more than one team.`,
                path: `players.${player.id}`
            });
        }
    }
    return issues;
}
function shortHandedIssues(context, config) {
    const scoreOf = scoreLookup(context);
    return context.teams.flatMap((team)=>{
        const members = membersOf(context, team.id);
        const short = holesInPlay(context, config.segments).filter((hole)=>members.filter((p)=>p.status === 'ACTIVE' || scoreOf(p.id, hole.id) !== undefined).length < config.ballsCounted);
        if (short.length === 0) return [];
        return [
            {
                code: 'NOT_ENOUGH_PLAYERS',
                message: `${team.name} has too few players to count ${config.ballsCounted} scores on ${short.length === 1 ? 'hole' : 'holes'} ${short.map((h)=>h.holeNumber).join(', ')}.`,
                path: `teams.${team.id}`
            }
        ];
    });
}
export const bestBallModule = {
    key: BEST_BALL_KEY,
    version: 1,
    name: 'Team Best Ball',
    description: 'Everyone plays their own ball; the best scores on each team count.',
    capabilities: [
        'TEAMS'
    ],
    validateConfiguration (context, config) {
        const issues = competitionConfigIssues(context, config, [
            'ballsCounted',
            'ballScoring'
        ]);
        if (!isRecord(config)) return fromIssues(issues);
        const { ballsCounted, ballScoring } = config;
        if (ballScoring !== 'COMBINED' && ballScoring !== 'SEPARATE') {
            issues.push({
                code: 'INVALID_BALL_SCORING',
                message: 'Ball scoring must be COMBINED or SEPARATE.',
                path: 'ballScoring'
            });
        }
        if (typeof ballsCounted !== 'number' || !Number.isInteger(ballsCounted) || ballsCounted < 1) {
            issues.push({
                code: 'INVALID_BALLS_COUNTED',
                message: 'Scores counted per hole must be a whole number of at least 1.',
                path: 'ballsCounted'
            });
        } else {
            issues.push(...teamIssues(context, ballsCounted));
        }
        return fromIssues(issues);
    },
    initialize: (context, config)=>score({
            ...context,
            scores: []
        }, config),
    calculate (context, config) {
        const state = score(context, config);
        return {
            state,
            results: competitionResults(state.competitions, {
                resultType: 'BEST_BALL_WIN',
                winnerType: 'TEAM',
                unitsPerWin: config.unitsPerWin,
                style: STROKES
            }),
            summary: competitionSummary(state.competitions, STROKES)
        };
    },
    validateCompletion (context, config) {
        const onTeams = context.teams.flatMap((team)=>membersOf(context, team.id)).filter((p)=>p.status === 'ACTIVE');
        return competitionCompletion(score(context, config).competitions, [
            ...missingScoreIssues(context, onTeams, config.segments),
            ...shortHandedIssues(context, config)
        ]);
    }
};
