import type { FactionId, RoundId, ScheduledRoundId } from '@/types/ids';
import type { IsoTimestamp } from '@/types/common';

/** SCREEN_CONTRACTS §1 "Required Data" for Home. */
export interface HomeData {
  currentUser: { displayName: string };
  activeRound: {
    roundId: RoundId;
    factionName: string | null;
    courseName: string;
    currentHole: number;
  } | null;
  nextRound: {
    scheduledRoundId: ScheduledRoundId;
    factionName: string;
    scheduledAt: IsoTimestamp;
    courseName: string;
    playerCount: number;
  } | null;
  factions: { id: FactionId; name: string; subtitle: string }[];
  recentRounds: {
    roundId: RoundId;
    date: IsoTimestamp;
    courseName: string;
    gross: number | null;
    summary: string;
  }[];
  /** When this snapshot was last refreshed from the cloud. */
  lastUpdated: IsoTimestamp;
}

/** One line of Home's recent rounds. A part round shows how far it got, never a total. */
export function describeRecentRound(round: {
  id: RoundId;
  courseName: string;
  playedAt: IsoTimestamp;
  courseHoles: number;
  holesScored: number;
  gross: number;
  wins: number;
}): HomeData['recentRounds'][number] {
  const full = round.holesScored === round.courseHoles;
  const wins = round.wins === 0 ? null : round.wins === 1 ? '1 win' : `${round.wins} wins`;
  const holes =
    full || round.holesScored === 0
      ? `${round.courseHoles} holes`
      : `${round.holesScored} of ${round.courseHoles} holes`;
  return {
    roundId: round.id,
    date: round.playedAt,
    courseName: round.courseName,
    gross: full ? round.gross : null,
    summary: [holes, wins].filter(Boolean).join(' • '),
  };
}

export type HomeHero =
  | { kind: 'ACTIVE_ROUND'; roundId: RoundId; title: string; subtitle: string }
  | {
      kind: 'UPCOMING_ROUND';
      scheduledRoundId: ScheduledRoundId;
      title: string;
      whenLabel: string;
      courseName: string;
      playerCount: number;
    }
  | { kind: 'NONE' };

export interface HomeViewModel {
  greeting: string;
  hero: HomeHero;
  factions: HomeData['factions'];
  recentRounds: HomeData['recentRounds'];
  /** "Last updated …" shown only when data is older than the stale threshold. */
  staleSince: IsoTimestamp | null;
}

export const STALE_AFTER_MS = 60 * 60 * 1000;

export function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function formatWhen(iso: IsoTimestamp, now: Date): string {
  const when = new Date(iso);
  const time = when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const sameDay = when.toDateString() === now.toDateString();
  if (sameDay) return `Today • ${time}`;
  const day = when.toLocaleDateString('en-US', { weekday: 'long' });
  return `${day} • ${time}`;
}

/**
 * Home priority order (SCREEN_CONTRACTS §1): active round, then upcoming round,
 * then group activity, then recent history. Pure so it is testable without a UI.
 */
export function buildHomeViewModel(data: HomeData, now: Date = new Date()): HomeViewModel {
  let hero: HomeHero = { kind: 'NONE' };
  if (data.activeRound) {
    hero = {
      kind: 'ACTIVE_ROUND',
      roundId: data.activeRound.roundId,
      title: data.activeRound.factionName ?? data.activeRound.courseName,
      subtitle: `Hole ${data.activeRound.currentHole}`,
    };
  } else if (data.nextRound) {
    hero = {
      kind: 'UPCOMING_ROUND',
      scheduledRoundId: data.nextRound.scheduledRoundId,
      title: data.nextRound.factionName,
      whenLabel: formatWhen(data.nextRound.scheduledAt, now),
      courseName: data.nextRound.courseName,
      playerCount: data.nextRound.playerCount,
    };
  }
  const stale = now.getTime() - new Date(data.lastUpdated).getTime() > STALE_AFTER_MS;
  return {
    greeting: `${greetingFor(now)}, ${data.currentUser.displayName}`,
    hero,
    factions: data.factions,
    recentRounds: data.recentRounds,
    staleSince: stale ? data.lastUpdated : null,
  };
}
