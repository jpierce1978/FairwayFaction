import type { GameAwards } from '@/domains/games/status';
import { canScorePlayer, isRoundOpenForScoring, type Scorer } from '@/domains/scoring/access';
import { findAward } from '@/domains/scoring/awards';
import type { AwardChange, RoundChange, ScoreChange } from '@/domains/scoring/changes';
import { scoreNameOn, sortedHoles, type ScoringGroup } from '@/domains/scoring/entry';
import { formatPutts } from '@/domains/scoring/putts';
import type { ScoreEvent } from '@/domains/scoring/types';
import { validateScoreInput } from '@/domains/scoring/validation';
import type { RoundContext } from '@/games/core/types';
import type { HoleId } from '@/types/ids';
import type { CommandPreview, PreviewLine } from './preview';
import { parseScoreCommand, type ScoreCommandRound, type SpokenEntry } from './scoreCommand';
import { listNames } from './words';

/** A checked command: what it would change, against the scores it was checked with. */
export interface ScorePlan extends CommandPreview {
  changes: RoundChange[];
}

export interface PlanInput {
  context: RoundContext;
  scorer: Scorer;
  /** The group and hole on screen, which "everyone" and an unnamed hole mean. */
  group: ScoringGroup;
  holeId: HoleId;
  awards: readonly GameAwards[];
}

/** Works out what a spoken command would change. Changes nothing itself. */
export function planScoreCommand(text: string, input: PlanInput): ScorePlan {
  const { context, scorer, group, awards } = input;
  const holes = sortedHoles(context);
  const active = context.players.filter((p) => p.status === 'ACTIVE');
  const prompts = awards.flatMap((g) => g.prompts);
  const round: ScoreCommandRound = {
    players: active.map((p) => ({ id: p.id, name: p.displayNameSnapshot })),
    groupPlayerIds: group.players.map((p) => p.id),
    myId: active.find((p) => p.userId === scorer.userId)?.id ?? null,
    teams: context.teams.map((team) => ({
      number: team.displayOrder + 1,
      playerIds: active
        .filter((p) =>
          context.teamMembers.some((m) => m.teamId === team.id && m.roundPlayerId === p.id),
        )
        .map((p) => p.id),
    })),
    holes: holes.map((h) => h.holeNumber),
    currentHole: holes.find((h) => h.id === input.holeId)?.holeNumber ?? 1,
    awards: prompts,
  };
  const command = parseScoreCommand(text, round);
  const problems = [...command.problems];
  const lines: PreviewLine[] = [];
  const changes: RoundChange[] = [];

  if (!isRoundOpenForScoring(context.round)) problems.push('This round is not open for scoring.');
  const playerOf = (id: string) => active.find((p) => p.id === id)!;
  const holeOf = (n: number) => holes.find((h) => h.holeNumber === n)!;
  const mayScore = (id: string) =>
    canScorePlayer(context.round, context.players, scorer, playerOf(id));

  const refused = new Set<string>();
  const add = (line: PreviewLine, change: RoundChange, same: boolean) => {
    lines.push(same ? { ...line, was: 'already saved' } : line);
    if (!same) changes.push(change);
  };

  const planScore = (entry: SpokenEntry) => {
    const player = playerOf(entry.playerId);
    const name = player.displayNameSnapshot;
    if (!mayScore(player.id)) {
      refused.add(name);
      return;
    }
    const hole = holeOf(entry.hole);
    const key = { roundPlayerId: player.id, holeId: hole.id };
    const was =
      context.scores.find((s) => s.roundPlayerId === player.id && s.holeId === hole.id) ?? null;
    const line = {
      key: `${player.id}:${hole.id}`,
      title: name,
      was: was && `was ${describe(was)}`,
    };
    const where = `Hole ${hole.holeNumber}`;

    if (entry.gross === null) {
      add({ ...line, detail: `${where}: no score` }, { kind: 'score', key, was, next: null }, !was);
      return;
    }
    const { gross } = entry;
    if (gross === undefined && (!was || was.syncStatus === 'CONFLICT')) {
      problems.push(`Say ${name}'s score on hole ${hole.holeNumber} along with the putts.`);
      return;
    }
    if (gross && 'toPar' in gross && hole.parIsGuess) {
      problems.push(
        `The par of hole ${hole.holeNumber} isn't set. Say the number of strokes instead.`,
      );
      return;
    }
    const grossScore =
      gross === undefined
        ? was!.grossScore
        : 'strokes' in gross
          ? gross.strokes
          : hole.par + gross.toPar;
    const checked = validateScoreInput({ grossScore, putts: entry.putts });
    if (!checked.valid) {
      problems.push(`${name}, hole ${hole.holeNumber}: ${checked.issues[0]?.message}`);
      return;
    }
    // As on the scorecard: putts left unsaid stay, unless they no longer fit the score.
    const kept = was?.putts != null && was.putts < grossScore ? was.putts : null;
    const putts = entry.putts === undefined ? kept : entry.putts;
    const change: ScoreChange = { kind: 'score', key, was, next: { grossScore, putts } };
    const called = scoreNameOn(grossScore, hole);
    const detail = `${where}: ${grossScore}${called ? ` (${called})` : ''}${putts === null ? '' : `, ${formatPutts(putts)}`}`;
    const same =
      was !== null &&
      was.syncStatus !== 'CONFLICT' &&
      was.grossScore === grossScore &&
      was.putts === putts;
    add({ ...line, detail }, change, same);
  };
  command.entries.forEach(planScore);

  for (const { kind, playerId, hole: number } of command.awards) {
    const prompt = prompts.find((p) => p.kind === kind);
    if (!prompt) {
      problems.push('No game in this round uses those points.');
      continue;
    }
    const scoringGroupId = (playerId === null ? group.players[0] : playerOf(playerId))
      ?.scoringGroupId;
    // Points belong to the whole group, so only someone who scores all of it gives them.
    const blocked = active.filter((p) => p.scoringGroupId === scoringGroupId && !mayScore(p.id));
    if (scoringGroupId === undefined || blocked.length > 0) {
      blocked.forEach((p) => refused.add(p.displayNameSnapshot));
      continue;
    }
    const hole = holeOf(number);
    const key = { holeId: hole.id, scoringGroupId, kind };
    const was = findAward(context.awards, key) ?? null;
    const nameOf = (id: string | null) =>
      context.players.find((p) => p.id === id)?.displayNameSnapshot ?? 'Nobody';
    const winner = playerId === null ? null : playerOf(playerId).id;
    const change: AwardChange = { kind: 'award', key, was, next: { roundPlayerId: winner } };
    add(
      {
        key: `${kind}:${hole.id}:${scoringGroupId}`,
        title: prompt.name,
        detail: `Hole ${number}: ${nameOf(winner)}`,
        was: was && `was ${nameOf(was.roundPlayerId)}`,
      },
      change,
      was !== null && was.roundPlayerId === winner,
    );
  }

  if (refused.size > 0)
    problems.push(
      `You can't enter scores for ${listNames([...refused], 'or')}. Their group or the organizer does.`,
    );
  const unique = [...new Set(problems)];
  return {
    lines,
    changes,
    problems: unique,
    notes: command.notes,
    canSave: unique.length === 0 && changes.length > 0,
  };
}

const describe = (score: ScoreEvent) =>
  score.putts === null ? `${score.grossScore}` : `${score.grossScore}, ${formatPutts(score.putts)}`;
