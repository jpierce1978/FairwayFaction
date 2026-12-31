import type { Hole } from '@/domains/courses/types';
import type { RoundPlayer } from '@/domains/rounds/types';
import { AWARD_KINDS, findAward, type AwardPrompt } from '@/domains/scoring/awards';
import type { CompletionIssue } from '@/games/core/completion';
import {
  competitionCompletion,
  competitionConfigIssues,
  competitionResults,
  competitionSummary,
  DEFAULT_COMPETITION_CONFIG,
  holesInPlay,
  isRecord,
  POINTS,
  scoreCompetition,
  SEGMENTS,
  segmentHoles,
  type CompetitionConfig,
  type CompetitionState,
  type Entrant,
  type HoleValue,
} from '@/games/core/competitions';
import type { GameModule, RoundContext } from '@/games/core/types';
import type { ScoringGroupId } from '@/types/ids';
import { fromIssues, type ValidationIssue } from '@/types/validation';

/** Three points on every hole, one per award. Most points in the group wins each chosen segment. */
export interface BingoBangoBongoConfig extends CompetitionConfig {
  /** Winning all three points on a hole counts double. */
  sweepDoubles: boolean;
}

export interface BingoBangoBongoState {
  /** One per segment for every group playing together. */
  competitions: CompetitionState[];
}

export const BINGO_BANGO_BONGO_KEY = 'bingo-bango-bongo';

export const DEFAULT_BINGO_BANGO_BONGO_CONFIG: BingoBangoBongoConfig = {
  ...DEFAULT_COMPETITION_CONFIG,
  sweepDoubles: false,
};

export const BINGO_BANGO_BONGO_AWARDS: readonly AwardPrompt[] = [
  { kind: 'FIRST_ON_GREEN', name: 'Bingo', detail: 'First on the green' },
  { kind: 'CLOSEST_TO_PIN', name: 'Bango', detail: 'Closest once everyone is on' },
  { kind: 'FIRST_IN_HOLE', name: 'Bongo', detail: 'First in the hole' },
];

interface PlayingGroup {
  id: ScoringGroupId | null;
  /** "Group 2", or null when everyone plays together. */
  label: string | null;
  players: RoundPlayer[];
}

/** The points are about who plays together, so every group is its own game. */
function playingGroups(context: RoundContext): PlayingGroup[] {
  const byId = new Map<ScoringGroupId | null, RoundPlayer[]>();
  for (const player of [...context.players].sort((a, b) => a.startOrder - b.startOrder))
    byId.set(player.scoringGroupId, [...(byId.get(player.scoringGroupId) ?? []), player]);
  return [...byId].map(([id, players], i) => ({
    id,
    players,
    label: byId.size > 1 ? `Group ${i + 1}` : null,
  }));
}

const activeIn = (group: PlayingGroup) => group.players.filter((p) => p.status === 'ACTIVE');

function awardsOn(context: RoundContext, group: PlayingGroup, hole: Hole) {
  return AWARD_KINDS.flatMap(
    (kind) => findAward(context.awards, { holeId: hole.id, scoringGroupId: group.id, kind }) ?? [],
  );
}

const isFinished = (context: RoundContext, group: PlayingGroup, hole: Hole) =>
  awardsOn(context, group, hole).length === AWARD_KINDS.length;

function pointsOn(
  context: RoundContext,
  group: PlayingGroup,
  hole: Hole,
  playerId: string,
  config: BingoBangoBongoConfig,
): HoleValue | null {
  const awards = awardsOn(context, group, hole);
  // Points show as soon as the first one is picked; a hole still counts as unfinished until all are.
  if (awards.length === 0) return null;
  const won = awards.filter((a) => a.roundPlayerId === playerId).length;
  const points = config.sweepDoubles && won === AWARD_KINDS.length ? won * 2 : won;
  return { value: points, rank: points };
}

function score(context: RoundContext, config: BingoBangoBongoConfig): BingoBangoBongoState {
  const segments = SEGMENTS.filter((s) => config.segments.includes(s));
  const competitions = playingGroups(context).flatMap((group, index) => {
    const entrants = activeIn(group).map((player): Entrant => ({
      id: player.id,
      name: player.displayNameSnapshot,
      onHole: (hole) => pointsOn(context, group, hole, player.id, config),
    }));
    return segments.map((segment): CompetitionState => {
      const state = scoreCompetition(context, { segment, entrants }, config.tiebreak, POINTS);
      const complete =
        state.complete &&
        holesInPlay(context, [segment]).every((h) => isFinished(context, group, h));
      return {
        ...state,
        ...(complete
          ? {}
          : { complete: false, winnerId: null, wonOnLastHoles: null, unresolvedTie: [] }),
        ...(group.label === null
          ? {}
          : {
              id: `GROUP_${index + 1}_${state.id}`,
              label: segments.length === 1 ? group.label : `${group.label} ${state.label}`,
            }),
      };
    });
  });
  return { competitions };
}

