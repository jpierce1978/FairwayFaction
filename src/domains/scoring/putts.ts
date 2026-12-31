import type { Leaderboard, RoundContext } from '@/games/core/types';

/** Whose putts the scorer wants to enter. Off until they ask for it (UX_SPEC §24). */
export const PUTT_TRACKING = ['OFF', 'ME', 'EVERYONE'] as const;
export type PuttTracking = (typeof PUTT_TRACKING)[number];

export function parsePuttTracking(value: string | null | undefined): PuttTracking {
  return PUTT_TRACKING.find((p) => p === value) ?? 'OFF';
}

/** At least one stroke gets the ball to the green, so putts are always fewer than the score. */
export function puttChoices(gross: number): number[] {
  return Array.from({ length: gross }, (_, i) => i);
}

/**
 * Putting for everyone whose putts were entered, fewest per hole first, so golfers with putts on
 * a different number of holes can still be compared. Null when nobody's were.
 */
export function puttingBoard(context: RoundContext): Leaderboard | null {
  const holes = new Set<string>(context.holes.map((h) => h.id));
  const golfers = [...context.players]
    .filter((p) => p.status === 'ACTIVE')
    .sort((a, b) => a.startOrder - b.startOrder)
    .flatMap((player) => {
      const putts = context.scores.flatMap((s) =>
        s.roundPlayerId === player.id && holes.has(s.holeId) && s.putts !== null ? [s.putts] : [],
      );
      if (putts.length === 0) return [];
      const total = putts.reduce((sum, n) => sum + n, 0);
      return [{ player, putts, total, average: total / putts.length }];
    });
  if (golfers.length === 0) return null;
  const rows = golfers
    .map(({ player, putts, total, average }) => {
      const position = 1 + golfers.filter((g) => g.average < average).length;
      const level = golfers.filter((g) => g.average === average).length > 1;
      const onePutts = putts.filter((n) => n === 1).length;
      const threePutts = putts.filter((n) => n >= 3).length;
      return {
        order: position,
        row: {
          id: player.id,
          position: `${level ? 'T' : ''}${position}`,
          name: player.displayNameSnapshot,
          score: formatPutts(total),
          progress: `${putts.length} ${putts.length === 1 ? 'hole' : 'holes'}`,
          detail: `${average.toFixed(1)} a hole • One-putts ${onePutts} • Three-putts or more ${threePutts}`,
        },
      };
    })
    .sort((a, b) => a.order - b.order)
    .map(({ row }) => row);
  return { id: 'putting', title: null, status: 'Fewest putts a hole first', rows };
}

export const formatPutts = (putts: number): string => `${putts} ${putts === 1 ? 'putt' : 'putts'}`;
