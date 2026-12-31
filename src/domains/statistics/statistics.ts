import { formatToPar } from '@/domains/scoring/entry';
import type { HoleTally, StatPlayer, StatRound } from './types';

/**
 * Personal and group statistics (DOMAIN_MAP §11, UX_SPEC §35-36). Pure: every number is worked out
 * from finished rounds, given newest first, and nothing is stored. The rules:
 * - A golfer played a round when they have at least one score in it.
 * - Averages, best rounds and head-to-head use full cards only, and never mix 9 and 18 holes.
 * - Hole statistics use every hole with a score. A missing score is never filled in.
 * - A hole whose par nobody set counts for strokes, but never for anything measured against par.
 * - Strokes are read once per round, however many games that round had.
 */

export const RECENT_ROUNDS = 5;

export interface Card {
  round: StatRound;
  holesScored: number;
  gross: number;
  /** Null when a scored hole has no par yet. */
  toPar: number | null;
  /** Every hole of the course has a score. */
  full: boolean;
}

export interface LengthStats {
  courseHoles: number;
  /** Full cards. */
  rounds: number;
  averageGross: number;
  /** Over the full cards whose pars are all set. Null when there are none. */
  averageToPar: number | null;
  toParRounds: number;
  best: Card;
  /** Average to par over the latest rounds, once there are more rounds than that to compare with. */
  recentToPar: number | null;
}

export interface ScoreShare {
  label: string;
  count: number;
  /** 0 to 1 of the holes scored. */
  share: number;
}

export interface ParAverage {
  par: number;
  holes: number;
  averageStrokes: number;
}

export interface PuttingStats {
  /** Holes where putts were entered. */
  holes: number;
  perHole: number;
  /** 0 to 1 of those holes. */
  oneOrFewer: number;
  threeOrMore: number;
  /** Average total over full 18-hole cards with putts on every hole. */
  perRound: number | null;
}

export interface WinRecord {
  won: number;
  /** Decided competitions this golfer was in. Ties and undecided ones are not counted. */
  decided: number;
}

export interface HeadToHead {
  won: number;
  lost: number;
  tied: number;
}

export interface PersonStats {
  personId: string;
  name: string;
  /** Newest first. */
  cards: Card[];
  holesScored: number;
  /** Scored holes left out of everything measured against par. */
  holesWithoutPar: number;
  /** 18 holes first. */
  lengths: LengthStats[];
  scoring: ScoreShare[];
  byPar: ParAverage[];
  /** Null until putts have been entered on a hole. */
  putting: PuttingStats | null;
  wins: WinRecord;
  games: (WinRecord & { gameKey: string })[];
}

const sum = <T>(items: readonly T[], of: (item: T) => number) =>
  items.reduce((total, item) => total + of(item), 0);
const mean = <T>(items: readonly T[], of: (item: T) => number) => sum(items, of) / items.length;
/** Averages are compared as they are shown, so two equal numbers on screen are always level. */
const oneDecimal = (value: number) => Math.round(value * 10) / 10;

export const formatAverage = (value: number): string => oneDecimal(value).toFixed(1);

export function formatAverageToPar(value: number): string {
  const rounded = oneDecimal(value);
  if (rounded === 0) return 'E';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
}

/** "1.4 better than average", from the two averages as shown. */
export function describeTrend(recentToPar: number, averageToPar: number): string {
  const change = oneDecimal(oneDecimal(recentToPar) - oneDecimal(averageToPar));
  if (change === 0) return 'same as the overall average';
  return `${Math.abs(change).toFixed(1)} ${change < 0 ? 'better' : 'worse'} than the overall average`;
}

/** "84 (+12)", or how far a part round got, because totals over fewer holes don't compare. */
export function describeCard(card: Card): string {
  return card.full
    ? card.toPar === null
      ? `${card.gross}`
      : `${card.gross} (${formatToPar(card.toPar)})`
    : `${card.holesScored} of ${card.round.courseHoles} holes`;
}

function cardOf(round: StatRound, player: StatPlayer): Card {
  const holesScored = sum(player.holes, (h) => h.count);
  return {
    round,
    holesScored,
    gross: sum(player.holes, (h) => h.strokes * h.count),
    toPar: player.holes.some((h) => h.par === null)
      ? null
      : sum(player.holes, (h) => (h.strokes - h.par!) * h.count),
    full: holesScored > 0 && holesScored === round.courseHoles,
  };
}

const played = (player: StatPlayer) => player.holes.length > 0;
const playerIn = (round: StatRound, personId: string) =>
  round.players.find((p) => p.personId === personId && played(p));

