import { useEffect, useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { backupStatus } from '@/infrastructure/database/sqlite/backupStatus';
import { Text } from './ui';

const PATIENCE_MS = 15_000;

/** Browser build only: says when scores exist in this browser alone. Silent when all is well. */
export function BackupNotice() {
  const state = useSyncExternalStore(backupStatus.subscribe, backupStatus.get, backupStatus.get);
  const [overdue, setOverdue] = useState(false);
  useEffect(() => {
    if (state !== 'waiting') return;
    const timer = setTimeout(() => setOverdue(true), PATIENCE_MS);
    return () => {
      clearTimeout(timer);
      setOverdue(false);
    };
  }, [state]);
  const message =
    state === 'elsewhere'
      ? 'This round is open in another window. Close this one, so scores are kept in one place.'
      : state === 'waiting' && overdue
        ? 'Scores are saved on this phone. Keep this page open until there is a signal to back them up.'
        : null;
  if (!message) return null;
  return (
    <View className="border-b border-border bg-surface px-4 py-2" accessibilityLiveRegion="polite">
      <Text variant="caption">{message}</Text>
    </View>
  );
}
