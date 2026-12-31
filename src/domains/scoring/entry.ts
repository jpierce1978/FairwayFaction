import type { GameAwards } from '@/domains/games/status';
import type { Hole } from '@/domains/courses/types';
import type { RoundPlayer } from '@/domains/rounds/types';
import type { RoundContext } from '@/games/core/types';
import type { HoleId, RoundPlayerId } from '@/types/ids';
import { canScorePlayer, isRoundOpenForScoring, type Scorer } from './access';
import { findAward, type AwardKey, type HoleAward } from './awards';
import { puttChoices, type PuttTracking } from './putts';
import type { ScoreEvent } from './types';
import { MAX_GROSS_SCORE, MIN_GROSS_SCORE } from './validation';

/**
 * Pure logic behind the Live Score screen (UX_SPEC §19–23, SCREEN_CONTRACTS §9).
 * The screen renders ScoreEntryViewModel and holds no golf rules of its own.
 */

/** Highest score offered before the user asks for more. */
const COMMON_MAX = 12;

/** Par-aware one-tap scores (UX_SPEC §20): par 4 gives 3, 4, 5, 6. */
export function likelyScores(par: number): number[] {
  return [par - 1, par, par + 1, par + 2];
}

/** Everything behind "+": the scores that are not one tap away. */
export function otherScores(par: number, includeHigh = false): number[] {
  const likely = new Set(likelyScores(par));
  const max = includeHigh ? MAX_GROSS_SCORE : COMMON_MAX;
  const scores: number[] = [];
  for (let s = MIN_GROSS_SCORE; s <= max; s++) if (!likely.has(s)) scores.push(s);
  return scores;
}

/** "E", "+2", "-1". */
export function formatToPar(toPar: number): string {
  if (toPar === 0) return 'E';
  return toPar > 0 ? `+${toPar}` : `${toPar}`;
}

export function scoreName(gross: number, par: number): string {
  if (gross === 1) return 'Hole in one';
  const names: Record<number, string> = {
    [-3]: 'Albatross',
    [-2]: 'Eagle',
    [-1]: 'Birdie',
    0: 'Par',
    1: 'Bogey',
    2: 'Double bogey',
    3: 'Triple bogey',
  };
  return names[gross - par] ?? `${formatToPar(gross - par)} to par`;
}

/** Null when the hole's par is not set, because "Birdie" would only be a guess. */
export function scoreNameOn(gross: number, hole: Hole): string | null {
  return hole.parIsGuess && gross !== 1 ? null : scoreName(gross, hole.par);
}

export interface ScoringGroup {
  key: string;
  label: string;
  isMine: boolean;
  players: RoundPlayer[];
}

const NO_GROUP = 'ungrouped';

/** Active players split by foursome, in start order. Withdrawn players are never asked for a score. */
export function scoringGroups(context: RoundContext, scorer: Scorer): ScoringGroup[] {
  const byKey = new Map<string, RoundPlayer[]>();
  const active = context.players
    .filter((p) => p.status === 'ACTIVE')
    .sort((a, b) => a.startOrder - b.startOrder);
  for (const player of active) {
    const key = player.scoringGroupId ?? NO_GROUP;
    byKey.set(key, [...(byKey.get(key) ?? []), player]);
  }
  return [...byKey].map(([key, players], i) => {
    const isMine = players.some((p) => p.userId === scorer.userId);
    return { key, players, isMine, label: isMine ? 'My group' : `Group ${i + 1}` };
  });
}

/** The scorer's own foursome (UX_SPEC §23), or the first group for someone who is not playing. */
export function defaultGroup(groups: readonly ScoringGroup[]): ScoringGroup | undefined {
  return groups.find((g) => g.isMine) ?? groups[0];
}

export function sortedHoles(context: RoundContext): Hole[] {
  return [...context.holes].sort((a, b) => a.holeNumber - b.holeNumber);
}

function findScore(context: RoundContext, playerId: RoundPlayerId, holeId: HoleId) {
  return context.scores.find((s) => s.roundPlayerId === playerId && s.holeId === holeId);
}

function isHoleComplete(context: RoundContext, players: readonly RoundPlayer[], holeId: HoleId) {
  return players.length > 0 && players.every((p) => findScore(context, p.id, holeId));
}

