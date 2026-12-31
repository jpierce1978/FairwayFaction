import type { FactionRole } from '@/domains/factions/types';
import type { GameInstance } from '@/domains/games/types';
import { can, resolveCapabilities } from '@/domains/permissions';
import { formatToPar } from '@/domains/scoring/entry';
import { formatPutts, puttingBoard } from '@/domains/scoring/putts';
import { calculateGames, type GameInstanceOutcome } from '@/games/core/engine';
import type { GameRegistry } from '@/games/core/registry';
import type { Leaderboard, RoundContext } from '@/games/core/types';
import { optionForConfiguration, playableGames } from '@/games/options';
import type { HoleId, RoundPlayerId, UserId } from '@/types/ids';
import type { Round, RoundPlayer } from './types';

/**
 * Pure logic behind Finish Round (UX_SPEC §31-32, SCREEN_CONTRACTS §15-16). A round can be
 * finished with open items, because golfers stop early and ties happen, but only after they
 * have been shown. Nothing here ever fills in a score or picks a winner.
 */

export function canFinishRound(
  round: Round,
  userId: UserId,
  factionRole: FactionRole | null,
): boolean {
  return can(
    resolveCapabilities({ factionRole, isRoundCreator: round.createdBy === userId }),
    'round.finish',
  );
}

/** The hole to open so the golfer can put an item right. */
export interface ScoreTarget {
  roundPlayerId: RoundPlayerId;
  holeId: HoleId;
}

export interface RoundCheckItem {
  id: string;
  /** DONE is fine, OPEN may be accepted as it is, BLOCKED must be fixed first. */
  state: 'DONE' | 'OPEN' | 'BLOCKED';
  message: string;
  fix: ScoreTarget | null;
  /** What the golfer goes there to enter. */
  fixLabel?: string;
}

export interface RoundCheck {
  items: RoundCheckItem[];
  /** Nothing is open or blocked. */
  clean: boolean;
  blocked: boolean;
}

/** [1, 2, 3, 7] → "1–3, 7". */
export function formatHoles(numbers: readonly number[]): string {
  const runs: [number, number][] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const run = runs.at(-1);
    if (run && n === run[1] + 1) run[1] = n;
    else runs.push([n, n]);
  }
  return runs
    .map(([from, to]) => (from === to ? `${from}` : `${from}${to === from + 1 ? ', ' : '–'}${to}`))
    .join(', ');
}

const activePlayers = (context: RoundContext): RoundPlayer[] =>
  context.players.filter((p) => p.status === 'ACTIVE').sort((a, b) => a.startOrder - b.startOrder);

const holesInOrder = (context: RoundContext) =>
  [...context.holes].sort((a, b) => a.holeNumber - b.holeNumber);

function scoreItems(context: RoundContext): RoundCheckItem[] {
  const holes = holesInOrder(context);
  const players = activePlayers(context);
  const items: RoundCheckItem[] = [];

  for (const score of context.scores.filter((s) => s.syncStatus === 'CONFLICT')) {
    const player = context.players.find((p) => p.id === score.roundPlayerId);
    const hole = holes.find((h) => h.id === score.holeId);
    if (!player || !hole) continue;
    items.push({
      id: `conflict:${score.id}`,
      state: 'BLOCKED',
      message: `${player.displayNameSnapshot}'s score on hole ${hole.holeNumber} was entered two different ways. Enter the right one.`,
      fix: { roundPlayerId: player.id, holeId: hole.id },
    });
  }

  if (!context.scores.some((s) => players.some((p) => p.id === s.roundPlayerId))) {
    const [player] = players;
    const [hole] = holes;
    items.push({
      id: 'scores',
      state: 'BLOCKED',
      message: 'No scores have been entered yet.',
      fix: player && hole ? { roundPlayerId: player.id, holeId: hole.id } : null,
    });
    return items;
  }

  const missing = players.flatMap((player): RoundCheckItem[] => {
    const open = holes.filter(
      (h) => !context.scores.some((s) => s.roundPlayerId === player.id && s.holeId === h.id),
    );
    const [first] = open;
    if (!first) return [];
    const name = player.displayNameSnapshot;
    return [
      {
        id: `missing:${player.id}`,
        state: 'OPEN',
        message:
          open.length === holes.length
            ? `${name} has no scores.`
            : `${name} is missing ${open.length === 1 ? 'hole' : 'holes'} ${formatHoles(open.map((h) => h.holeNumber))}.`,
        fix: { roundPlayerId: player.id, holeId: first.id },
      },
    ];
  });
  if (missing.length > 0) return [...items, ...missing];
  return [...items, { id: 'scores', state: 'DONE', message: 'All scores entered', fix: null }];
}

