import type { GameResultDraft, GameWinnerType } from '@/domains/games/types';
import type { Hole } from '@/domains/courses/types';
import type { ValidationIssue } from '@/types/validation';
import {
  COMPLETE,
  incomplete,
  type CompletionIssue,
  type CompletionValidation,
} from './completion';
import type { GameSummary, Leaderboard, RoundContext } from './types';

/**
 * Shared scoring core for games that total a value per hole and compare entrants
 * (players or teams) over a stretch of holes. Pure functions only.
 */

export const SEGMENTS = ['FRONT', 'BACK', 'OVERALL'] as const;
export type Segment = (typeof SEGMENTS)[number];

export const TIEBREAKS = ['NONE', 'LAST_6_3_1'] as const;
export type Tiebreak = (typeof TIEBREAKS)[number];

/** Settings every totals game stores. All are required, so a saved round always states its own rules. */
export interface CompetitionConfig {
  /** Only gross is supported until course handicaps can be validated. */
  basis: 'GROSS';
  /** Each segment is won separately. */
  segments: Segment[];
  tiebreak: Tiebreak;
  unitsPerWin: number;
}

export const DEFAULT_COMPETITION_CONFIG: CompetitionConfig = {
  basis: 'GROSS',
  segments: ['OVERALL'],
  tiebreak: 'NONE',
  unitsPerWin: 1,
};

const COMPETITION_KEYS = Object.keys(DEFAULT_COMPETITION_CONFIG);

const SEGMENT_LABEL: Record<Segment, string> = { FRONT: 'Front', BACK: 'Back', OVERALL: 'Overall' };

function segmentRange(segment: Segment, courseHoles: number): [first: number, last: number] {
  if (segment === 'FRONT') return [1, 9];
  if (segment === 'BACK') return [10, 18];
  return [1, courseHoles];
}

