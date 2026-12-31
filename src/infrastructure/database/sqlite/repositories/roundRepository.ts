import type { GameInstance, GameResultDraft } from '@/domains/games/types';
import {
  buildRoundCheck,
  canFinishRound,
  gameOutcome,
  openMessages,
} from '@/domains/rounds/finish';
import { validateNewRound, type NewRound } from '@/domains/rounds/setup';
import type { Round } from '@/domains/rounds/types';
import { isRoundOpenForScoring } from '@/domains/scoring/access';
import type { GameRegistry } from '@/games/core/registry';
import type { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { SyncedEntityType } from '@/infrastructure/sync/types';
import type { IsoTimestamp, JsonObject } from '@/types/common';
import { asId, type FactionId, type GuestProfileId, type RoundId, type UserId } from '@/types/ids';
import { systemClock, type Clock } from '@/utils/clock';
import type { IdGenerator } from '@/utils/ids';
import type { SqlDatabase, SqlExecutor, SqlValue } from '../types';
import { saveCourseIn } from './courseRepository';
import { saveNewGuest } from './guests';
import { assertCanStartFor, assignRoundFaction } from './roundFaction';
import { loadFactionRole, loadGameInstances, loadRoundContext } from './roundContextLoader';

export interface RoundInProgress {
  id: RoundId;
  /** The group it counts for, if any. */
  factionId: FactionId | null;
  factionName: string | null;
  courseName: string;
  startedAt: IsoTimestamp | null;
  /** In start order. */
  playerNames: string[];
}

export interface FinishedRound {
  id: RoundId;
  courseName: string;
  playedAt: IsoTimestamp;
  courseHoles: number;
  /** This person's own card. Zero holes when they organized the round without playing. */
  holesScored: number;
  gross: number;
  /** Competitions this person won, alone or with their team. */
  wins: number;
}

/** The round cannot change state: it is missing, not theirs to finish, or not being played. */
export class RoundNotFinishableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoundNotFinishableError';
  }
}

/** Something is open that the golfer has not seen, so finishing would settle it silently. */
export class RoundCheckChangedError extends Error {
  constructor() {
    super('The round changed since it was checked.');
    this.name = 'RoundCheckChangedError';
  }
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
    private readonly generateId: IdGenerator,
    private readonly clock: Clock = systemClock,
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
      await assertCanStartFor(tx, round.factionId, round.createdBy);
      // A Quick Round or ready-made course is saved with its first round.
      await saveCourseIn(
        tx,
        this.queue,
        { course: context.course, holes: [...context.holes] },
        round.createdBy,
      );
      for (const guest of guests) await saveNewGuest(tx, this.queue, guest);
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

