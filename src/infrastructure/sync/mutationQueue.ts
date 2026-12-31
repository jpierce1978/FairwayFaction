import type { SqlExecutor } from '@/infrastructure/database/sqlite/types';
import type { Clock } from '@/utils/clock';
import { systemClock } from '@/utils/clock';
import type { IdGenerator } from '@/utils/ids';
import { asId, type DeviceId, type LocalMutationId } from '@/types/ids';
import type { Json } from '@/types/common';
import type {
  LocalMutation,
  MutationOperation,
  MutationStatus,
  NewLocalMutation,
  SyncedEntityType,
} from './types';

interface MutationRow {
  id: string;
  entity_type: string;
  entity_id: string;
  operation: string;
  payload: string;
  local_timestamp: string;
  device_id: string;
  retry_count: number;
  status: string;
  last_error: string | null;
}

function toMutation(row: MutationRow): LocalMutation {
  return {
    id: asId<'LocalMutationId'>(row.id) as LocalMutationId,
    entityType: row.entity_type as SyncedEntityType,
    entityId: row.entity_id,
    operation: row.operation as MutationOperation,
    payload: JSON.parse(row.payload) as Json,
    localTimestamp: row.local_timestamp,
    deviceId: asId<'DeviceId'>(row.device_id) as DeviceId,
    retryCount: row.retry_count,
    status: row.status as MutationStatus,
    lastError: row.last_error,
  };
}

export interface MutationQueueOptions {
  deviceId: DeviceId;
  generateId: IdGenerator;
  clock?: Clock;
}

/**
 * SQLite-backed outbound queue. `enqueue` takes an executor so callers can (and
 * must) call it with the SAME transaction as the domain write it describes:
 * a local change and its queued mutation commit or roll back together.
 */
export class MutationQueue {
  private readonly deviceId: DeviceId;
  private readonly generateId: IdGenerator;
  private readonly clock: Clock;

  constructor(options: MutationQueueOptions) {
    this.deviceId = options.deviceId;
    this.generateId = options.generateId;
    this.clock = options.clock ?? systemClock;
  }

  async enqueue(executor: SqlExecutor, mutation: NewLocalMutation): Promise<LocalMutationId> {
    const id = asId<'LocalMutationId'>(this.generateId()) as LocalMutationId;
    await executor.run(
      `INSERT INTO local_mutations
         (id, entity_type, entity_id, operation, payload, local_timestamp, device_id, retry_count, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'PENDING')`,
      [
        id,
        mutation.entityType,
        mutation.entityId,
        mutation.operation,
        JSON.stringify(mutation.payload),
        this.clock(),
        this.deviceId,
      ],
    );
    return id;
  }

  /**
   * Forget an entity that was created and removed before any sync attempt. `writes` is how many
   * mutations it has queued over its life (its version): fewer rows than that means some were
   * synced and purged. Returns false, and changes nothing, when any may have reached the cloud.
   */
  async discardUnsent(
    executor: SqlExecutor,
    entityType: SyncedEntityType,
    entityId: string,
    writes: number,
  ): Promise<boolean> {
    const counts = await executor.get<{ total: number; unsent: number | null }>(
      `SELECT COUNT(*) AS total, SUM(status = 'PENDING' AND retry_count = 0) AS unsent
       FROM local_mutations WHERE entity_type = ? AND entity_id = ?`,
      [entityType, entityId],
    );
    if (!counts || counts.total !== writes || counts.unsent !== writes) return false;
    await executor.run('DELETE FROM local_mutations WHERE entity_type = ? AND entity_id = ?', [
      entityType,
      entityId,
    ]);
    return true;
  }

  /**
   * Atomically take up to `limit` PENDING mutations (oldest first) and mark them SYNCING.
   * Order matters: later edits to an entity must never overtake earlier ones, so an entity's next
   * change is only handed out once the one before it is settled.
   */
  async claimBatch(executor: SqlExecutor, limit: number): Promise<LocalMutation[]> {
    const rows = await executor.all<MutationRow>(
      `SELECT * FROM local_mutations m
       WHERE status = 'PENDING' AND NOT EXISTS (
         SELECT 1 FROM local_mutations earlier
         WHERE earlier.entity_type = m.entity_type AND earlier.entity_id = m.entity_id
           AND earlier.rowid < m.rowid AND earlier.status IN ('PENDING', 'SYNCING'))
       ORDER BY rowid LIMIT ?`,
      [limit],
    );
    if (rows.length === 0) return [];
    await executor.run(
      `UPDATE local_mutations SET status = 'SYNCING' WHERE id IN (${rows.map(() => '?').join(',')})`,
      rows.map((r) => r.id),
    );
    return rows.map((r) => toMutation({ ...r, status: 'SYNCING' }));
  }

  async markSynced(executor: SqlExecutor, id: string): Promise<void> {
    await executor.run(
      `UPDATE local_mutations SET status = 'SYNCED', last_error = NULL WHERE id = ?`,
      [id],
    );
  }

  async markConflict(executor: SqlExecutor, id: string, reason: string): Promise<void> {
    await executor.run(
      `UPDATE local_mutations SET status = 'CONFLICT', last_error = ? WHERE id = ?`,
      [reason, id],
    );
  }

  /**
   * Transient failure: back to PENDING to be sent again. It never gives up, because a day of weak
   * signal must not strand a score on the phone. Only a REJECTED change becomes FAILED.
   */
  async markRetry(executor: SqlExecutor, id: string, error: string): Promise<void> {
    await executor.run(
      `UPDATE local_mutations
       SET status = 'PENDING', retry_count = retry_count + 1, last_error = ? WHERE id = ?`,
      [error, id],
    );
  }

  async markFailed(executor: SqlExecutor, id: string, error: string): Promise<void> {
    await executor.run(
      `UPDATE local_mutations SET status = 'FAILED', last_error = ? WHERE id = ?`,
      [error, id],
    );
  }

  /**
   * Crash recovery: anything left SYNCING by a previous process goes back to PENDING. It may have
   * reached the cloud, so it counts as an attempt and `discardUnsent` will not forget it.
   */
  async releaseStuck(executor: SqlExecutor): Promise<number> {
    const { changes } = await executor.run(
      `UPDATE local_mutations SET status = 'PENDING', retry_count = retry_count + 1
       WHERE status = 'SYNCING'`,
    );
    return changes;
  }

  async countByStatus(executor: SqlExecutor): Promise<Record<MutationStatus, number>> {
    const counts: Record<MutationStatus, number> = {
      PENDING: 0,
      SYNCING: 0,
      SYNCED: 0,
      FAILED: 0,
      CONFLICT: 0,
    };
    const rows = await executor.all<{ status: MutationStatus; n: number }>(
      'SELECT status, COUNT(*) AS n FROM local_mutations GROUP BY status',
    );
    rows.forEach((r) => (counts[r.status] = r.n));
    return counts;
  }

  async list(executor: SqlExecutor, status?: MutationStatus): Promise<LocalMutation[]> {
    const rows = status
      ? await executor.all<MutationRow>(
          'SELECT * FROM local_mutations WHERE status = ? ORDER BY rowid',
          [status],
        )
      : await executor.all<MutationRow>('SELECT * FROM local_mutations ORDER BY rowid');
    return rows.map(toMutation);
  }

  /** Housekeeping: drop mutations the cloud has acknowledged. */
  async purgeSynced(executor: SqlExecutor): Promise<number> {
    const { changes } = await executor.run(`DELETE FROM local_mutations WHERE status = 'SYNCED'`);
    return changes;
  }
}
