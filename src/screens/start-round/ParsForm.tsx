import { View } from 'react-native';
import { Button, Text } from '@/components/ui';
import { PAR_CHOICES, totalPar, type Par } from '@/domains/courses/setup';

/** Each hole's par in one tap. Holes left alone stay unset, never a guess. */
export function ParsForm({
  pars,
  locked = [],
  onChange,
}: {
  pars: readonly Par[];
  /** Holes whose par a finished round already used. */
  locked?: readonly boolean[];
  onChange: (pars: Par[]) => void;
}) {
  const known = pars.filter((par) => par !== null);
  const left = pars.length - known.length;
  return (
    <View className="gap-2">
      {pars.map((par, i) =>
        locked[i] ? (
          <Text key={i} variant="label">{`Hole ${i + 1}: par ${par}`}</Text>
        ) : (
          <View key={i} className="flex-row items-center gap-2">
            <Text variant="label" className="w-16">
              Hole {i + 1}
            </Text>
            {PAR_CHOICES.map((choice) => (
              <Button
                key={choice}
                className="flex-1 border-2 border-primary"
                label={`${choice}`}
                accessibilityLabel={`Hole ${i + 1}, par ${choice}`}
                accessibilityState={{ selected: choice === par }}
                variant={choice === par ? 'primary' : 'secondary'}
                onPress={() => onChange(pars.map((p, hole) => (hole === i ? choice : p)))}
              />
            ))}
          </View>
        ),
      )}
      {left > 0 ? (
        <Button
          label={left === pars.length ? 'Set Every Hole to Par 4' : 'Set the Rest to Par 4'}
          variant="secondary"
          onPress={() => onChange(pars.map((par) => par ?? 4))}
        />
      ) : null}
      <View accessibilityLiveRegion="polite">
        <Text variant="heading">
          {left === 0
            ? `Total par ${totalPar(known)}`
            : `${left} ${left === 1 ? 'hole has' : 'holes have'} no par`}
        </Text>
        <Text tone="muted">
          {left === 0
            ? 'Check this against the scorecard before saving.'
            : 'You can add the rest any time.'}
        </Text>
      </View>
    </View>
  );
}