/**
 * Where a group picks up when the screen opens: the hole they last scored, or the next
 * unfinished one after it. Working forward from the last score (rather than taking the first
 * empty hole) keeps shotgun starts right. Null when the course has no holes.
 */
export function resumeHole(context: RoundContext, players: readonly RoundPlayer[]): HoleId | null {
  const holes = sortedHoles(context);
  const ids = new Set(players.map((p) => p.id));
  let last = -1;
  let lastAt = '';
  holes.forEach((hole, i) => {
    for (const s of context.scores) {
      if (s.holeId === hole.id && ids.has(s.roundPlayerId) && s.updatedAt >= lastAt) {
        last = i;
        lastAt = s.updatedAt;
      }
    }
  });
  if (last === -1) return holes[0]?.id ?? null;
  for (let step = 0; step < holes.length; step++) {
    const hole = holes[(last + step) % holes.length]!;
    if (!isHoleComplete(context, players, hole.id)) return hole.id;
  }
  return holes[last]!.id;
}

export interface PlayerEntry {
  id: RoundPlayerId;
  name: string;
  /** "E thru 5", "21 strokes thru 5" while a par is missing, or "No scores yet". */
  progress: string;
  /** Set only when the group plays mixed tees; otherwise the header carries it. */
  teeLabel: string | null;
  gross: number | null;
  scoreName: string | null;
  canScore: boolean;
  putts: number | null;
  /** What can be picked now. Null when putts are not being tracked, or the hole has no score yet. */
  puttChoices: number[] | null;
}

export interface AwardOption {
  /** Null is "nobody". */
  playerId: RoundPlayerId | null;
  name: string;
  selected: boolean;
}

export interface AwardEntry {
  key: AwardKey;
  name: string;
  detail: string;
  options: AwardOption[];
}

export interface GameAwardEntry {
  game: string;
  awards: AwardEntry[];
}

/** What the scorer enters besides strokes. Nothing, unless a game or the scorer asks for it. */
export interface EntryExtras {
  puttTracking?: PuttTracking;
  awards?: readonly GameAwards[];
}

export interface HoleOption {
  id: HoleId;
  holeNumber: number;
  complete: boolean;
}

export interface ScoreEntryViewModel {
  hole: Hole;
  /** Null when unknown, or when the group's tees rank the hole differently. */
  handicapIndex: number | null;
  teeLabel: string | null;
  players: PlayerEntry[];
  likelyScores: number[];
  holeComplete: boolean;
  /** Every hole is scored for this group. */
  roundComplete: boolean;
  previous: HoleOption;
  next: HoleOption;
  holes: HoleOption[];
  readOnlyReason: string | null;
  games: GameAwardEntry[];
  /** Awards belong to the whole group, so only someone who scores all of it picks them. */
  canPickAwards: boolean;
  /** Every award on this hole has been picked, or there are none. */
  awardsComplete: boolean;
}

function progressFor(context: RoundContext, playerId: RoundPlayerId): string {
  let thru = 0;
  let toPar = 0;
  let gross = 0;
  let parsKnown = true;
  for (const hole of context.holes) {
    const score = findScore(context, playerId, hole.id);
    if (!score) continue;
    thru += 1;
    gross += score.grossScore;
    toPar += score.grossScore - hole.par;
    if (hole.parIsGuess) parsKnown = false;
  }
  if (thru === 0) return 'No scores yet';
  return `${parsKnown ? formatToPar(toPar) : `${gross} strokes`} thru ${thru}`;
}

function teeInfo(context: RoundContext, player: RoundPlayer, holeId: HoleId) {
  const tee = context.tees.find((t) => t.id === player.teeId);
  const teeHole = context.teeHoles.find(
    (t) => t.courseTeeId === player.teeId && t.holeId === holeId,
  );
  return {
    label: tee ? `${tee.name}${teeHole ? ` • ${teeHole.yardage} yds` : ''}` : null,
    handicapIndex: teeHole?.handicapIndex ?? null,
  };
}

/** The one value every item shares, or null when they differ. */
function shared<T>(values: readonly (T | null)[]): T | null {
  const first = values[0] ?? null;
  return values.every((v) => v === first) ? first : null;
}

