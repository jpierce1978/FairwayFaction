import { View } from 'react-native';
import { Button, Text } from '@/components/ui';
import type { Saves } from '@/hooks/useSaves';

/** What was just saved, with its Undo, or that it was not. */
export function SavedNotice({ saves }: { saves: Saves }) {
  return (
    <>
      {saves.error ? (
        <Text tone="danger" accessibilityRole="alert">
          {saves.error}
        </Text>
      ) : null}
      {saves.lastSaved ? (
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-1" accessibilityLiveRegion="polite">
            <Text variant="label">{saves.lastSaved}</Text>
            <Text variant="caption" tone="muted">
              Saved on this phone
            </Text>
          </View>
          <Button label="Undo" variant="ghost" onPress={saves.undo} />
        </View>
      ) : null}
    </>
  );
}
