import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { HoleId, RoundId } from '@/types/ids';

interface OpenRound {
  roundId: RoundId;
  /** The hole Score and GPS both show; null until one is chosen. */
  holeId: HoleId | null;
  selectHole: (hole: HoleId | null | ((chosen: HoleId | null) => HoleId | null)) => void;
}

const RoundIdContext = createContext<OpenRound | null>(null);

/**
 * What the round's tabs share. A tab opened from the tab bar is not given the parent route's id,
 * and the golfer is on one hole whichever tab they look at.
 */
export function RoundIdProvider({ roundId, children }: { roundId: RoundId; children: ReactNode }) {
  const [chosen, setChosen] = useState<{ roundId: RoundId; holeId: HoleId | null }>({
    roundId,
    holeId: null,
  });
  const holeId = chosen.roundId === roundId ? chosen.holeId : null;
  const selectHole = useCallback<OpenRound['selectHole']>(
    (hole) =>
      setChosen((before) => {
        const current = before.roundId === roundId ? before.holeId : null;
        return { roundId, holeId: typeof hole === 'function' ? hole(current) : hole };
      }),
    [roundId],
  );
  const value = useMemo(() => ({ roundId, holeId, selectHole }), [holeId, roundId, selectHole]);
  return <RoundIdContext.Provider value={value}>{children}</RoundIdContext.Provider>;
}

function useOpenRound(): OpenRound {
  const round = useContext(RoundIdContext);
  if (!round) throw new Error('useRoundId must be used inside <RoundIdProvider>');
  return round;
}

export function useRoundId(): RoundId {
  return useOpenRound().roundId;
}

export function useSelectedHole(): Pick<OpenRound, 'holeId' | 'selectHole'> {
  return useOpenRound();
}