function lengthStats(cards: readonly Card[], courseHoles: number): LengthStats[] {
  const full = cards.filter((c) => c.full && c.round.courseHoles === courseHoles);
  const [first] = full;
  if (!first) return [];
  const toPars = full.flatMap((c) => c.toPar ?? []);
  const average = (values: number[]) => (values.length > 0 ? mean(values, (v) => v) : null);
  const better = (a: Card, b: Card) =>
    a.gross - b.gross || (a.toPar === null || b.toPar === null ? 0 : a.toPar - b.toPar);
  return [
    {
      courseHoles,
      rounds: full.length,
      averageGross: mean(full, (c) => c.gross),
      averageToPar: average(toPars),
      toParRounds: toPars.length,
      // On equal scores the latest round stands.
      best: full.reduce((best, c) => (better(c, best) < 0 ? c : best), first),
      recentToPar: toPars.length > RECENT_ROUNDS ? average(toPars.slice(0, RECENT_ROUNDS)) : null,
    },
  ];
}

const SCORE_NAMES: { label: string; includes: (toPar: number) => boolean }[] = [
  { label: 'Eagle or better', includes: (d) => d <= -2 },
  { label: 'Birdie', includes: (d) => d === -1 },
  { label: 'Par', includes: (d) => d === 0 },
  { label: 'Bogey', includes: (d) => d === 1 },
  { label: 'Double bogey or worse', includes: (d) => d >= 2 },
];

type KnownTally = HoleTally & { par: number };
const knownPar = (h: HoleTally): h is KnownTally => h.par !== null;

function scoringOf(holes: readonly KnownTally[]): ScoreShare[] {
  const total = sum(holes, (h) => h.count);
  if (total === 0) return [];
  return SCORE_NAMES.map(({ label, includes }) => {
    const count = sum(
      holes.filter((h) => includes(h.strokes - h.par)),
      (h) => h.count,
    );
    return { label, count, share: count / total };
  });
}

function byParOf(holes: readonly KnownTally[]): ParAverage[] {
  const pars = [...new Set(holes.map((h) => h.par))].sort((a, b) => a - b);
  return pars.map((par) => {
    const same = holes.filter((h) => h.par === par);
    const count = sum(same, (h) => h.count);
    return { par, holes: count, averageStrokes: sum(same, (h) => h.strokes * h.count) / count };
  });
}

function puttingOf(entries: readonly { player: StatPlayer; card: Card }[]): PuttingStats | null {
  const all = entries.flatMap((e) => e.player.putts);
  const holes = sum(all, (p) => p.count);
  if (holes === 0) return null;
  const share = (includes: (putts: number) => boolean) =>
    sum(
      all.filter((p) => includes(p.putts)),
      (p) => p.count,
    ) / holes;
  const totalOf = (putts: StatPlayer['putts']) => sum(putts, (p) => p.putts * p.count);
  const full = entries.filter(
    ({ player, card }) =>
      card.full && card.holesScored === 18 && sum(player.putts, (p) => p.count) === 18,
  );
  return {
    holes,
    perHole: totalOf(all) / holes,
    oneOrFewer: share((p) => p <= 1),
    threeOrMore: share((p) => p >= 3),
    perRound: full.length > 0 ? mean(full, (e) => totalOf(e.player.putts)) : null,
  };
}

/** The decided competitions a golfer was in: their own, or their team's. */
function gameRecords(rounds: readonly StatRound[], personId: string): PersonStats['games'] {
  const records = new Map<string, WinRecord>();
  for (const round of rounds) {
    const player = playerIn(round, personId);
    if (!player) continue;
    for (const { gameKey, winnerType, winnerId, entrantIds } of round.results) {
      // Someone who withdrew is not ranked on their own, but their team plays on.
      const entered =
        winnerType === 'TEAM'
          ? player.teamId !== null
          : !player.withdrawn && (entrantIds?.includes(player.roundPlayerId) ?? true);
      if (!entered) continue;
      const record = records.get(gameKey) ?? { won: 0, decided: 0 };
      record.decided += 1;
      if (winnerId === (winnerType === 'TEAM' ? player.teamId : player.roundPlayerId))
        record.won += 1;
      records.set(gameKey, record);
    }
  }
  return [...records]
    .map(([gameKey, record]) => ({ gameKey, ...record }))
    .sort((a, b) => b.decided - a.decided || a.gameKey.localeCompare(b.gameKey));
}

