import { View } from 'react-native';
import { SelectRow } from '@/components/ui';
import { describeFaction, type FactionDetails } from '@/domains/factions/roster';
import type { FactionId } from '@/types/ids';

/** Which group a round counts for, or none. */
export function FactionChoices({
  factions,
  selected,
  onSelect,
}: {
  factions: readonly FactionDetails[];
  selected: FactionId | null;
  onSelect: (factionId: FactionId | null) => void;
}) {
  return (
    <View className="gap-2" accessibilityRole="radiogroup">
      {factions.map((details) => (
        <SelectRow
          key={details.faction.id}
          choose="one"
          title={details.faction.name}
          detail={describeFaction(details)}
          selected={selected === details.faction.id}
          onPress={() => onSelect(details.faction.id)}
        />
      ))}
      <SelectRow
        choose="one"
        title="No group"
        detail="Still counts in your own statistics"
        selected={selected === null}
        onPress={() => onSelect(null)}
      />
    </View>
  );
}
