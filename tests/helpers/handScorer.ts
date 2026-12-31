/**
 * A second, separate scorekeeper for simulations. It works from paper cards the way a golfer
 * would, using only the written rules in docs/DECISIONS.md (D-23, D-24, D-63). It must never
 * import from src: sharing code with the app would let both be wrong in the same way.
 */

export type Card = readonly (number | null)[];
export type AwardName = 'FIRST_ON_GREEN' | 'CLOSEST_TO_PIN' | 'FIRST_IN_HOLE';
/** Missing: not picked. Null: nobody. */
export type HoleAwards = Partial<Record<AwardName, string | null>>;

export interface PaperRound {
  pars: readonly number[];
  cards: Record<string, Card>;
  /** Player names, team by team. */
  teams: string[][];
  /** Player names, playing group by playing group. */
  groups: string[][];
  /** For each playing group, hole by hole. */
  awards: HoleAwards[][];
}

export interface PaperResult {
  total: Record<string, number>;
  thru: Record<string, number>;
  winner: string | null;
  lastHoles: number | null;
  tied: string[];
}

type Row = (number | null)[];

function decide(
  rows: Record<string, Row>,
  low: boolean,
  options: { countback?: boolean; settled?: boolean } = {},
): PaperResult {
  const names = Object.keys(rows);
  const add = (row: Row) => row.reduce<number>((a, b) => a + (b ?? 0), 0);
  const result: PaperResult = { total: {}, thru: {}, winner: null, lastHoles: null, tied: [] };
  for (const n of names) {
    result.total[n] = add(rows[n]!);
    result.thru[n] = rows[n]!.filter((v) => v !== null).length;
  }
  const allIn = names.every((n) => !rows[n]!.includes(null)) && options.settled !== false;
  if (!allIn || names.length < 2) return result;

  const leadersOver = (among: string[], count: number) => {
    const sums = among.map((n) => add(rows[n]!.slice(rows[n]!.length - count)));
    const target = low ? Math.min(...sums) : Math.max(...sums);
    return among.filter((_, i) => sums[i] === target);
  };
  let left = leadersOver(names, rows[names[0]!]!.length);
  if (left.length > 1 && options.countback) {
    for (const count of [6, 3, 1]) {
      left = leadersOver(left, count);
      if (left.length === 1) {
        result.lastHoles = count;
        break;
      }
    }
  }
  if (left.length === 1) result.winner = left[0]!;
  else result.tied = left;
  return result;
}

const mapRows = (
  cards: Record<string, Card>,
  of: (strokes: number, par: number) => number,
  pars: readonly number[],
) =>
  Object.fromEntries(
    Object.entries(cards).map(([n, card]) => [
      n,
      card.map((s, i) => (s === null ? null : of(s, pars[i]!))),
    ]),
  );

export const strokePlay = (r: PaperRound) =>
  decide(
    mapRows(r.cards, (s) => s, r.pars),
    true,
  );

export function stableford(r: PaperRound, table: 'modified' | 'traditional'): PaperResult {
  const points = (strokes: number, par: number) => {
    const d = strokes - par;
    if (table === 'traditional') return d >= 2 ? 0 : d <= -3 ? 5 : 2 - d;
    // Par is 2 and each stroke either way is 2 more or less, stopping at 8 for three under.
    return Math.min(8, 2 - 2 * d);
  };
  return decide(mapRows(r.cards, points, r.pars), false);
}

/** One row per team: its nth lowest score on each hole, or null until the whole team is in. */
function teamBall(r: PaperRound, nth: number, from: number, to: number): Record<string, Row> {
  return Object.fromEntries(
    r.teams.map((team, t) => [
      `Team ${t + 1}`,
      r.pars.slice(from, to).map((_, i) => {
        const all = team.map((n) => r.cards[n]![from + i]!);
        if (all.some((s) => s === null)) return null;
        return [...all].sort((a, b) => a - b)[nth]!;
      }),
    ]),
  );
}

export const oneBall = (r: PaperRound) => decide(teamBall(r, 0, 0, r.pars.length), true);

export function twoBalls(r: PaperRound): PaperResult {
  const low = teamBall(r, 0, 0, r.pars.length);
  const second = teamBall(r, 1, 0, r.pars.length);
  const rows = Object.fromEntries(
    Object.keys(low).map((t) => [
      t,
      low[t]!.map((s, i) => (s === null ? null : s + second[t]![i]!)),
    ]),
  );
  return decide(rows, true);
}

/** Front #1, Front #2, Back #1, Back #2. */
export const twoLowBalls = (r: PaperRound): PaperResult[] =>
  [0, 9].flatMap((from) =>
    [0, 1].map((nth) => decide(teamBall(r, nth, from, from + 9), true, { countback: true })),
  );

/** One result per playing group. */
export const bingoBangoBongo = (r: PaperRound, sweepDoubles: boolean): PaperResult[] =>
  r.groups.map((group, g) => {
    const holes = r.awards[g]!;
    const rows = Object.fromEntries(
      group.map((name) => [
        name,
        holes.map((hole) => {
          const picked = Object.values(hole);
          if (picked.length === 0) return null;
          const won = picked.filter((p) => p === name).length;
          return won === 3 && sweepDoubles ? 6 : won;
        }),
      ]),
    );
    return decide(rows, false, { settled: holes.every((h) => Object.keys(h).length === 3) });
  });
