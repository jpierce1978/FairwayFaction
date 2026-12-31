import { Pressable, View } from 'react-native';
import { Text } from './Text';

export interface SegmentedProps<T extends string | number> {
  /** Read out before the choices, e.g. "Rank by". */
  label: string;
  options: readonly { value: T; label: string }[];
  selected: T;
  onSelect: (value: T) => void;
}

/** A short row of choices, one always on. The chosen one is filled and heavier, never color alone. */
export function Segmented<T extends string | number>({
  label,
  options,
  selected,
  onSelect,
}: SegmentedProps<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row gap-2">
      {options.map((option) => {
        const on = option.value === selected;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: on }}
            onPress={() => onSelect(option.value)}
            className={`min-h-touch flex-1 items-center justify-center rounded-xl border-2 px-2 active:opacity-80 ${on ? 'border-primary bg-primary' : 'border-border bg-surface'}`}
          >
            <Text
              variant={on ? 'label' : 'body'}
              tone={on ? 'onPrimary' : 'default'}
              className="text-center"
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