/** Null when the hole does not belong to the round's course. */
export function buildScoreEntry(
  context: RoundContext,
  scorer: Scorer,
  group: ScoringGroup,
  holeId: HoleId,
  { puttTracking = 'OFF', awards = [] }: EntryExtras = {},
): ScoreEntryViewModel | null {
  const holes = sortedHoles(context);
  const index = holes.findIndex((h) => h.id === holeId);
  const hole = holes[index];
  if (!hole) return null;

  const options = holes.map((h): HoleOption => ({
    id: h.id,
    holeNumber: h.holeNumber,
    complete: isHoleComplete(context, group.players, h.id),
  }));
  const open = isRoundOpenForScoring(context.round);
  const tees = group.players.map((p) => teeInfo(context, p, hole.id));
  const teeLabel = shared(tees.map((t) => t.label));

  const players = group.players.map((player, i): PlayerEntry => {
    const score = findScore(context, player.id, hole.id);
    const gross = score?.grossScore ?? null;
    const canScore = open && canScorePlayer(context.round, context.players, scorer, player);
    const tracked =
      puttTracking === 'EVERYONE' || (puttTracking === 'ME' && player.userId === scorer.userId);
    return {
      id: player.id,
      name: player.displayNameSnapshot,
      progress: progressFor(context, player.id),
      teeLabel: teeLabel === null ? tees[i]!.label : null,
      gross,
      scoreName: gross === null ? null : scoreNameOn(gross, hole),
      canScore,
      putts: score?.putts ?? null,
      // Saving putts would also confirm a disputed score, so that is settled first.
      puttChoices:
        canScore && tracked && gross !== null && score?.syncStatus !== 'CONFLICT'
          ? puttChoices(gross)
          : null,
    };
  });

  const scoringGroupId = group.players[0]?.scoringGroupId ?? null;
  const games = awards.map(({ game, prompts }): GameAwardEntry => ({
    game,
    awards: prompts.map(({ kind, name, detail }): AwardEntry => {
      const key: AwardKey = { holeId: hole.id, scoringGroupId, kind };
      const award = findAward(context.awards, key);
      return {
        key,
        name,
        detail,
        options: [
          ...group.players.map((p) => ({ playerId: p.id, name: p.displayNameSnapshot })),
          { playerId: null, name: 'Nobody' },
        ].map((o) => ({
          ...o,
          selected: award !== undefined && award.roundPlayerId === o.playerId,
        })),
      };
    }),
  }));

  let readOnlyReason: string | null = null;
  if (context.round.status === 'COMPLETE') {
    readOnlyReason = 'This round is finished. Scores are view only.';
  } else if (!open) {
    readOnlyReason = "This round isn't being played right now. Scores are view only.";
  } else if (!players.some((p) => p.canScore)) {
    readOnlyReason = 'You can view this group. Its players or the organizer enter the scores.';
  }

  return {
    hole,
    handicapIndex: shared(tees.map((t) => t.handicapIndex)),
    teeLabel,
    players,
    likelyScores: likelyScores(hole.par),
    holeComplete: options[index]!.complete,
    roundComplete: options.every((o) => o.complete),
    // Wraps past the last hole so shotgun starts can keep pressing Next.
    previous: options[(index - 1 + options.length) % options.length]!,
    next: options[(index + 1) % options.length]!,
    holes: options,
    readOnlyReason,
    games,
    canPickAwards: players.every((p) => p.canScore),
    awardsComplete: games.every((g) =>
      g.awards.every((a) => findAward(context.awards, a.key) !== undefined),
    ),
  };
}

/** The context after a committed write; `saved` is null when the score was cleared. */
export function applyScore(
  context: RoundContext,
  key: { roundPlayerId: RoundPlayerId; holeId: HoleId },
  saved: ScoreEvent | null,
): RoundContext {
  const others = context.scores.filter(
    (s) => !(s.roundPlayerId === key.roundPlayerId && s.holeId === key.holeId),
  );
  return { ...context, scores: saved ? [...others, saved] : others };
}

/** The context after a committed award change; `saved` is null when it was cleared. */
export function applyAward(
  context: RoundContext,
  key: AwardKey,
  saved: HoleAward | null,
): RoundContext {
  const old = findAward(context.awards, key);
  const others = context.awards.filter((a) => a !== old);
  return { ...context, awards: saved ? [...others, saved] : others };
}
