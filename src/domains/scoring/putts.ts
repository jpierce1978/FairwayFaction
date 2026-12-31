/** Whose putts the scorer wants to enter. Off until they ask for it (UX_SPEC §24). */
export const PUTT_TRACKING = ['OFF', 'ME', 'EVERYONE'] as const;
export type PuttTracking = (typeof PUTT_TRACKING)[number];

export function parsePuttTracking(value: string | null | undefined): PuttTracking {
  return PUTT_TRACKING.find((p) => p === value) ?? 'OFF';
}

/** At least one stroke gets the ball to the green, so putts are always fewer than the score. */
export function puttChoices(gross: number): number[] {
  return Array.from({ length: gross }, (_, i) => i);
}

export const formatPutts = (putts: number): string => `${putts} ${putts === 1 ? 'putt' : 'putts'}`;
