import * as Haptics from 'expo-haptics';

/** A light tick when a score is saved. Devices without haptics simply do nothing. */
export function confirmHaptic(): void {
  Haptics.selectionAsync().catch(() => undefined);
}
