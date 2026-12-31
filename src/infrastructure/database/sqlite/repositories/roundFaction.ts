import { can, resolveCapabilities } from '@/domains/permissions';
import type { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { JsonObject } from '@/types/common';
import type { FactionId, RoundId, UserId } from '@/types/ids';
import type { SqlExecutor } from '../types';
import { loadFactionRole, loadRoundContext } from './roundContextLoader';

/** The round and the group are not both this golfer's to manage. */
export class RoundFactionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoundFactionError';
  }
}

/** Only someone who may start rounds for a group can count a round toward it. */
export async function assertCanStartFor(
  tx: SqlExecutor,
  factionId: FactionId | null,
  userId: UserId,
): Promise<void> {
  if (factionId === null) return;
  const factionRole = await loadFactionRole(tx, factionId, userId);
  if (!can(resolveCapabilities({ factionRole }), 'round.start'))
    throw new RoundFactionError('Only a group admin can add rounds to this group.');
}

/** Changes which group a round counts for, inside the caller's transaction. Scores are untouched. */
export async function assignRoundFaction(
  tx: SqlExecutor,
  queue: MutationQueue,
  roundId: RoundId,
  userId: UserId,
  factionId: FactionId | null,
): Promise<void> {
  const round = (await loadRoundContext(tx, roundId))?.round;
  if (!round) throw new RoundFactionError("This round isn't on this phone.");
  const factionRole = await loadFactionRole(tx, round.factionId, userId);
  const caps = resolveCapabilities({ factionRole, isRoundCreator: round.createdBy === userId });
  if (!can(caps, 'round.edit'))
    throw new RoundFactionError('Only the organizer can change which group this round counts for.');
  await assertCanStartFor(tx, factionId, userId);
  if (round.factionId === factionId) return;

  const saved = { ...round, factionId, localVersion: round.localVersion + 1 };
  await tx.run('UPDATE rounds SET faction_id = ?, local_version = ? WHERE id = ?', [
    saved.factionId,
    saved.localVersion,
    saved.id,
  ]);
  await queue.enqueue(tx, {
    entityType: 'round',
    entityId: saved.id,
    operation: 'UPSERT',
    payload: saved as unknown as JsonObject,
  });
}