/** "Bingo 3 • Bango 1 • Bongo 2", so the points can be checked against the card. */
function pointsBreakdown(
  context: RoundContext,
  config: BingoBangoBongoConfig,
  { segment }: CompetitionState,
  playerId: string,
): string {
  const holes = segmentHoles(context, segment);
  // Only this player's own group can have given them a point.
  const won = holes.map((h) =>
    context.awards.filter((a) => a.holeId === h.id && a.roundPlayerId === playerId),
  );
  const parts = BINGO_BANGO_BONGO_AWARDS.map(
    ({ kind, name }) => `${name} ${won.flat().filter((a) => a.kind === kind).length}`,
  );
  const sweeps = won.filter((awards) => awards.length === AWARD_KINDS.length).length;
  if (config.sweepDoubles && sweeps > 0)
    parts.push(`${sweeps} ${sweeps === 1 ? 'hole' : 'holes'} doubled`);
  return parts.join(' • ');
}

function missingAwards(context: RoundContext, config: BingoBangoBongoConfig): CompletionIssue[] {
  const holes = holesInPlay(context, config.segments);
  return playingGroups(context).flatMap((group): CompletionIssue[] => {
    const [player] = activeIn(group);
    const missing = holes.filter((h) => !isFinished(context, group, h));
    const [first] = missing;
    if (!player || !first) return [];
    const started = holes.some((h) => awardsOn(context, group, h).length > 0);
    const where = `${missing.length === 1 ? 'hole' : 'holes'} ${missing.map((h) => h.holeNumber).join(', ')}`;
    const text = started ? `Points are not all picked on ${where}.` : 'No points were picked.';
    return [
      {
        code: 'MISSING_AWARDS',
        message: group.label ? `${group.label}: ${text}` : text,
        fix: { roundPlayerId: player.id, holeId: first.id },
      },
    ];
  });
}

function settingIssues(context: RoundContext, config: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (isRecord(config) && typeof config.sweepDoubles !== 'boolean') {
    issues.push({
      code: 'INVALID_SWEEP',
      message: 'Choose whether winning all three points counts double.',
      path: 'sweepDoubles',
    });
  }
  // Counts people who withdrew later, so losing a player never breaks a game being played.
  if (playingGroups(context).some((g) => g.players.length < 2)) {
    issues.push({
      code: 'GROUP_TOO_SMALL',
      message: 'Bingo Bango Bongo needs at least 2 players in every group.',
      path: 'players',
    });
  }
  return issues;
}

export const bingoBangoBongoModule: GameModule<BingoBangoBongoConfig, BingoBangoBongoState> = {
  key: BINGO_BANGO_BONGO_KEY,
  version: 1,
  name: 'Bingo Bango Bongo',
  description: 'A point each for first on the green, closest to the hole, and first in.',
  capabilities: ['INDIVIDUAL', 'HOLE_BY_HOLE', 'EVENTS'],
  awards: BINGO_BANGO_BONGO_AWARDS,

  validateConfiguration: (context, config) =>
    fromIssues([
      ...competitionConfigIssues(context, config, ['sweepDoubles']),
      ...settingIssues(context, config),
    ]),

  initialize: (context, config) => score({ ...context, awards: [] }, config),

  calculate(context, config) {
    const state = score(context, config);
    const entrantsOf = new Map(
      state.competitions.map((c) => [c.id, c.standings.map((s) => s.entrantId)] as const),
    );
    return {
      state,
      results: competitionResults(state.competitions, {
        resultType: 'BINGO_BANGO_BONGO_WIN',
        winnerType: 'PLAYER',
        unitsPerWin: config.unitsPerWin,
        style: POINTS,
      }).map((result) => ({
        ...result,
        metadata: {
          ...result.metadata,
          // Other groups were not in this competition, which statistics need to know.
          entrantIds: entrantsOf.get(String(result.metadata.competitionId)) ?? [],
        },
      })),
      summary: competitionSummary(state.competitions, POINTS, (c, playerId) =>
        pointsBreakdown(context, config, c, playerId),
      ),
    };
  },

  validateCompletion: (context, config) =>
    competitionCompletion(score(context, config).competitions, missingAwards(context, config)),
};
