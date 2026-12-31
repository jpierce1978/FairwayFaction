import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemeColors } from '@/hooks/useThemeColors';
import { Text } from './Text';

export interface SelectRowProps {
  title: string;
  detail?: string;
  selected: boolean;
  /** `many` can each be on or off; `one` replaces the current choice. */
  choose: 'one' | 'many';
  onPress: () => void;
}

/** A full-width choice. Selection shows as a filled icon and a heavier border, never color alone. */
export function SelectRow({ title, detail, selected, choose, onPress }: SelectRowProps) {
  const colors = useThemeColors();
  const icon =
    choose === 'one'
      ? selected
        ? 'radio-button-on'
        : 'radio-button-off'
      : selected
        ? 'checkbox'
        : 'square-outline';
  return (
    <Pressable
      accessibilityRole={choose === 'one' ? 'radio' : 'checkbox'}
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      className={`min-h-touch flex-row items-center gap-3 rounded-2xl border-2 bg-surface px-4 py-3 active:opacity-80 ${selected ? 'border-primary' : 'border-border'}`}
    >
      <Ionicons name={icon} size={26} color={selected ? colors.primary : colors.contentMuted} />
      <View className="flex-1">
        <Text variant="label">{title}</Text>
        {detail ? (
          <Text variant="caption" tone="muted">
            {detail}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
