import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { FactionDetails } from '@/domains/factions/roster';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';

export interface FactionsState {
  status: 'loading' | 'error' | 'ready';
  /** The group that played last comes first. */
  factions: FactionDetails[];
  reload(): void;
}

/** This golfer's saved groups, read again whenever the screen is shown. */
export function useFactions(): FactionsState {
  const { factions: repository } = useServices();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<Omit<FactionsState, 'reload'>>({
    status: 'loading',
    factions: [],
  });

  const reload = useCallback(() => {
    if (!userId) return;
    let active = true;
    void repository.list(userId).then(
      (factions) => {
        if (active) setState({ status: 'ready', factions });
      },
      () => {
        if (active) setState((previous) => ({ ...previous, status: 'error' }));
      },
    );
    return () => {
      active = false;
    };
  }, [repository, userId]);

  useFocusEffect(reload);
  return { ...state, reload };
}
