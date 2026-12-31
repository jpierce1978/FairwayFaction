import { DISPLAY_NAME_MAX_LENGTH } from '@/domains/auth/validation';
import type { CourseDetails } from '@/domains/courses/setup';
import type { FactionDetails } from '@/domains/factions/roster';
import type { GameInstance } from '@/domains/games/types';
import type { GameRegistry } from '@/games/core/registry';
import type { RoundContext } from '@/games/core/types';
import { optionForConfiguration, playableGames, type PlayableGame } from '@/games/options';
import type { IsoTimestamp } from '@/types/common';
import {
  asId,
  type FactionId,
  type GameInstanceId,
  type GuestProfileId,
  type RoundId,
  type RoundPlayerId,
  type RoundTeamId,
  type ScoringGroupId,
  type UserId,
} from '@/types/ids';
import { fromIssues, mergeValidation, type ValidationResult } from '@/types/validation';
import { validateRoundStart } from './startCondition';
import type { GuestProfile, Round, RoundPlayer, RoundTeam, RoundTeamMember } from './types';
import { validateTeamStructure } from './validation';

/**
 * Pure logic behind Start Round (UX_SPEC §13-17, SCREEN_CONTRACTS §4-8). A RoundSetup is what
 * the golfer has chosen so far; `buildRound` turns it into the rows of a real round.
 */

export interface SetupPlayer {
  /** The user or guest id, so the same person is recognised from round to round. */
  key: string;
  name: string;
  userId: UserId | null;
  guestProfileId: GuestProfileId | null;
  handicapIndex: number | null;
}

/** Player keys, bucket by bucket (teams, or groups playing together). */
export type Buckets = string[][];

export interface RoundSetup {
  /** The saved group this round counts for, if any. */
  factionId: FactionId | null;
  course: CourseDetails | null;
  /** Everyone playing, in start order. */
  players: SetupPlayer[];
  games: { key: string; optionId: string }[];
  /** Null until the golfer changes them; read them with `teamsOf` and `groupsOf`. */
  teams: Buckets | null;
  groups: Buckets | null;
}

export const GROUP_SIZE = 4;

export function emptySetup(me: SetupPlayer): RoundSetup {
  return { factionId: null, course: null, players: [me], games: [], teams: null, groups: null };
}

export function memberPlayer(
  userId: UserId,
  name: string,
  handicapIndex: number | null,
): SetupPlayer {
  return { key: userId, name, userId, guestProfileId: null, handicapIndex };
}

export function guestPlayer(id: string, name: string): SetupPlayer {
  const guestProfileId = asId<'GuestProfileId'>(id);
  return { key: id, name, userId: null, guestProfileId, handicapIndex: null };
}

/** The same course, people and games as an earlier round (UX_SPEC §2.1, "Anything different today?"). */
export function setupFromRound(
  context: RoundContext,
  instances: readonly GameInstance[],
  me: SetupPlayer,
  registry: GameRegistry,
): RoundSetup {
  const players = [...context.players]
    .sort((a, b) => a.startOrder - b.startOrder)
    .flatMap((p) => {
      if (p.userId === me.userId) return [me];
      return p.guestProfileId ? [guestPlayer(p.guestProfileId, p.displayNameSnapshot)] : [];
    });
  const playable = playableGames(registry);
  const games = instances.flatMap((instance) => {
    const game = playable.find((g) => g.module.key === instance.gameDefinitionKey);
    // Rules that no longer match are left out instead of quietly swapped for others.
    const option = game && optionForConfiguration(game.options, instance.configuration);
    return option ? [{ key: instance.gameDefinitionKey, optionId: option.id }] : [];
  });
  const holes = [...context.holes].sort((a, b) => a.holeNumber - b.holeNumber);
  // An unnamed Quick Round could have been anywhere, so the next one asks where.
  const course = context.course.isQuick ? null : { course: context.course, holes };
  return {
    factionId: context.round.factionId,
    course,
    players,
    games,
    teams: null,
    groups: null,
  };
}

/**
 * A saved group's usual round (UX_SPEC §13.1): its home course, or else the last one it played,
 * the games from that round, and whoever played then. Golfers added to the group since are in,
 * and visitors are not. A group's first round starts with everyone in it.
 */
export function setupForFaction(
  { faction, roster }: Pick<FactionDetails, 'faction' | 'roster'>,
  last: { context: RoundContext; instances: readonly GameInstance[] } | null,
  courses: readonly CourseDetails[],
  me: SetupPlayer,
  registry: GameRegistry,
): RoundSetup {
  const golfers = roster.map(({ addedAt, ...golfer }) => ({
    addedAt,
    golfer: golfer.key === me.key ? me : golfer,
  }));
  const home = courses.find((c) => c.course.id === faction.homeCourseId) ?? null;
  const setup = last ? setupFromRound(last.context, last.instances, me, registry) : emptySetup(me);
  const { players = [], round } = last?.context ?? {};
  const playedLast = new Set<string | null>(players.map((p) => p.userId ?? p.guestProfileId));
  const regulars = golfers.filter(
    ({ golfer, addedAt }) => playedLast.has(golfer.key) || addedAt > (round?.startedAt ?? ''),
  );
  return {
    ...setup,
    factionId: faction.id,
    course: home ? { course: home.course, holes: home.holes } : setup.course,
    players: (regulars.length > 0 ? regulars : golfers).map((g) => g.golfer),
  };
}