/** One game's outcome, or null when it could not be calculated at all. One bad game never stops a round. */
export function gameOutcome(
  registry: GameRegistry,
  context: RoundContext,
  instance: GameInstance,
): GameInstanceOutcome | null {
  try {
    return calculateGames(registry, context, [instance])[0] ?? null;
  } catch {
    return null;
  }
}

const gameName = (registry: GameRegistry, { gameDefinitionKey: key, ...g }: GameInstance) =>
  registry.has(key, g.gameDefinitionVersion)
    ? registry.get(key, g.gameDefinitionVersion).name
    : 'Game';

/** Why some or all of a game has no winner, in plain words. Empty when everything is decided. */
function undecided(
  outcome: GameInstanceOutcome | null,
): { message: string; fix: ScoreTarget | null }[] {
  const plain = (message: string) => ({ message, fix: null });
  if (outcome?.status === 'UNAVAILABLE')
    return [plain('Needs a newer version of the app. No result.')];
  if (outcome?.status !== 'OK' || !outcome.completion)
    return [plain("Couldn't be worked out. No result.")];
  if (outcome.completion.complete) return [];
  const { issues } = outcome.completion;
  const reasons: { message: string; fix: ScoreTarget | null }[] = issues.some(
    (i) => i.code === 'MISSING_SCORES',
  )
    ? [plain('Scores are missing, so not everything has a winner.')]
    : [];
  for (const issue of issues) {
    if (issue.code === 'MISSING_SCORES') continue;
    // The competition is named by the module, e.g. "Front #2 requires a tiebreak."
    reasons.push({
      message:
        issue.code === 'TIE'
          ? `${issue.message} It counts as a tie, with no winner.`
          : issue.message,
      fix: issue.fix ?? null,
    });
  }
  return reasons;
}

export function buildRoundCheck(
  registry: GameRegistry,
  context: RoundContext,
  instances: readonly GameInstance[],
): RoundCheck {
  const items = scoreItems(context);
  // Before the first score every game is undecided, which says nothing new.
  if (!items.some((i) => i.id === 'scores' && i.state === 'BLOCKED')) {
    for (const instance of instances) {
      const name = gameName(registry, instance);
      const reasons = undecided(gameOutcome(registry, context, instance));
      if (reasons.length === 0) {
        items.push({ id: instance.id, state: 'DONE', message: `${name} complete`, fix: null });
      }
      reasons.forEach(({ message, fix }, i) =>
        items.push({
          id: `${instance.id}:${i}`,
          state: 'OPEN',
          message: `${name}: ${message}`,
          fix,
          fixLabel: 'Pick Points',
        }),
      );
    }
  }
  return {
    items,
    clean: items.every((i) => i.state === 'DONE'),
    blocked: items.some((i) => i.state === 'BLOCKED'),
  };
}

/** What the golfer was shown, so finishing can refuse if anything open is new since then. */
export const openMessages = (check: RoundCheck): string[] =>
  check.items.filter((i) => i.state !== 'DONE').map((i) => i.message);

export interface PlayerResult {
  id: RoundPlayerId;
  name: string;
  /** "82 (+10)", "82" while a par is missing, or "No scores". */
  score: string;
  /** "12 of 18 holes" when the card is not full. */
  note: string | null;
  /** "31 putts", or null when none were entered. */
  putts: string | null;
}

