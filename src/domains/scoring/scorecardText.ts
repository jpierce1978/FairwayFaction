import { parOf } from '@/domains/courses/setup';
import type { RoundContext } from '@/games/core/types';
import { formatPutts } from './putts';

/** Every score as plain text, to keep or send. A hole without a score is "-", putts are in brackets. */
export function scorecardText(context: RoundContext): string {
  const holes = [...context.holes].sort((a, b) => a.holeNumber - b.holeNumber);
  const players = [...context.players].sort((a, b) => a.startOrder - b.startOrder);
  const cards = players.map((player) => {
    const scores = holes.map((h) =>
      context.scores.find((s) => s.roundPlayerId === player.id && s.holeId === h.id),
    );
    const entered = scores.flatMap((s) => s ?? []);
    const putted = entered.filter((s) => s.putts !== null);
    const total = entered.reduce((sum, s) => sum + s.grossScore, 0);
    const putts = putted.reduce((sum, s) => sum + (s.putts ?? 0), 0);
    const thru = entered.length === holes.length ? '' : ` after ${entered.length} holes`;
    return [
      `${player.displayNameSnapshot}: ${total}${thru}${putted.length ? `, ${formatPutts(putts)}` : ''}`,
      scores
        .map((s) => (s ? `${s.grossScore}${s.putts === null ? '' : `(${s.putts})`}` : '-'))
        .join(' '),
    ].join('\n');
  });
  return [
    context.course.name,
    `Par: ${holes.map((h) => parOf(h) ?? '?').join(' ')}`,
    ...cards,
  ].join('\n\n');
}