/** Holes of a segment in playing-number order (countback uses hole numbers, even for a shotgun start). */
export function segmentHoles(context: RoundContext, segment: Segment): Hole[] {
  const [first, last] = segmentRange(segment, context.course.numberOfHoles);
  return context.holes
    .filter((h) => h.holeNumber >= first && h.holeNumber <= last)
    .sort((a, b) => a.holeNumber - b.holeNumber);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Unknown settings are errors: ignoring one would score the game by rules nobody chose. */
export function unknownKeyIssues(
  value: Record<string, unknown>,
  known: readonly string[],
  prefix = '',
): ValidationIssue[] {
  return Object.keys(value)
    .filter((key) => !known.includes(key))
    .map((key) => ({
      code: 'UNKNOWN_SETTING',
      message: `"${prefix}${key}" is not a setting of this game.`,
      path: `${prefix}${key}`,
    }));
}

/** Checks the shared settings, plus that the course data covers every hole being played for. */
export function competitionConfigIssues(
  context: RoundContext,
  config: unknown,
  extraKeys: readonly string[] = [],
): ValidationIssue[] {
  if (!isRecord(config)) {
    return [{ code: 'INVALID_CONFIGURATION', message: 'Game settings are missing.' }];
  }
  const issues = unknownKeyIssues(config, [...COMPETITION_KEYS, ...extraKeys]);
  const { basis, segments, tiebreak, unitsPerWin } = config;

  if (basis !== 'GROSS') {
    issues.push({
      code: 'UNSUPPORTED_BASIS',
      message: 'Only gross scoring is available.',
      path: 'basis',
    });
  }
  if (!TIEBREAKS.some((t) => t === tiebreak)) {
    issues.push({
      code: 'INVALID_TIEBREAK',
      message: `Tiebreak must be one of: ${TIEBREAKS.join(', ')}.`,
      path: 'tiebreak',
    });
  }
  if (typeof unitsPerWin !== 'number' || !Number.isInteger(unitsPerWin) || unitsPerWin < 1) {
    issues.push({
      code: 'INVALID_UNITS',
      message: 'Units per win must be a whole number of at least 1.',
      path: 'unitsPerWin',
    });
  }

  const chosen = SEGMENTS.filter((s) => Array.isArray(segments) && segments.includes(s));
  if (!Array.isArray(segments) || chosen.length === 0 || chosen.length !== segments.length) {
    issues.push({
      code: 'INVALID_SEGMENTS',
      message: `Choose one or more of: ${SEGMENTS.join(', ')}, each once.`,
      path: 'segments',
    });
    return issues;
  }
  for (const segment of chosen) {
    const label = SEGMENT_LABEL[segment];
    if (segment === 'BACK' && context.course.numberOfHoles === 9) {
      issues.push({
        code: 'NO_BACK_NINE',
        message: 'This course has no back nine.',
        path: 'segments',
      });
      continue;
    }
    const [first, last] = segmentRange(segment, context.course.numberOfHoles);
    const holes = segmentHoles(context, segment);
    const complete =
      holes.length === last - first + 1 && holes.every((h, i) => h.holeNumber === first + i);
    if (!complete) {
      issues.push({
        code: 'COURSE_HOLES_MISSING',
        message: `Course data does not have every hole needed for ${label}.`,
        path: 'segments',
      });
    }
  }
  return issues;
}

/** Gross score lookup. Undefined means not entered, which is never the same as zero. */
export function scoreLookup(context: RoundContext) {
  const scores = new Map<string, number>(
    context.scores.map((s) => [`${s.roundPlayerId}|${s.holeId}`, s.grossScore] as const),
  );
  return (roundPlayerId: string, holeId: string): number | undefined =>
    scores.get(`${roundPlayerId}|${holeId}`);
}

/** What an entrant has on one hole: the displayed value, and the number used to rank it. */
export interface HoleValue {
  value: number;
  /** Strokes relative to par for stroke games; equal to `value` for points games. */
  rank: number;
}

export interface Entrant {
  id: string;
  name: string;
  /** Null while the hole is unfinished for this entrant. */
  onHole: (hole: Hole) => HoleValue | null;
}

export interface Standing {
  entrantId: string;
  name: string;
  holesPlayed: number;
  /** Strokes or points over the holes played so far. */
  total: number;
  rankValue: number;
  /** Set when a hole played has no par yet: `rankValue` still orders by strokes, but is not a score to par. */
  parUnknown?: true;
  /** Shared by equal scores (1, 1, 3). Null until a hole is finished. A tiebreak does not change it. */
  position: number | null;
}

export interface CompetitionState {
  id: string;
  label: string;
  segment: Segment;
  /** 1 = lowest ball, 2 = second lowest... Null when the competition is not about a single ball. */
  ball: number | null;
  holeCount: number;
  standings: Standing[];
  /** Every entrant has finished every hole. Winners are only named once this is true. */
  complete: boolean;
  winnerId: string | null;
  /** Set when the winner came from countback, e.g. 6 for "last 6 holes". */
  wonOnLastHoles: number | null;
  /** Entrants still level after any tiebreak, once complete. */
  unresolvedTie: string[];
}

export interface CompetitionInput {
  segment: Segment;
  ball?: number;
  entrants: readonly Entrant[];
}

type ScoreText = (standing: Pick<Standing, 'total' | 'rankValue' | 'parUnknown'>) => string;

export interface ScoringStyle {
  best: 'LOWEST' | 'HIGHEST';
  /** Text for a score, e.g. "72 (E)" or "38 pts". */
  format: ScoreText;
  /** The same score standing alone in a leaderboard, e.g. "72 (E)". */
  board: ScoreText;
}

export function formatToPar(toPar: number): string {
  if (toPar === 0) return 'E';
  return toPar > 0 ? `+${toPar}` : `${toPar}`;
}

export const STROKES: ScoringStyle = {
  best: 'LOWEST',
  format: ({ total, rankValue, parUnknown }) =>
    parUnknown ? `${total}` : `${total}, ${formatToPar(rankValue)}`,
  board: ({ total, rankValue, parUnknown }) =>
    parUnknown ? `${total}` : `${total} (${formatToPar(rankValue)})`,
};

const points: ScoreText = ({ total }) => `${total} ${Math.abs(total) === 1 ? 'pt' : 'pts'}`;
export const POINTS: ScoringStyle = { best: 'HIGHEST', format: points, board: points };

function sumRank(entrant: Entrant, holes: readonly Hole[]): number {
  return holes.reduce((sum, hole) => sum + (entrant.onHole(hole)?.rank ?? 0), 0);
}

/** Last 6, then last 3, then last hole. Each step keeps only those still level for best. */
function countBack(
  tied: readonly Entrant[],
  holes: readonly Hole[],
  style: ScoringStyle,
): { remaining: readonly Entrant[]; lastHoles: number } {
  let remaining = tied;
  for (const lastHoles of [6, 3, 1]) {
    const sums = remaining.map((e) => sumRank(e, holes.slice(-lastHoles)));
    const best = style.best === 'LOWEST' ? Math.min(...sums) : Math.max(...sums);
    remaining = remaining.filter((_, i) => sums[i] === best);
    if (remaining.length === 1) return { remaining, lastHoles };
  }
  return { remaining, lastHoles: 1 };
}

export function scoreCompetition(
  context: RoundContext,
  { segment, ball, entrants }: CompetitionInput,
  tiebreak: Tiebreak,
  style: ScoringStyle,
): CompetitionState {
  const holes = segmentHoles(context, segment);
  const better = (a: number, b: number) => (style.best === 'LOWEST' ? a < b : a > b);

  const totals = entrants.map((entrant) => {
    const played = holes.map((h) => entrant.onHole(h)).filter((v) => v !== null);
    const parUnknown = holes.some((h) => h.parIsGuess && entrant.onHole(h) !== null);
    return {
      entrantId: entrant.id,
      name: entrant.name,
      holesPlayed: played.length,
      total: played.reduce((sum, v) => sum + v.value, 0),
      rankValue: played.reduce((sum, v) => sum + v.rank, 0),
      ...(parUnknown ? { parUnknown } : {}),
    };
  });
  const started = totals.filter((t) => t.holesPlayed > 0);
  const standings: Standing[] = totals
    .map((t) => ({
      ...t,
      position:
        t.holesPlayed === 0
          ? null
          : 1 + started.filter((other) => better(other.rankValue, t.rankValue)).length,
    }))
    // Stable sort: equal entrants keep the round's own order.
    .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity));

  const state: CompetitionState = {
    id: ball === undefined ? segment : `${segment}_BALL_${ball}`,
    label: ball === undefined ? SEGMENT_LABEL[segment] : `${SEGMENT_LABEL[segment]} #${ball}`,
    segment,
    ball: ball ?? null,
    holeCount: holes.length,
    standings,
    complete: totals.length > 0 && totals.every((t) => t.holesPlayed === holes.length),
    winnerId: null,
    wonOnLastHoles: null,
    unresolvedTie: [],
  };
  // One entrant has a scorecard but nobody to beat.
  if (!state.complete || entrants.length < 2) return state;

  const leaderIds = standings.filter((s) => s.position === 1).map((s) => s.entrantId);
  let leaders: readonly Entrant[] = entrants.filter((e) => leaderIds.includes(e.id));
  if (leaders.length > 1 && tiebreak === 'LAST_6_3_1') {
    const { remaining, lastHoles } = countBack(leaders, holes, style);
    leaders = remaining;
    if (remaining.length === 1) state.wonOnLastHoles = lastHoles;
  }
  if (leaders.length === 1) state.winnerId = leaders[0]!.id;
  else state.unresolvedTie = leaders.map((e) => e.id);
  return state;
}

