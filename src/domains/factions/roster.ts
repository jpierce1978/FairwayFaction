import { can, resolveCapabilities } from '@/domains/permissions';
import { GUEST_NAME_TAKEN_HINT, type SetupPlayer } from '@/domains/rounds/setup';
import type { Json, JsonObject, IsoTimestamp } from '@/types/common';
import type { CourseId, GuestProfileId } from '@/types/ids';
import { fromIssues, mergeValidation, type ValidationResult } from '@/types/validation';
import type { Faction, FactionRole } from './types';
import { validateFactionCreation } from './validation';

/** Someone who regularly plays in a group: a member with an account, or a saved guest. */
export interface RosterGolfer extends SetupPlayer {
  addedAt: IsoTimestamp;
}

/** A group with everyone in it. */
export interface FactionDetails {
  faction: Faction;
  /** What the signed-in golfer may do in it. */
  role: FactionRole;
  homeCourseName: string | null;
  /** Members first, then guests in the order they were added. */
  roster: RosterGolfer[];
}

/** What a golfer chooses when saving a group. The members with accounts are not edited here. */
export interface FactionInput {
  name: string;
  homeCourseId: CourseId | null;
  guests: { id: GuestProfileId; displayName: string }[];
}

export interface RosterGuest {
  id: string;
  addedAt: IsoTimestamp;
}

const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Guests are kept in the group's settings because FactionMember is only for accounts (D-80). */
export function rosterGuests(settings: JsonObject): RosterGuest[] {
  const { guests } = settings;
  if (!Array.isArray(guests)) return [];
  return guests.flatMap((g) =>
    isObject(g) && typeof g.id === 'string' && typeof g.addedAt === 'string'
      ? [{ id: g.id, addedAt: g.addedAt }]
      : [],
  );
}

/** Keeps every other setting, and when each remaining guest was first added. */
export function withRosterGuests(
  settings: JsonObject,
  guestIds: readonly string[],
  now: IsoTimestamp,
): JsonObject {
  const since = new Map(rosterGuests(settings).map((g) => [g.id, g.addedAt] as const));
  const guests = [...new Set(guestIds)].map((id) => ({ id, addedAt: since.get(id) ?? now }));
  return { ...settings, guests };
}

const normalized = (name: string) => name.trim().toLowerCase();

/** `memberNames` are the accounts already in the group; `otherGroups` are this golfer's other groups. */
export function validateFactionInput(
  input: FactionInput,
  memberNames: readonly string[],
  otherGroups: readonly string[],
): ValidationResult {
  const seen = new Set(memberNames.map(normalized));
  const repeated = input.guests.find(({ displayName }) => {
    const name = normalized(displayName);
    if (seen.has(name)) return true;
    seen.add(name);
    return false;
  });
  return mergeValidation(
    validateFactionCreation({ name: input.name, visibility: 'PRIVATE' }),
    fromIssues([
      ...(otherGroups.some((name) => normalized(name) === normalized(input.name))
        ? [
            {
              code: 'NAME_TAKEN',
              message: 'You already have a group with this name.',
              path: 'name',
            },
          ]
        : []),
      ...(repeated
        ? [
            {
              code: 'DUPLICATE_GOLFER',
              message: `${repeated.displayName} is in the group twice. ${GUEST_NAME_TAKEN_HINT}`,
              path: 'guests',
            },
          ]
        : []),
    ]),
  );
}

/** "6 golfers • Surrey Hills" */
export function describeFaction({ roster, homeCourseName }: FactionDetails): string {
  const golfers = `${roster.length} ${roster.length === 1 ? 'golfer' : 'golfers'}`;
  return [golfers, homeCourseName].filter(Boolean).join(' • ');
}

/** The groups this golfer may start rounds for. */
export function startableFactions(factions: readonly FactionDetails[]): FactionDetails[] {
  return factions.filter(({ role }) =>
    can(resolveCapabilities({ factionRole: role }), 'round.start'),
  );
}
