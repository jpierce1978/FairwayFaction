import { createContext, useContext, type ReactNode } from 'react';
import type { RoundId } from '@/types/ids';

const RoundIdContext = createContext<RoundId | null>(null);

/** A tab opened from the tab bar is not given the parent route's id, so the round layout shares it. */
export function RoundIdProvider({ roundId, children }: { roundId: RoundId; children: ReactNode }) {
  return <RoundIdContext.Provider value={roundId}>{children}</RoundIdContext.Provider>;
}

export function useRoundId(): RoundId {
  const roundId = useContext(RoundIdContext);
  if (!roundId) throw new Error('useRoundId must be used inside <RoundIdProvider>');
  return roundId;
}