export interface GameResultView {
  id: string;
  name: string;
  /** The variant being played, e.g. "Two best balls, added together". Null when unknown. */
  rules: string | null;
  headline: string;
  /** Everyone's standing in each competition. Empty when the game could not be worked out. */
  boards: Leaderboard[];
  notes: string[];
}

export interface RoundResults {
  courseName: string;
  playedAt: string | null;
  players: PlayerResult[];
  teams: string[];
  games: GameResultView[];
  /** A hole has no par yet, so scores to par are left out. */
  parsMissing: boolean;
  /** Null when no putts were entered. */
  putting: Leaderboard | null;
}

/** Finished cards first, lowest first. Part rounds follow, in start order, because totals over different holes don't compare. */
function playerResults(context: RoundContext): PlayerResult[] {
  const holeOf = new Map(context.holes.map((h) => [h.id, h] as const));
  const holeCount = context.holes.length;
  return activePlayers(context)
    .map((player) => {
      const scores = context.scores.filter(
        (s) => s.roundPlayerId === player.id && holeOf.has(s.holeId),
      );
      const gross = scores.reduce((sum, s) => sum + s.grossScore, 0);
      const played = scores.map((s) => holeOf.get(s.holeId)!);
      const toPar = played.some((h) => h.parIsGuess)
        ? null
        : gross - played.reduce((sum, h) => sum + h.par, 0);
      const putted = scores.filter((s) => s.putts !== null);
      const total = formatPutts(putted.reduce((sum, s) => sum + (s.putts ?? 0), 0));
      const holes = putted.length === 1 ? '1 hole' : `${putted.length} holes`;
      const putts =
        putted.length === 0
          ? null
          : putted.length === scores.length
            ? total
            : `${total} on ${holes}`;
      return {
        player,
        putts,
        thru: scores.length,
        gross,
        toPar,
        full: scores.length === holeCount,
      };
    })
    .sort((a, b) => (a.full && b.full ? a.gross - b.gross : Number(b.full) - Number(a.full)))
    .map(({ player, putts, thru, gross, toPar, full }) => ({
      id: player.id,
      name: player.displayNameSnapshot,
      score:
        thru === 0 ? 'No scores' : toPar === null ? `${gross}` : `${gross} (${formatToPar(toPar)})`,
      note: full || thru === 0 ? null : `${thru} of ${holeCount} holes`,
      putts,
    }));
}

/** Every game in the module's own words, whether the round is being played or finished. */
export function buildRoundGames(
  registry: GameRegistry,
  context: RoundContext,
  instances: readonly GameInstance[],
): GameResultView[] {
  const playable = playableGames(registry);
  return instances.map((instance) => {
    const outcome = gameOutcome(registry, context, instance);
    const options = playable.find((g) => g.module.key === instance.gameDefinitionKey)?.options;
    return {
      id: instance.id,
      name: gameName(registry, instance),
      rules: optionForConfiguration(options ?? [], instance.configuration)?.label ?? null,
      headline: outcome?.summary?.headline ?? 'No result',
      boards: outcome?.summary?.boards ?? [],
      notes: undecided(outcome).map((r) => r.message),
    };
  });
}

/** Everything Results shows. Games speak in their own words; nothing is ranked or decided here. */
export function buildRoundResults(
  registry: GameRegistry,
  context: RoundContext,
  instances: readonly GameInstance[],
): RoundResults {
  const nameOf = new Map(context.players.map((p) => [p.id, p.displayNameSnapshot] as const));
  return {
    courseName: context.course.name,
    playedAt: context.round.startedAt ?? context.round.completedAt,
    players: playerResults(context),
    teams: context.teams.map((team) => {
      const members = context.teamMembers.filter((m) => m.teamId === team.id);
      return `${team.name}: ${members.map((m) => nameOf.get(m.roundPlayerId)).join(', ')}`;
    }),
    games: buildRoundGames(registry, context, instances),
    parsMissing: context.holes.some((h) => h.parIsGuess),
    putting: puttingBoard(context),
  };
}