export function isPlaying(setup: RoundSetup, key: string): boolean {
  return setup.players.some((p) => p.key === key);
}

export function togglePlayer(setup: RoundSetup, player: SetupPlayer): RoundSetup {
  const players = isPlaying(setup, player.key)
    ? setup.players.filter((p) => p.key !== player.key)
    : [...setup.players, player];
  return { ...setup, players };
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const GUEST_NAME_TAKEN_HINT = 'Add an initial to tell them apart.';

/** Someone already known by this name is reused, so a regular guest never becomes two people. */
export function resolveGuest(
  { players }: Pick<RoundSetup, 'players'>,
  known: readonly SetupPlayer[],
  typed: string,
  generateId: () => string,
  alreadyIn = 'already playing',
): { ok: true; player: SetupPlayer } | { ok: false; message: string } {
  const name = typed.trim();
  if (name.length === 0) return { ok: false, message: "Enter the guest's name." };
  if (name.length > DISPLAY_NAME_MAX_LENGTH) {
    return { ok: false, message: `Keep it to ${DISPLAY_NAME_MAX_LENGTH} characters or fewer.` };
  }
  if (players.some((p) => sameName(p.name, name))) {
    return {
      ok: false,
      message: `${name} is ${alreadyIn}. ${GUEST_NAME_TAKEN_HINT}`,
    };
  }
  const existing = known.find((p) => sameName(p.name, name));
  return { ok: true, player: existing ?? guestPlayer(generateId(), name) };
}

/** Several names at once, as typed or dictated: "Paul, Leah and Sam". */
export function splitNames(typed: string): string[] {
  const names = typed
    .split(/[,;\n]|\sand\s|\s&\s/i)
    .map((name) => name.replace(/^\s*and\s+/i, '').trim())
    .filter(Boolean);
  return names.length > 0 ? names : [''];
}

export function toggleGame(setup: RoundSetup, game: PlayableGame): RoundSetup {
  const { key } = game.module;
  const games = setup.games.some((g) => g.key === key)
    ? setup.games.filter((g) => g.key !== key)
    : [...setup.games, { key, optionId: game.options[0].id }];
  return { ...setup, games };
}

export function chooseOption(setup: RoundSetup, key: string, optionId: string): RoundSetup {
  return { ...setup, games: setup.games.map((g) => (g.key === key ? { key, optionId } : g)) };
}

/** Splits in order into `count` buckets whose sizes differ by at most one. */
function split(keys: readonly string[], count: number): Buckets {
  const buckets: Buckets = [];
  let from = 0;
  for (let i = 0; i < count; i++) {
    const to = from + Math.ceil((keys.length - from) / (count - i));
    buckets.push(keys.slice(from, to));
    from = to;
  }
  return buckets.filter((b) => b.length > 0);
}

/** A golfer's own arrangement survives late changes: leavers drop out and newcomers join the smallest bucket. */
function arrange(chosen: Buckets | null, keys: readonly string[], automatic: number): Buckets {
  if (!chosen) return split(keys, automatic);
  const buckets = chosen.map((b) => b.filter((k) => keys.includes(k))).filter((b) => b.length > 0);
  const placed = new Set(buckets.flat());
  for (const key of keys.filter((k) => !placed.has(k))) {
    const smallest = [...buckets].sort((a, b) => a.length - b.length)[0];
    if (smallest) smallest.push(key);
    else buckets.push([key]);
  }
  return buckets;
}

const keysOf = (setup: RoundSetup) => setup.players.map((p) => p.key);
const groupCount = (setup: RoundSetup) => Math.ceil(setup.players.length / GROUP_SIZE);

/** Who plays together: foursomes unless the golfer arranged them. */
export function groupsOf(setup: RoundSetup): Buckets {
  return arrange(setup.groups, keysOf(setup), groupCount(setup));
}

/** Two teams for a single foursome, otherwise one team per foursome, unless the golfer arranged them. */
export function teamsOf(setup: RoundSetup): Buckets {
  return arrange(setup.teams, keysOf(setup), Math.max(2, groupCount(setup)));
}

/** Moves one player. An index past the end starts a new bucket; emptied buckets disappear. */
export function moveTo(buckets: Buckets, key: string, index: number): Buckets {
  const next = buckets.map((b) => b.filter((k) => k !== key));
  if (index < next.length) next[index]!.push(key);
  else next.push([key]);
  return next.filter((b) => b.length > 0);
}

/** Deals everyone again into the same number of buckets, as evenly as possible. */
export function randomize(buckets: Buckets, random: () => number = Math.random): Buckets {
  const keys = buckets.flat();
  for (let i = keys.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [keys[i], keys[j]] = [keys[j]!, keys[i]!];
  }
  return split(keys, buckets.length);
}

export function needsTeams(setup: RoundSetup, registry: GameRegistry): boolean {
  return setup.games.some(
    ({ key }) => registry.has(key) && registry.get(key).capabilities.includes('TEAMS'),
  );
}

/** Everything `RoundRepository.startRound` saves. */
export interface NewRound {
  context: RoundContext;
  guests: GuestProfile[];
  instances: GameInstance[];
}

export interface BuildRoundOptions {
  registry: GameRegistry;
  userId: UserId;
  generateId: () => string;
  now: IsoTimestamp;
}

export function buildRound(
  setup: RoundSetup & { course: CourseDetails },
  { registry, userId, generateId, now }: BuildRoundOptions,
): NewRound {
  const roundId: RoundId = asId<'RoundId'>(generateId());
  const { course, holes } = setup.course;
  const round: Round = {
    id: roundId,
    factionId: setup.factionId,
    scheduledRoundId: null,
    courseId: course.id,
    startedAt: now,
    completedAt: null,
    status: 'ACTIVE',
    createdBy: userId,
    localVersion: 1,
    cloudVersion: 0,
  };

  const groupIdOf = new Map<string, ScoringGroupId>();
  for (const group of groupsOf(setup)) {
    const id = asId<'ScoringGroupId'>(generateId());
    group.forEach((key) => groupIdOf.set(key, id));
  }
  // Start order follows the groups, so the first group is always "Group 1" when scoring.
  const byKey = new Map(setup.players.map((p) => [p.key, p] as const));
  const ordered = groupsOf(setup)
    .flat()
    .map((key) => byKey.get(key)!);
  const playerIdOf = new Map<string, RoundPlayerId>();
  const players = ordered.map((p, startOrder): RoundPlayer => {
    const id = asId<'RoundPlayerId'>(generateId());
    playerIdOf.set(p.key, id);
    return {
      id,
      roundId,
      userId: p.userId,
      guestProfileId: p.guestProfileId,
      displayNameSnapshot: p.name,
      teeId: null,
      handicapSnapshot: p.handicapIndex,
      scoringGroupId: groupIdOf.get(p.key) ?? null,
      startOrder,
      status: 'ACTIVE',
    };
  });

  const teams: RoundTeam[] = [];
  const teamMembers: RoundTeamMember[] = [];
  if (needsTeams(setup, registry)) {
    teamsOf(setup).forEach((keys, displayOrder) => {
      const id: RoundTeamId = asId<'RoundTeamId'>(generateId());
      teams.push({ id, roundId, name: `Team ${displayOrder + 1}`, displayOrder });
      keys.forEach((key) => teamMembers.push({ teamId: id, roundPlayerId: playerIdOf.get(key)! }));
    });
  }

  const playable = playableGames(registry);
  const instances = setup.games.flatMap(({ key, optionId }): GameInstance[] => {
    const game = playable.find((g) => g.module.key === key);
    const option = game?.options.find((o) => o.id === optionId);
    if (!game || !option) return [];
    return [
      {
        id: asId<'GameInstanceId'>(generateId()) as GameInstanceId,
        roundId,
        gameDefinitionKey: key,
        gameDefinitionVersion: game.module.version,
        presetId: null,
        configuration: option.configuration,
        status: 'ACTIVE',
      },
    ];
  });

  return {
    context: {
      round,
      course,
      holes,
      tees: [],
      teeHoles: [],
      players,
      teams,
      teamMembers,
      scores: [],
      awards: [],
    },
    guests: setup.players.flatMap((p) =>
      p.guestProfileId
        ? [{ id: p.guestProfileId, displayName: p.name, contact: null, createdBy: userId }]
        : [],
    ),
    instances,
  };
}

/** The rules a round must meet before it can start, whoever built it. */
export function validateNewRound(
  { context, instances }: NewRound,
  registry: GameRegistry,
): ValidationResult {
  return mergeValidation(
    validateRoundStart(context, { registry, context, instances }),
    validateTeamStructure(context.players, context.teams, context.teamMembers),
  );
}

/** What still stops this setup from starting, for showing before the golfer taps Start. */
export function validateSetup(setup: RoundSetup, registry: GameRegistry): ValidationResult {
  if (!setup.course) {
    return fromIssues([{ code: 'NO_COURSE', message: 'Choose a course.', path: 'course' }]);
  }
  let n = 0;
  const preview = buildRound(
    { ...setup, course: setup.course },
    {
      registry,
      userId: asId<'UserId'>('preview'),
      generateId: () => `preview-${++n}`,
      now: '',
    },
  );
  return validateNewRound(preview, registry);
}
