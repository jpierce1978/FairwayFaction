import {
  rosterGuests,
  validateFactionInput,
  withRosterGuests,
  type FactionDetails,
  type FactionInput,
  type RosterGolfer,
} from '@/domains/factions/roster';
import type { Faction, FactionMember, FactionRole } from '@/domains/factions/types';
import { can, resolveCapabilities } from '@/domains/permissions';
import { guestPlayer, memberPlayer } from '@/domains/rounds/setup';
import type { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { JsonObject } from '@/types/common';
import { asId, type FactionId, type RoundId, type UserId } from '@/types/ids';
import { systemClock, type Clock } from '@/utils/clock';
import type { IdGenerator } from '@/utils/ids';
import type { SqlDatabase, SqlExecutor } from '../types';
import { saveNewGuest } from './guests';
import { assignRoundFaction } from './roundFaction';

interface FactionRow {
  id: string;
  name: string;
  home_course_id: string | null;
  timezone: string;
  visibility: Faction['visibility'];
  created_by: string;
  settings: string;
  created_at: string;
  updated_at: string;
  role: FactionRole;
  home_course_name: string | null;
}

export class InvalidFactionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidFactionError';
  }
}

function toFaction(row: FactionRow): Faction {
  return {
    id: asId<'FactionId'>(row.id),
    name: row.name,
    homeCourseId: row.home_course_id === null ? null : asId<'CourseId'>(row.home_course_id),
    timezone: row.timezone,
    visibility: row.visibility,
    createdBy: asId<'UserId'>(row.created_by),
    settings: JSON.parse(row.settings) as JsonObject,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Saved groups and who is in them. Everything here works without a signal. */
export class FactionRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly queue: MutationQueue,
    private readonly generateId: IdGenerator,
    private readonly clock: Clock = systemClock,
  ) {}

  /** This golfer's groups with their rosters, the one that played last first. */
  list(userId: UserId): Promise<FactionDetails[]> {
    return this.read(this.db, userId);
  }

  /**
   * Saves the group, its creator as admin, and any new guests in one transaction. `roundId`
   * makes a round already on this phone the group's first, in that same transaction.
   */
  async create(
    userId: UserId,
    input: FactionInput & { timezone: string; roundId?: RoundId },
  ): Promise<FactionId> {
    const now = this.clock();
    const faction: Faction = {
      id: asId<'FactionId'>(this.generateId()),
      name: input.name.trim(),
      homeCourseId: input.homeCourseId,
      timezone: input.timezone,
      // Nobody else can find or join it until its admin chooses to invite them.
      visibility: 'PRIVATE',
      createdBy: userId,
      settings: withRosterGuests(
        {},
        input.guests.map((g) => g.id),
        now,
      ),
      createdAt: now,
      updatedAt: now,
    };
    const member: FactionMember = {
      factionId: faction.id,
      userId,
      role: 'ADMIN',
      status: 'ACTIVE',
      joinedAt: now,
    };
    await this.db.transaction(async (tx) => {
      const me = await tx.get<{ display_name: string }>(
        'SELECT display_name FROM profiles WHERE user_id = ?',
        [userId],
      );
      await this.assertValid(tx, userId, input, me ? [me.display_name] : [], null);
      await this.saveGuests(tx, userId, input);
      await tx.run(
        `INSERT INTO factions (id, name, home_course_id, timezone, visibility, created_by,
           settings, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          faction.id,
          faction.name,
          faction.homeCourseId,
          faction.timezone,
          faction.visibility,
          faction.createdBy,
          JSON.stringify(faction.settings),
          faction.createdAt,
          faction.updatedAt,
        ],
      );
      await this.enqueue(tx, faction);
      await tx.run(
        'INSERT INTO faction_members (faction_id, user_id, role, status, joined_at) VALUES (?, ?, ?, ?, ?)',
        [member.factionId, member.userId, member.role, member.status, member.joinedAt],
      );
      await this.queue.enqueue(tx, {
        entityType: 'faction_member',
        entityId: `${member.factionId}:${member.userId}`,
        operation: 'UPSERT',
        payload: member as unknown as JsonObject,
      });
      if (input.roundId)
        await assignRoundFaction(tx, this.queue, input.roundId, userId, faction.id);
    });
    return faction.id;
  }

  /** Changes the name, home course and guests. Finished rounds keep everyone who played in them. */
  async update(userId: UserId, factionId: FactionId, input: FactionInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { faction, roster } = await this.loadManaged(tx, userId, factionId);
      const members = roster.filter((g) => g.userId !== null).map((g) => g.name);
      await this.assertValid(tx, userId, input, members, factionId);
      await this.saveGuests(tx, userId, input);
      const now = this.clock();
      const saved: Faction = {
        ...faction,
        name: input.name.trim(),
        homeCourseId: input.homeCourseId,
        settings: withRosterGuests(
          faction.settings,
          input.guests.map((g) => g.id),
          now,
        ),
        updatedAt: now,
      };
      await tx.run(
        'UPDATE factions SET name = ?, home_course_id = ?, settings = ?, updated_at = ? WHERE id = ?',
        [saved.name, saved.homeCourseId, JSON.stringify(saved.settings), saved.updatedAt, saved.id],
      );
      await this.enqueue(tx, saved);
    });
  }

  /** Removes the group only. Its rounds, scores and guests stay, no longer counted for a group. */
  async delete(userId: UserId, factionId: FactionId): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.loadManaged(tx, userId, factionId);
      // The cloud clears this by itself when the group goes, so the rounds are not queued.
      await tx.run('UPDATE rounds SET faction_id = NULL WHERE faction_id = ?', [factionId]);
      await tx.run('DELETE FROM factions WHERE id = ?', [factionId]);
      await this.queue.enqueue(tx, {
        entityType: 'faction',
        entityId: factionId,
        operation: 'DELETE',
        payload: { id: factionId },
      });
    });
  }

  private async read(db: SqlExecutor, userId: UserId): Promise<FactionDetails[]> {
    const rows = await db.all<FactionRow>(
      `SELECT f.*, me.role, c.name AS home_course_name
       FROM factions f
       JOIN faction_members me ON me.faction_id = f.id AND me.user_id = ? AND me.status = 'ACTIVE'
       LEFT JOIN courses c ON c.id = f.home_course_id
       ORDER BY (SELECT MAX(r.started_at) FROM rounds r WHERE r.faction_id = f.id) DESC,
         f.name COLLATE NOCASE`,
      [userId],
    );
    const details: FactionDetails[] = [];
    for (const row of rows) {
      const faction = toFaction(row);
      details.push({
        faction,
        role: row.role,
        homeCourseName: row.home_course_name,
        roster: await this.loadRoster(db, faction),
      });
    }
    return details;
  }

  private async loadRoster(db: SqlExecutor, faction: Faction): Promise<RosterGolfer[]> {
    const members = await db.all<{
      user_id: string;
      name: string;
      handicap_index: number | null;
      joined_at: string;
    }>(
      `SELECT m.user_id, COALESCE(p.display_name, 'Golfer') AS name, p.handicap_index, m.joined_at
       FROM faction_members m LEFT JOIN profiles p ON p.user_id = m.user_id
       WHERE m.faction_id = ? AND m.status = 'ACTIVE'
       ORDER BY m.joined_at, m.rowid`,
      [faction.id],
    );
    const guests = rosterGuests(faction.settings);
    const names = await db.all<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM guest_profiles WHERE id IN (${guests.map(() => '?').join(',')})`,
      guests.map((g) => g.id),
    );
    const nameOf = new Map(names.map((g) => [g.id, g.display_name] as const));
    return [
      ...members.map((m) => ({
        ...memberPlayer(asId<'UserId'>(m.user_id), m.name, m.handicap_index),
        addedAt: m.joined_at,
      })),
      ...guests.flatMap(({ id, addedAt }) => {
        const name = nameOf.get(id);
        return name === undefined ? [] : [{ ...guestPlayer(id, name), addedAt }];
      }),
    ];
  }

  private async loadManaged(
    tx: SqlExecutor,
    userId: UserId,
    factionId: FactionId,
  ): Promise<FactionDetails> {
    const details = (await this.read(tx, userId)).find((d) => d.faction.id === factionId);
    if (!details) throw new InvalidFactionError("This group isn't on this phone.");
    if (!can(resolveCapabilities({ factionRole: details.role }), 'faction.manage'))
      throw new InvalidFactionError('Only a group admin can change this group.');
    return details;
  }

  private async assertValid(
    tx: SqlExecutor,
    userId: UserId,
    input: FactionInput,
    memberNames: readonly string[],
    editing: FactionId | null,
  ): Promise<void> {
    const others = (await this.read(tx, userId)).filter((d) => d.faction.id !== editing);
    const validation = validateFactionInput(
      input,
      memberNames,
      others.map((d) => d.faction.name),
    );
    if (!validation.valid)
      throw new InvalidFactionError(validation.issues[0]?.message ?? 'Invalid group');
  }

  private async saveGuests(tx: SqlExecutor, userId: UserId, input: FactionInput): Promise<void> {
    for (const guest of input.guests)
      await saveNewGuest(tx, this.queue, { ...guest, contact: null, createdBy: userId });
  }

  private enqueue(tx: SqlExecutor, faction: Faction) {
    return this.queue.enqueue(tx, {
      entityType: 'faction',
      entityId: faction.id,
      operation: 'UPSERT',
      payload: faction as unknown as JsonObject,
    });
  }
}
