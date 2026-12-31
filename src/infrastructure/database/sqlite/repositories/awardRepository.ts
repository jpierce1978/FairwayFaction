import type { AwardKey, AwardKind, HoleAward } from '@/domains/scoring/awards';
import type { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { JsonObject } from '@/types/common';
import {
  asId,
  type DeviceId,
  type RoundId,
  type RoundPlayerId,
  type ScoringGroupId,
  type UserId,
} from '@/types/ids';
import { systemClock, type Clock } from '@/utils/clock';
import type { IdGenerator } from '@/utils/ids';
import type { SqlDatabase, SqlExecutor } from '../types';
import { assertOpen, InvalidScoreError } from './scoreRepository';

interface AwardRow {
  id: string;
  round_id: string;
  hole_id: string;
  scoring_group_id: string | null;
  kind: string;
  round_player_id: string | null;
  updated_at: string;
  updated_by: string;
  device_id: string;
  version: number;
  sync_status: string;
}

function toHoleAward(row: AwardRow): HoleAward {
  return {
    id: asId<'HoleAwardId'>(row.id),
    roundId: asId<'RoundId'>(row.round_id),
    holeId: asId<'HoleId'>(row.hole_id),
    scoringGroupId:
      row.scoring_group_id === null
        ? null
        : (asId<'ScoringGroupId'>(row.scoring_group_id) as ScoringGroupId),
    kind: row.kind as AwardKind,
    roundPlayerId:
      row.round_player_id === null
        ? null
        : (asId<'RoundPlayerId'>(row.round_player_id) as RoundPlayerId),
    updatedAt: row.updated_at,
    updatedBy: asId<'UserId'>(row.updated_by),
    deviceId: asId<'DeviceId'>(row.device_id),
    version: row.version,
    syncStatus: row.sync_status as HoleAward['syncStatus'],
  };
}

export async function loadHoleAwards(db: SqlExecutor, roundId: RoundId): Promise<HoleAward[]> {
  const rows = await db.all<AwardRow>('SELECT * FROM hole_awards WHERE round_id = ? ORDER BY id', [
    roundId,
  ]);
  return rows.map(toHoleAward);
}

const findRow = (tx: SqlExecutor, roundId: RoundId, key: AwardKey) =>
  tx.get<AwardRow>(
    `SELECT * FROM hole_awards
     WHERE round_id = ? AND hole_id = ? AND scoring_group_id IS ? AND kind = ?`,
    [roundId, key.holeId, key.scoringGroupId, key.kind],
  );

export interface RecordAwardInput extends AwardKey {
  roundId: RoundId;
  /** Null records that nobody earned it. */
  roundPlayerId: RoundPlayerId | null;
  updatedBy: UserId;
}

/** Saves awards the way scores are saved: the row and its queued mutation in one transaction. */
export class AwardRepository {
  constructor(
    private readonly db: SqlDatabase,
    private readonly queue: MutationQueue,
    private readonly deviceId: DeviceId,
    private readonly generateId: IdGenerator,
    private readonly clock: Clock = systemClock,
  ) {}

  recordAward(input: RecordAwardInput): Promise<HoleAward> {
    return this.db.transaction((tx) => this.recordAwardIn(tx, input));
  }

  /** For saving an award as part of a larger transaction. */
  async recordAwardIn(tx: SqlExecutor, input: RecordAwardInput): Promise<HoleAward> {
    await assertOpen(tx, input.roundId);
    if (input.roundPlayerId !== null) {
      const member = await tx.get(
        'SELECT id FROM round_players WHERE id = ? AND round_id = ? AND scoring_group_id IS ?',
        [input.roundPlayerId, input.roundId, input.scoringGroupId],
      );
      if (!member) throw new InvalidScoreError('This player is not in the group.');
    }
    const existing = await findRow(tx, input.roundId, input);
    const award: HoleAward = {
      id: existing ? asId<'HoleAwardId'>(existing.id) : asId<'HoleAwardId'>(this.generateId()),
      roundId: input.roundId,
      holeId: input.holeId,
      scoringGroupId: input.scoringGroupId,
      kind: input.kind,
      roundPlayerId: input.roundPlayerId,
      updatedAt: this.clock(),
      updatedBy: input.updatedBy,
      deviceId: this.deviceId,
      version: (existing?.version ?? 0) + 1,
      syncStatus: 'PENDING',
    };
    await tx.run(
      `INSERT INTO hole_awards
           (id, round_id, hole_id, scoring_group_id, kind, round_player_id, updated_at, updated_by,
            device_id, version, sync_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
         ON CONFLICT (id) DO UPDATE SET
           round_player_id = excluded.round_player_id,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by,
           device_id = excluded.device_id,
           version = excluded.version,
           sync_status = 'PENDING'`,
      [
        award.id,
        award.roundId,
        award.holeId,
        award.scoringGroupId,
        award.kind,
        award.roundPlayerId,
        award.updatedAt,
        award.updatedBy,
        award.deviceId,
        award.version,
      ],
    );
    const { syncStatus: _local, ...cloud } = award;
    await this.queue.enqueue(tx, {
      entityType: 'hole_award',
      entityId: award.id,
      operation: 'UPSERT',
      payload: cloud as unknown as JsonObject,
    });
    return award;
  }

  /** Back to not picked yet. Works like clearing a score: unsent changes simply disappear. */
  clearAward(roundId: RoundId, key: AwardKey): Promise<void> {
    return this.db.transaction((tx) => this.clearAwardIn(tx, roundId, key));
  }

  async clearAwardIn(tx: SqlExecutor, roundId: RoundId, key: AwardKey): Promise<void> {
    const existing = await findRow(tx, roundId, key);
    if (!existing) return;
    await assertOpen(tx, roundId);
    await tx.run('DELETE FROM hole_awards WHERE id = ?', [existing.id]);
    if (await this.queue.discardUnsent(tx, 'hole_award', existing.id, existing.version)) return;
    await this.queue.enqueue(tx, {
      entityType: 'hole_award',
      entityId: existing.id,
      operation: 'DELETE',
      payload: { id: existing.id, roundId },
    });
  }
}