/** One result per decided competition. Undecided and tied competitions produce none (UX_SPEC §31). */
export function competitionResults(
  competitions: readonly CompetitionState[],
  options: {
    resultType: string;
    winnerType: GameWinnerType;
    unitsPerWin: number;
    style: ScoringStyle;
  },
): GameResultDraft[] {
  return competitions.flatMap((c) => {
    const winner = c.standings.find((s) => s.entrantId === c.winnerId);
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
          wonOnLastHoles: c.wonOnLastHoles,
        },
      },
    ];
  });
}

function describe(c: CompetitionState, style: ScoringStyle): string {
  const leaders = c.standings.filter((s) => s.position === 1);
  const leader = leaders[0];
  if (!leader) return 'No scores yet';
  const score = style.format(leader);

  if (c.standings.length === 1) {
    return `${leader.name} ${c.complete ? 'finished' : `thru ${leader.holesPlayed}`} (${score})`;
  }
  if (c.winnerId !== null) {
    const name = c.standings.find((s) => s.entrantId === c.winnerId)?.name ?? leader.name;
    const how =
      c.wonOnLastHoles === null
        ? ''
        : c.wonOnLastHoles === 1
          ? ' on the last hole'
          : ` on the last ${c.wonOnLastHoles} holes`;
    return `${name} wins${how} (${score})`;
  }
  if (c.unresolvedTie.length > 0) {
    const names = c.standings.filter((s) => c.unresolvedTie.includes(s.entrantId));
    return `${names.map((s) => s.name).join(', ')} tied (${score}), needs a tiebreak`;
  }
  if (leaders.length > 1) {
    // Golfers level on the same score and hole need it said only once.
    const scores = new Set(leaders.map((s) => `${style.format(s)} thru ${s.holesPlayed}`));
    return `${leaders.map((s) => s.name).join(', ')} tied for the lead (${[...scores].join('; ')})`;
  }
  return `${leader.name} leads (${score} thru ${leader.holesPlayed})`;
}

