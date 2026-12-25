import { validateNewRound, type NewRound } from '@/domains/rounds/setup';
import type { GameRegistry } from '@/games/core/registry';
import type { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { SyncedEntityType } from '@/infrastructure/sync/types';
import type { IsoTimestamp, JsonObject } from '@/types/common';
import { asId, type GuestProfileId, type RoundId, type UserId } from '@/types/ids';
import type { SqlDatabase, SqlExecutor, SqlValue } from '../types';

export interface RoundInProgress {
  id: RoundId;
  courseName: string;
  startedAt: IsoTimestamp | null;
  /** In start order. */
  playerNames: string[];
}

export class InvalidRoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidRoundError';
  }
}

export class RoundRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly queue: MutationQueue,
    private readonly registry: GameRegistry,
  ) {}

  /**
   * Saves a whole round and queues it for the cloud in one transaction: either all of it
   * starts or none of it does. Rows are written, and queued, parents first.
   */
  async startRound(newRound: NewRound): Promise<RoundId> {
    const validation = validateNewRound(newRound, this.registry);
    if (!validation.valid)
      throw new InvalidRoundError(validation.issues[0]?.message ?? 'Invalid round');

    const { context, guests, instances } = newRound;
    const { round } = context;
    await this.db.transaction(async (tx) => {
      for (const guest of guests) {
        // Regular guests are already saved from an earlier round.
        const { changes } = await tx.run(
          'INSERT OR IGNORE INTO guest_profiles (id, display_name, created_by) VALUES (?, ?, ?)',
          [guest.id, guest.displayName, guest.createdBy],
        );
        if (changes > 0) await this.enqueue(tx, 'guest_profile', guest.id, guest);
      }
      await this.insert(tx, 'round', round.id, round, 'rounds', {
        id: round.id,
        faction_id: round.factionId,
        scheduled_round_id: round.scheduledRoundId,
        course_id: round.courseId,
        started_at: round.startedAt,
        completed_at: round.completedAt,
        status: round.status,
        created_by: round.createdBy,
        local_version: round.localVersion,
        cloud_version: round.cloudVersion,
      });
      for (const p of context.players) {
        await this.insert(tx, 'round_player', p.id, p, 'round_players', {
          id: p.id,
          round_id: p.roundId,
          user_id: p.userId,
          guest_profile_id: p.guestProfileId,
          display_name_snapshot: p.displayNameSnapshot,
          tee_id: p.teeId,
          handicap_snapshot: p.handicapSnapshot,
          scoring_group_id: p.scoringGroupId,
          start_order: p.startOrder,
          status: p.status,
        });
      }
      for (const t of context.teams) {
        await this.insert(tx, 'round_team', t.id, t, 'round_teams', {
          id: t.id,
          round_id: t.roundId,
          name: t.name,
          display_order: t.displayOrder,
        });
      }
      for (const m of context.teamMembers) {
        const id = `${m.teamId}:${m.roundPlayerId}`;
        await this.insert(tx, 'round_team_member', id, m, 'round_team_members', {
          team_id: m.teamId,
          round_player_id: m.roundPlayerId,
        });
      }
      for (const g of instances) {
        await this.insert(tx, 'game_instance', g.id, g, 'game_instances', {
          id: g.id,
          round_id: g.roundId,
          game_definition_key: g.gameDefinitionKey,
          game_definition_version: g.gameDefinitionVersion,
          preset_id: g.presetId,
          configuration: JSON.stringify(g.configuration),
          status: g.status,
        });
      }
    });
    return round.id;
  }

  /** Rounds this person started or plays in that are not finished, newest first. */
  async listInProgress(userId: UserId): Promise<RoundInProgress[]> {
    const rows = await this.db.all<{
      id: string;
      course_name: string;
      started_at: string | null;
      player_name: string;
    }>(
      `SELECT r.id, c.name AS course_name, r.started_at, p.display_name_snapshot AS player_name
       FROM rounds r
       JOIN courses c ON c.id = r.course_id
       JOIN round_players p ON p.round_id = r.id AND p.status = 'ACTIVE'
       WHERE r.status IN ('ACTIVE', 'FINALIZING')
         AND (r.created_by = ? OR EXISTS (
           SELECT 1 FROM round_players me WHERE me.round_id = r.id AND me.user_id = ?))
       ORDER BY r.started_at DESC, r.rowid DESC, p.start_order`,
      [userId, userId],
    );
    const rounds = new Map<string, RoundInProgress>();
    for (const row of rows) {
      const seen = rounds.get(row.id);
      if (seen) seen.playerNames.push(row.player_name);
      else
        rounds.set(row.id, {
          id: asId<'RoundId'>(row.id),
          courseName: row.course_name,
          startedAt: row.started_at,
          playerNames: [row.player_name],
        });
    }
    return [...rounds.values()];
  }

  /** Every round this person organized, newest first. */
  async listStartedBy(userId: UserId): Promise<RoundId[]> {
    const rows = await this.db.all<{ id: string }>(
      `SELECT id FROM rounds WHERE created_by = ? AND started_at IS NOT NULL
       ORDER BY started_at DESC, rowid DESC`,
      [userId],
    );
    return rows.map((r) => asId<'RoundId'>(r.id));
  }

  /** Guests this person has played with, most recent first. */
  async listGuests(userId: UserId): Promise<{ id: GuestProfileId; displayName: string }[]> {
    const rows = await this.db.all<{ id: string; display_name: string }>(
      `SELECT g.id, g.display_name
       FROM guest_profiles g
       LEFT JOIN round_players p ON p.guest_profile_id = g.id
       LEFT JOIN rounds r ON r.id = p.round_id
       WHERE g.created_by = ?
       GROUP BY g.id
       ORDER BY MAX(r.started_at) DESC, g.display_name COLLATE NOCASE`,
      [userId],
    );
    return rows.map((r) => ({ id: asId<'GuestProfileId'>(r.id), displayName: r.display_name }));
  }

  private async insert(
    tx: SqlExecutor,
    entityType: SyncedEntityType,
    entityId: string,
    entity: object,
    table: string,
    row: Record<string, SqlValue>,
  ): Promise<void> {
    const columns = Object.keys(row);
    await tx.run(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
      Object.values(row),
    );
    await this.enqueue(tx, entityType, entityId, entity);
  }

  private enqueue(tx: SqlExecutor, entityType: SyncedEntityType, entityId: string, entity: object) {
    const payload = entity as JsonObject;
    return this.queue.enqueue(tx, { entityType, entityId, operation: 'UPSERT', payload });
  }
}
