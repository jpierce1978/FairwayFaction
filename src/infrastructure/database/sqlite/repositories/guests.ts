import type { GuestProfile } from '@/domains/rounds/types';
import type { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import type { JsonObject } from '@/types/common';
import type { SqlExecutor } from '../types';

/** Saves and queues a guest the first time they are seen. A regular guest is already here. */
export async function saveNewGuest(
  tx: SqlExecutor,
  queue: MutationQueue,
  guest: GuestProfile,
): Promise<void> {
  const { changes } = await tx.run(
    'INSERT OR IGNORE INTO guest_profiles (id, display_name, created_by) VALUES (?, ?, ?)',
    [guest.id, guest.displayName, guest.createdBy],
  );
  if (changes === 0) return;
  await queue.enqueue(tx, {
    entityType: 'guest_profile',
    entityId: guest.id,
    operation: 'UPSERT',
    payload: guest as unknown as JsonObject,
  });
}
