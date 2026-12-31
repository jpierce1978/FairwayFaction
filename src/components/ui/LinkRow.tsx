import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { useThemeColors } from '@/hooks/useThemeColors';

/** A full-width row that opens something, e.g. a group or its last round. */
export function LinkRow({
  title,
  detail,
  accessibilityLabel,
  onPress,
}: {
  title: string;
  detail?: string;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const colors = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, detail].filter(Boolean).join(', ')}
      onPress={onPress}
      className="min-h-touch flex-row items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-3 active:opacity-80"
    >
      <View className="flex-1">
        <Text variant="label">{title}</Text>
        {detail ? (
          <Text variant="caption" tone="muted">
            {detail}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={22} color={colors.contentMuted} />
    </Pressable>
  );
}
