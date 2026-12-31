import { Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui';
import { useThemeColors } from '@/hooks/useThemeColors';

export function HoleStep({
  direction,
  to,
  onPress,
}: {
  direction: 'back' | 'forward';
  to: { holeNumber: number };
  onPress: () => void;
}) {
  const colors = useThemeColors();
  const back = direction === 'back';
  const icon = (
    <Ionicons name={back ? 'chevron-back' : 'chevron-forward'} size={24} color={colors.primary} />
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Go ${direction} to hole ${to.holeNumber}`}
      onPress={onPress}
      className="min-h-touch min-w-touch flex-row items-center justify-center active:opacity-80"
    >
      {back ? icon : null}
      <Text variant="heading" tone="primary">
        {to.holeNumber}
      </Text>
      {back ? null : icon}
    </Pressable>
  );
}