  /**
   * Completes a round: its status, each game's status and the decided results, with their queued
   * mutations, in one transaction. The round is checked again from the saved scores, and
   * `reviewed` lists the open items the golfer accepted (`openMessages`). Finishing a finished
   * round does nothing, so results can never be saved twice.
   */
  async finishRound(roundId: RoundId, userId: UserId, reviewed: readonly string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      const context = await this.loadForFinishing(tx, roundId, userId);
      if (context.round.status === 'COMPLETE') return;
      if (!isRoundOpenForScoring(context.round))
        throw new RoundNotFinishableError("This round isn't being played.");

      const instances = await loadGameInstances(tx, roundId);
      const check = buildRoundCheck(this.registry, context, instances);
      if (check.blocked || openMessages(check).some((m) => !reviewed.includes(m)))
        throw new RoundCheckChangedError();

      for (const instance of instances) {
        const outcome = gameOutcome(this.registry, context, instance);
        // A game this app can't calculate keeps its status: another version may know its rules.
        if (!outcome || outcome.status === 'UNAVAILABLE') continue;
        const status = outcome.status === 'OK' ? 'COMPLETE' : 'INVALID';
        await this.setGameStatus(tx, instance, status);
        for (const result of outcome.results) await this.insertResult(tx, result, instance);
      }
      await this.setRoundStatus(tx, context.round, 'COMPLETE', this.clock());
    });
  }

  /** Puts a finished round back in play so a mistake can be fixed. Its saved results are removed. */
  async reopenRound(roundId: RoundId, userId: UserId): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { round } = await this.loadForFinishing(tx, roundId, userId);
      if (round.status !== 'COMPLETE') return;
      const instances = await loadGameInstances(tx, roundId);
      for (const instance of instances) {
        const results = await tx.all<{ id: string }>(
          'SELECT id FROM game_results WHERE game_instance_id = ? ORDER BY rowid',
          [instance.id],
        );
        for (const { id } of results) {
          await tx.run('DELETE FROM game_results WHERE id = ?', [id]);
          if (await this.queue.discardUnsent(tx, 'game_result', id, 1)) continue;
          await this.queue.enqueue(tx, {
            entityType: 'game_result',
            entityId: id,
            operation: 'DELETE',
            payload: { id, gameInstanceId: instance.id },
          });
        }
        await this.setGameStatus(tx, instance, 'ACTIVE');
      }
      await this.setRoundStatus(tx, round, 'ACTIVE', null);
    });
  }

  /** Rounds this person organized or played in that are finished, newest first. */
  async listFinished(userId: UserId, limit: number): Promise<FinishedRound[]> {
    const rows = await this.db.all<{
      id: string;
      course_name: string;
      played_at: string;
      course_holes: number;
      holes_scored: number;
      gross: number;
      wins: number;
    }>(
      `SELECT r.id, c.name AS course_name, COALESCE(r.started_at, r.completed_at) AS played_at,
         (SELECT COUNT(*) FROM holes h WHERE h.course_id = c.id) AS course_holes,
         (SELECT COUNT(*) FROM score_events s WHERE s.round_player_id = me.id) AS holes_scored,
         (SELECT COALESCE(SUM(s.gross_score), 0) FROM score_events s
          WHERE s.round_player_id = me.id) AS gross,
         (SELECT COUNT(*) FROM game_results g
          JOIN game_instances i ON i.id = g.game_instance_id
          WHERE i.round_id = r.id AND (
            (g.winner_type = 'PLAYER' AND g.winner_id = me.id)
            OR (g.winner_type = 'TEAM' AND g.winner_id IN (
              SELECT m.team_id FROM round_team_members m WHERE m.round_player_id = me.id)))) AS wins
       FROM rounds r
       JOIN courses c ON c.id = r.course_id
       LEFT JOIN round_players me ON me.round_id = r.id AND me.user_id = ?
       WHERE r.status = 'COMPLETE' AND (r.created_by = ? OR me.id IS NOT NULL)
       ORDER BY played_at DESC, r.rowid DESC
       LIMIT ?`,
      [userId, userId, limit],
    );
    return rows.map((row) => ({
      id: asId<'RoundId'>(row.id),
      courseName: row.course_name,
      playedAt: row.played_at,
      courseHoles: row.course_holes,
      holesScored: row.holes_scored,
      gross: row.gross,
      wins: row.wins,
    }));
  }

  /** Rounds this person started or plays in that are not finished, newest first. */
  async listInProgress(userId: UserId): Promise<RoundInProgress[]> {
    const rows = await this.db.all<{
      id: string;
      faction_id: string | null;
      faction_name: string | null;
      course_name: string;
      started_at: string | null;
      player_name: string;
    }>(
      `SELECT r.id, r.faction_id, f.name AS faction_name, c.name AS course_name, r.started_at,
         p.display_name_snapshot AS player_name
       FROM rounds r
       JOIN courses c ON c.id = r.course_id
       LEFT JOIN factions f ON f.id = r.faction_id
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
          factionId: row.faction_id === null ? null : asId<'FactionId'>(row.faction_id),
          factionName: row.faction_name,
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

  /** The latest round played for a group, whoever organized it. */
  async latestInFaction(factionId: FactionId): Promise<RoundId | null> {
    const row = await this.db.get<{ id: string }>(
      `SELECT id FROM rounds
       WHERE faction_id = ? AND started_at IS NOT NULL AND status <> 'CANCELLED'
       ORDER BY started_at DESC, rowid DESC LIMIT 1`,
      [factionId],
    );
    return row ? asId<'RoundId'>(row.id) : null;
  }

  /** Changes which group a round counts for, or none. Its players and scores stay as they are. */
  async setFaction(roundId: RoundId, userId: UserId, factionId: FactionId | null): Promise<void> {
    await this.db.transaction((tx) =>
      assignRoundFaction(tx, this.queue, roundId, userId, factionId),
    );
  }

  /** Guests this person has added, those played with most recently first. */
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

  private async loadForFinishing(tx: SqlExecutor, roundId: RoundId, userId: UserId) {
    const context = await loadRoundContext(tx, roundId);
    if (!context) throw new RoundNotFinishableError("This round isn't on this phone.");
    const role = await loadFactionRole(tx, context.round.factionId, userId);
    if (!canFinishRound(context.round, userId, role))
      throw new RoundNotFinishableError('Only the organizer can finish or reopen this round.');
    return context;
  }

  private async setRoundStatus(
    tx: SqlExecutor,
    round: Round,
    status: Round['status'],
    completedAt: IsoTimestamp | null,
  ): Promise<void> {
    const saved: Round = { ...round, status, completedAt, localVersion: round.localVersion + 1 };
    await tx.run('UPDATE rounds SET status = ?, completed_at = ?, local_version = ? WHERE id = ?', [
      saved.status,
      saved.completedAt,
      saved.localVersion,
      saved.id,
    ]);
    await this.enqueue(tx, 'round', saved.id, saved);
  }

  private async setGameStatus(
    tx: SqlExecutor,
    instance: GameInstance,
    status: GameInstance['status'],
  ): Promise<void> {
    if (instance.status === status) return;
    await tx.run('UPDATE game_instances SET status = ? WHERE id = ?', [status, instance.id]);
    await this.enqueue(tx, 'game_instance', instance.id, { ...instance, status });
  }

  private async insertResult(
    tx: SqlExecutor,
    result: GameResultDraft,
    instance: GameInstance,
  ): Promise<void> {
    const saved = { id: this.generateId(), ...result, gameInstanceId: instance.id };
    await this.insert(tx, 'game_result', saved.id, saved, 'game_results', {
      id: saved.id,
      game_instance_id: saved.gameInstanceId,
      result_type: saved.resultType,
      winner_type: saved.winnerType,
      winner_id: saved.winnerId,
      loser_id: saved.loserId,
      unit_count: saved.unitCount,
      description: saved.description,
      metadata: JSON.stringify(saved.metadata),
    });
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