/** What an entrant's score is made of, in a few words. */
export type DescribeEntrant = (c: CompetitionState, entrantId: string) => string | null;

function leaderboard(
  c: CompetitionState,
  title: string | null,
  style: ScoringStyle,
  detailOf: DescribeEntrant,
): Leaderboard {
  return {
    id: c.id,
    title,
    status: describe(c, style),
    rows: c.standings.map((s) => {
      const level = c.standings.filter((other) => other.position === s.position).length > 1;
      const started = s.position !== null;
      return {
        id: s.entrantId,
        position: started ? `${level ? 'T' : ''}${s.position}` : null,
        name: s.name,
        score: started ? style.board(s) : '–',
        progress: !started ? 'Not started' : c.complete ? 'Final' : `Thru ${s.holesPlayed}`,
        detail: started ? detailOf(c, s.entrantId) : null,
      };
    }),
  };
}

export function competitionSummary(
  competitions: readonly CompetitionState[],
  style: ScoringStyle,
  detailOf: DescribeEntrant = () => null,
): GameSummary {
  const single = competitions.length === 1;
  const boards = competitions.map((c) => leaderboard(c, single ? null : c.label, style, detailOf));
  if (single) return { headline: boards[0]!.status, boards };
  const isStarted = (c: CompetitionState) => c.standings.some((s) => s.holesPlayed > 0);
  if (!competitions.some(isStarted)) return { headline: 'No scores yet', boards };
  // The first unfinished competition with scores is the one being played now.
  const current = boards[competitions.findIndex((c) => !c.complete && isStarted(c))];
  if (current) return { headline: `${current.title}: ${current.status}`, boards };
  if (competitions.some((c) => c.unresolvedTie.length > 0)) {
    return { headline: 'Tiebreak needed', boards };
  }
  return {
    headline: competitions.every((c) => c.complete) ? 'All decided' : 'In progress',
    boards,
  };
}

/** Points against par can't be counted from a par nobody has set. */
export const PARS_NEEDED = 'PARS_NEEDED';
export function parsNeededIssues(context: RoundContext, game: string): ValidationIssue[] {
  return context.holes.some((h) => h.parIsGuess)
    ? [{ code: PARS_NEEDED, message: `${game} needs the par of every hole.`, path: 'pars' }]
    : [];
}

/** Distinct holes covered by the chosen segments, in order. */
export function holesInPlay(context: RoundContext, segments: readonly Segment[]): Hole[] {
  const ids = new Set(segments.flatMap((s) => segmentHoles(context, s).map((h) => h.id)));
  return context.holes.filter((h) => ids.has(h.id)).sort((a, b) => a.holeNumber - b.holeNumber);
}

/** Names each player's missing holes so Round Check can send the scorer straight to them. */
export function missingScoreIssues(
  context: RoundContext,
  players: readonly { id: string; displayNameSnapshot: string }[],
  segments: readonly Segment[],
): ValidationIssue[] {
  const scoreOf = scoreLookup(context);
  const holes = holesInPlay(context, segments);
  return players.flatMap((player) => {
    const missing = holes
      .filter((h) => scoreOf(player.id, h.id) === undefined)
      .map((h) => h.holeNumber);
    if (missing.length === 0) return [];
    return [
      {
        code: 'MISSING_SCORES',
        message: `${player.displayNameSnapshot} is missing ${
          missing.length === 1 ? 'hole' : 'holes'
        } ${missing.join(', ')}.`,
        path: `players.${player.id}`,
      },
    ];
  });
}

export function competitionCompletion(
  competitions: readonly CompetitionState[],
  issues: readonly CompletionIssue[],
): CompletionValidation {
  const tied = competitions.filter((c) => c.unresolvedTie.length > 0);
  const all: CompletionIssue[] = [
    ...issues,
    ...tied.map((c) => ({
      code: 'TIE',
      message: `${c.label} requires a tiebreak.`,
      path: `competitions.${c.id}`,
    })),
  ];
  if (all.length === 0) return COMPLETE;
  const tiedIds = [...new Set(tied.flatMap((c) => c.unresolvedTie))];
  return incomplete(all, tiedIds.length > 0 ? tiedIds : undefined);
}
