import { COMPLETE, incomplete } from './completion.js';
export const SEGMENTS = [
    'FRONT',
    'BACK',
    'OVERALL'
];
export const TIEBREAKS = [
    'NONE',
    'LAST_6_3_1'
];
export const DEFAULT_COMPETITION_CONFIG = {
    basis: 'GROSS',
    segments: [
        'OVERALL'
    ],
    tiebreak: 'NONE',
    unitsPerWin: 1
};
const COMPETITION_KEYS = Object.keys(DEFAULT_COMPETITION_CONFIG);
const SEGMENT_LABEL = {
    FRONT: 'Front',
    BACK: 'Back',
    OVERALL: 'Overall'
};
function segmentRange(segment, courseHoles) {
    if (segment === 'FRONT') return [
        1,
        9
    ];
    if (segment === 'BACK') return [
        10,
        18
    ];
    return [
        1,
        courseHoles
    ];
}
export function segmentHoles(context, segment) {
    const [first, last] = segmentRange(segment, context.course.numberOfHoles);
    return context.holes.filter((h)=>h.holeNumber >= first && h.holeNumber <= last).sort((a, b)=>a.holeNumber - b.holeNumber);
}
export function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function unknownKeyIssues(value, known, prefix = '') {
    return Object.keys(value).filter((key)=>!known.includes(key)).map((key)=>({
            code: 'UNKNOWN_SETTING',
            message: `"${prefix}${key}" is not a setting of this game.`,
            path: `${prefix}${key}`
        }));
}
export function competitionConfigIssues(context, config, extraKeys = []) {
    if (!isRecord(config)) {
        return [
            {
                code: 'INVALID_CONFIGURATION',
                message: 'Game settings are missing.'
            }
        ];
    }
    const issues = unknownKeyIssues(config, [
        ...COMPETITION_KEYS,
        ...extraKeys
    ]);
    const { basis, segments, tiebreak, unitsPerWin } = config;
    if (basis !== 'GROSS') {
        issues.push({
            code: 'UNSUPPORTED_BASIS',
            message: 'Only gross scoring is available.',
            path: 'basis'
        });
    }
    if (!TIEBREAKS.some((t)=>t === tiebreak)) {
        issues.push({
            code: 'INVALID_TIEBREAK',
            message: `Tiebreak must be one of: ${TIEBREAKS.join(', ')}.`,
            path: 'tiebreak'
        });
    }
    if (typeof unitsPerWin !== 'number' || !Number.isInteger(unitsPerWin) || unitsPerWin < 1) {
        issues.push({
            code: 'INVALID_UNITS',
            message: 'Units per win must be a whole number of at least 1.',
            path: 'unitsPerWin'
        });
    }
    const chosen = SEGMENTS.filter((s)=>Array.isArray(segments) && segments.includes(s));
    if (!Array.isArray(segments) || chosen.length === 0 || chosen.length !== segments.length) {
        issues.push({
            code: 'INVALID_SEGMENTS',
            message: `Choose one or more of: ${SEGMENTS.join(', ')}, each once.`,
            path: 'segments'
        });
        return issues;
    }
    for (const segment of chosen){
        const label = SEGMENT_LABEL[segment];
        if (segment === 'BACK' && context.course.numberOfHoles === 9) {
            issues.push({
                code: 'NO_BACK_NINE',
                message: 'This course has no back nine.',
                path: 'segments'
            });
            continue;
        }
        const [first, last] = segmentRange(segment, context.course.numberOfHoles);
        const holes = segmentHoles(context, segment);
        const complete = holes.length === last - first + 1 && holes.every((h, i)=>h.holeNumber === first + i);
        if (!complete) {
            issues.push({
                code: 'COURSE_HOLES_MISSING',
                message: `Course data does not have every hole needed for ${label}.`,
                path: 'segments'
            });
        }
    }
    return issues;
}
export function scoreLookup(context) {
    const scores = new Map(context.scores.map((s)=>[
            `${s.roundPlayerId}|${s.holeId}`,
            s.grossScore
        ]));
    return (roundPlayerId, holeId)=>scores.get(`${roundPlayerId}|${holeId}`);
}
export function formatToPar(toPar) {
    if (toPar === 0) return 'E';
    return toPar > 0 ? `+${toPar}` : `${toPar}`;
}
export const STROKES = {
    best: 'LOWEST',
    format: (total, toPar)=>`${total}, ${formatToPar(toPar)}`
};
export const POINTS = {
    best: 'HIGHEST',
    format: (total)=>`${total} ${Math.abs(total) === 1 ? 'pt' : 'pts'}`
};
function sumRank(entrant, holes) {
    return holes.reduce((sum, hole)=>sum + (entrant.onHole(hole)?.rank ?? 0), 0);
}
function countBack(tied, holes, style) {
    let remaining = tied;
    for (const lastHoles of [
        6,
        3,
        1
    ]){
        const sums = remaining.map((e)=>sumRank(e, holes.slice(-lastHoles)));
        const best = style.best === 'LOWEST' ? Math.min(...sums) : Math.max(...sums);
        remaining = remaining.filter((_, i)=>sums[i] === best);
        if (remaining.length === 1) return {
            remaining,
            lastHoles
        };
    }
    return {
        remaining,
        lastHoles: 1
    };
}
export function scoreCompetition(context, { segment, ball, entrants }, tiebreak, style) {
    const holes = segmentHoles(context, segment);
    const better = (a, b)=>style.best === 'LOWEST' ? a < b : a > b;
    const totals = entrants.map((entrant)=>{
        const played = holes.map((h)=>entrant.onHole(h)).filter((v)=>v !== null);
        return {
            entrantId: entrant.id,
            name: entrant.name,
            holesPlayed: played.length,
            total: played.reduce((sum, v)=>sum + v.value, 0),
            rankValue: played.reduce((sum, v)=>sum + v.rank, 0)
        };
    });
    const started = totals.filter((t)=>t.holesPlayed > 0);
    const standings = totals.map((t)=>({
            ...t,
            position: t.holesPlayed === 0 ? null : 1 + started.filter((other)=>better(other.rankValue, t.rankValue)).length
        })).sort((a, b)=>(a.position ?? Infinity) - (b.position ?? Infinity));
    const state = {
        id: ball === undefined ? segment : `${segment}_BALL_${ball}`,
        label: ball === undefined ? SEGMENT_LABEL[segment] : `${SEGMENT_LABEL[segment]} #${ball}`,
        segment,
        ball: ball ?? null,
        holeCount: holes.length,
        standings,
        complete: totals.length > 0 && totals.every((t)=>t.holesPlayed === holes.length),
        winnerId: null,
        wonOnLastHoles: null,
        unresolvedTie: []
    };
    if (!state.complete || entrants.length < 2) return state;
    const leaderIds = standings.filter((s)=>s.position === 1).map((s)=>s.entrantId);
    let leaders = entrants.filter((e)=>leaderIds.includes(e.id));
    if (leaders.length > 1 && tiebreak === 'LAST_6_3_1') {
        const { remaining, lastHoles } = countBack(leaders, holes, style);
        leaders = remaining;
        if (remaining.length === 1) state.wonOnLastHoles = lastHoles;
    }
    if (leaders.length === 1) state.winnerId = leaders[0].id;
    else state.unresolvedTie = leaders.map((e)=>e.id);
    return state;
}
export function competitionResults(competitions, options) {
    return competitions.flatMap((c)=>{
        const winner = c.standings.find((s)=>s.entrantId === c.winnerId);
        if (!winner) return [];
        return [
            {
                resultType: options.resultType,
                winnerType: options.winnerType,
                winnerId: winner.entrantId,
                loserId: null,
                unitCount: options.unitsPerWin,
                description: `${c.label}: ${describe(c, options.style)}`,
                metadata: {
                    competitionId: c.id,
                    total: winner.total,
                    wonOnLastHoles: c.wonOnLastHoles
                }
            }
        ];
    });
}
function describe(c, style) {
    const leaders = c.standings.filter((s)=>s.position === 1);
    const leader = leaders[0];
    if (!leader) return 'No scores yet';
    const score = style.format(leader.total, leader.rankValue);
    if (c.standings.length === 1) {
        return `${leader.name} ${c.complete ? 'finished' : `thru ${leader.holesPlayed}`} (${score})`;
    }
    if (c.winnerId !== null) {
        const name = c.standings.find((s)=>s.entrantId === c.winnerId)?.name ?? leader.name;
        const how = c.wonOnLastHoles === null ? '' : c.wonOnLastHoles === 1 ? ' on the last hole' : ` on the last ${c.wonOnLastHoles} holes`;
        return `${name} wins${how} (${score})`;
    }
    if (c.unresolvedTie.length > 0) {
        const names = c.standings.filter((s)=>c.unresolvedTie.includes(s.entrantId));
        return `${names.map((s)=>s.name).join(', ')} tied (${score}), needs a tiebreak`;
    }
    if (leaders.length > 1) {
        return `${leaders.map((s)=>s.name).join(', ')} tied for the lead (${leaders.map((s)=>`${style.format(s.total, s.rankValue)} thru ${s.holesPlayed}`).join('; ')})`;
    }
    return `${leader.name} leads (${score} thru ${leader.holesPlayed})`;
}
export function competitionSummary(competitions, style) {
    const only = competitions.length === 1 ? competitions[0] : undefined;
    if (only) {
        return {
            headline: describe(only, style),
            lines: only.standings.map((s)=>s.position === null ? `${s.name}: no scores yet` : `${s.position}. ${s.name}: ${style.format(s.total, s.rankValue)}${only.complete ? '' : ` thru ${s.holesPlayed}`}`)
        };
    }
    const lines = competitions.map((c)=>`${c.label}: ${describe(c, style)}`);
    const started = competitions.some((c)=>c.standings.some((s)=>s.holesPlayed > 0));
    const current = competitions.findIndex((c)=>!c.complete && c.standings.some((s)=>s.holesPlayed > 0));
    if (!started) return {
        headline: 'No scores yet',
        lines
    };
    if (current >= 0) return {
        headline: lines[current],
        lines
    };
    if (competitions.some((c)=>c.unresolvedTie.length > 0)) {
        return {
            headline: 'Tiebreak needed',
            lines
        };
    }
    return {
        headline: competitions.every((c)=>c.complete) ? 'All decided' : 'In progress',
        lines
    };
}
export function holesInPlay(context, segments) {
    const ids = new Set(segments.flatMap((s)=>segmentHoles(context, s).map((h)=>h.id)));
    return context.holes.filter((h)=>ids.has(h.id)).sort((a, b)=>a.holeNumber - b.holeNumber);
}
export function missingScoreIssues(context, players, segments) {
    const scoreOf = scoreLookup(context);
    const holes = holesInPlay(context, segments);
    return players.flatMap((player)=>{
        const missing = holes.filter((h)=>scoreOf(player.id, h.id) === undefined).map((h)=>h.holeNumber);
        if (missing.length === 0) return [];
        return [
            {
                code: 'MISSING_SCORES',
                message: `${player.displayNameSnapshot} is missing ${missing.length === 1 ? 'hole' : 'holes'} ${missing.join(', ')}.`,
                path: `players.${player.id}`
            }
        ];
    });
}
export function competitionCompletion(competitions, issues) {
    const tied = competitions.filter((c)=>c.unresolvedTie.length > 0);
    const all = [
        ...issues,
        ...tied.map((c)=>({
                code: 'TIE',
                message: `${c.label} requires a tiebreak.`,
                path: `competitions.${c.id}`
            }))
    ];
    if (all.length === 0) return COMPLETE;
    const tiedIds = [
        ...new Set(tied.flatMap((c)=>c.unresolvedTie))
    ];
    return incomplete(all, tiedIds.length > 0 ? tiedIds : undefined);
}