/** Null when this golfer has no scores in any finished round. */
export function buildPersonStats(
  rounds: readonly StatRound[],
  personId: string,
): PersonStats | null {
  const entries = rounds.flatMap((round) => {
    const player = playerIn(round, personId);
    return player ? [{ player, card: cardOf(round, player) }] : [];
  });
  const [latest] = entries;
  if (!latest) return null;
  const cards = entries.map((e) => e.card);
  const all = entries.flatMap((e) => e.player.holes);
  const holes = all.filter(knownPar);
  const games = gameRecords(rounds, personId);
  return {
    personId,
    name: latest.player.name,
    cards,
    holesScored: sum(cards, (c) => c.holesScored),
    holesWithoutPar: sum(all, (h) => h.count) - sum(holes, (h) => h.count),
    lengths: [18, 9].flatMap((n) => lengthStats(cards, n)),
    scoring: scoringOf(holes),
    byPar: byParOf(holes),
    putting: puttingOf(entries),
    wins: { won: sum(games, (g) => g.won), decided: sum(games, (g) => g.decided) },
    games,
  };
}

/** Lower total on the rounds where both have a full card. Null when there are none. */
export function headToHead(
  rounds: readonly StatRound[],
  personId: string,
  opponentId: string,
): HeadToHead | null {
  const record: HeadToHead = { won: 0, lost: 0, tied: 0 };
  for (const round of rounds) {
    const [mine, theirs] = [personId, opponentId].map((id) => {
      const player = playerIn(round, id);
      return player ? cardOf(round, player) : null;
    });
    if (!mine?.full || !theirs?.full) continue;
    if (mine.gross < theirs.gross) record.won += 1;
    else if (mine.gross > theirs.gross) record.lost += 1;
    else record.tied += 1;
  }
  return record.won + record.lost + record.tied > 0 ? record : null;
}

export const STANDINGS_ORDERS = ['AVERAGE', 'WINS', 'ROUNDS'] as const;
export type StandingsOrder = (typeof STANDINGS_ORDERS)[number];

export interface StandingsRow {
  personId: string;
  name: string;
  /** Shared by level golfers (1, 1, 3). Null without a full card when ranking by average. */
  position: number | null;
  value: string;
  detail: string;
}

export interface Standings {
  /** Finished rounds in which anyone has a score. */
  rounds: number;
  /** Round lengths anyone has a full card for, most played first. */
  lengths: number[];
  rows: StandingsRow[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Everyone in these rounds, ranked the way the golfer chose (UX_SPEC §35: no single universal
 * leaderboard). Averages are ranked to par, because rounds are played on different courses.
 * `among` ranks only those golfers; their wins still count everyone they played against.
 */
export function buildStandings(
  rounds: readonly StatRound[],
  order: StandingsOrder,
  courseHoles?: number,
  among?: ReadonlySet<string>,
): Standings {
  const people = [...new Set(rounds.flatMap((r) => r.players.map((p) => p.personId)))]
    .filter((id) => !among || among.has(id))
    .flatMap((id) => buildPersonStats(rounds, id) ?? []);
  const cardsOf = (length: number) =>
    sum(people, (p) => p.lengths.find((l) => l.courseHoles === length)?.rounds ?? 0);
  const lengths = [18, 9].filter((n) => cardsOf(n) > 0).sort((a, b) => cardsOf(b) - cardsOf(a));
  const length = courseHoles ?? lengths[0];
  const total = rounds.filter((r) => r.players.some(played)).length;

  const ranked = people.map((person) => {
    const { won, decided } = person.wins;
    const average = person.lengths.find((l) => l.courseHoles === length);
    const count = person.cards.length;
    switch (order) {
      case 'AVERAGE':
        return {
          person,
          rank: average?.averageToPar == null ? null : oneDecimal(average.averageToPar),
          value: average?.averageToPar == null ? '–' : formatAverageToPar(average.averageToPar),
          detail: average
            ? `Average ${formatAverage(average.averageGross)} over ${plural(average.rounds, 'round')}${average.averageToPar === null ? '. Pars not set' : ''}`
            : `No full ${length ? `${length}-hole ` : ''}round yet`,
        };
      case 'WINS':
        return {
          person,
          rank: -won,
          value: `${won}`,
          detail: decided === 0 ? 'No games decided yet' : `Won ${won} of ${decided} decided`,
        };
      case 'ROUNDS':
        return { person, rank: -count, value: `${count}`, detail: `Played ${count} of ${total}` };
    }
  });
  const ranks = ranked.flatMap((r) => r.rank ?? []);
  const rows = ranked
    .map(({ person, rank, value, detail }) => ({
      personId: person.personId,
      name: person.name,
      position: rank === null ? null : 1 + ranks.filter((other) => other < rank).length,
      value,
      detail,
    }))
    .sort(
      (a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.name.localeCompare(b.name),
    );
  return { rounds: total, lengths, rows };
}
