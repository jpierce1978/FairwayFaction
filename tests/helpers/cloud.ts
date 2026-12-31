import type { LocalMutation, PushOutcome, SyncTransport } from '@/infrastructure/sync/types';
import type { Random } from './simulation';

export interface Weather {
  /** The request never arrives. */
  dropped: number;
  /** It arrives and is saved, but the answer is lost, so the phone will send it again. */
  answerLost: number;
  /** One change in an otherwise good request has to be sent again. */
  retry: number;
}
export const CLEAR: Weather = { dropped: 0, answerLost: 0, retry: 0 };

/** A stand-in cloud that keeps whatever arrives last, so changes arriving out of order show up. */
export function pretendCloud(random: Random) {
  const rows = new Map<string, unknown>();
  let weather = CLEAR;
  const save = (m: LocalMutation) => {
    const key = `${m.entityType}:${m.entityId}`;
    if (m.operation === 'DELETE') rows.delete(key);
    else rows.set(key, m.payload);
  };
  const transport: SyncTransport = {
    async push(batch) {
      if (random.chance(weather.dropped)) throw new Error('No signal');
      const outcomes: Record<string, PushOutcome> = {};
      for (const m of batch) {
        if (random.chance(weather.retry)) outcomes[m.id] = { status: 'RETRY', error: 'Timed out' };
        else {
          save(m);
          outcomes[m.id] = { status: 'SYNCED' };
        }
      }
      if (random.chance(weather.answerLost)) throw new Error('Connection lost');
      return outcomes;
    },
  };
  return {
    transport,
    receive: (batch: readonly LocalMutation[]) => batch.forEach(save),
    setWeather: (next: Weather) => (weather = next),
    /** Every saved row of one kind, by id. */
    of: (entityType: string) =>
      Object.fromEntries(
        [...rows].flatMap(([key, value]) =>
          key.startsWith(`${entityType}:`) ? [[key.slice(entityType.length + 1), value]] : [],
        ),
      ),
  };
}
