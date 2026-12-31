import { useRef, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, EmptyState, Screen, Text } from '@/components/ui';
import {
  buildRoundCheck,
  openMessages,
  type RoundCheckItem,
  type ScoreTarget,
} from '@/domains/rounds/finish';
import { isRoundOpenForScoring } from '@/domains/scoring/access';
import type { LoadedRound } from '@/hooks/useRound';
import { useThemeColors } from '@/hooks/useThemeColors';
import {
  RoundCheckChangedError,
  RoundNotFinishableError,
} from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import { asId, type RoundId } from '@/types/ids';
import { RoundGate } from './RoundGate';

/** Round Check (UX_SPEC §31, SCREEN_CONTRACTS §15): shows what is open before anything is final. */
export function RoundCheckScreen() {
  const params = useLocalSearchParams<{ roundId: string }>();
  const roundId: RoundId = asId<'RoundId'>(params.roundId);
  return (
    <RoundGate key={roundId} roundId={roundId}>
      {(round, reload) => <Check round={round} reload={reload} />}
    </RoundGate>
  );
}

function Check({ round, reload }: { round: LoadedRound; reload: () => void }) {
  const router = useRouter();
  const { registry, rounds } = useServices();
  const { session } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const { context, instances, canFinish, isPractice } = round;
  const { id: roundId, status } = context.round;

  if (status === 'COMPLETE' && !saving) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title="This round is finished."
          message="Its scores and results are saved on this phone."
          actionLabel="View Results"
          onAction={() => router.replace(`/round-results/${roundId}`)}
        />
      </Screen>
    );
  }
  if (!canFinish || !isRoundOpenForScoring(context.round)) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title="You can't finish this round."
          message={
            isPractice
              ? 'This is a practice round with sample data. Start a real round to finish one.'
              : 'Only the organizer can finish it, while it is being played.'
          }
          actionLabel="Return to Round"
          onAction={() => router.dismissTo(`/round/${roundId}/score`)}
        />
      </Screen>
    );
  }

  const check = buildRoundCheck(registry, context, instances);
  // Ties and unavailable games have nothing to go back and enter.
  const fixable = check.items.some((i) => i.fix !== null);
  const finish = async () => {
    if (busy.current || !session) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      await rounds.finishRound(roundId, session.user.id, openMessages(check));
      router.replace(`/round-results/${roundId}`);
    } catch (e) {
      if (e instanceof RoundCheckChangedError) {
        setError('The round changed since this check. Please look at it again.');
        reload();
      } else if (e instanceof RoundNotFinishableError) {
        setError(e.message);
        reload();
      } else {
        setError(
          "The round wasn't finished, and nothing changed. Your scores are safe on this phone. Please try again.",
        );
      }
      busy.current = false;
      setSaving(false);
    }
  };
  const fix = ({ roundPlayerId, holeId }: ScoreTarget) =>
    router.dismissTo(`/round/${roundId}/score?player=${roundPlayerId}&hole=${holeId}`);

  return (
    <Screen topInset={false}>
      <View>
        <Text variant="title" accessibilityRole="header">
          {check.clean ? 'Ready to finish' : 'Check before you finish'}
        </Text>
        <Text tone="muted">{context.course.name}</Text>
      </View>
      <View className="gap-2">
        {check.items.map((item) => (
          <CheckRow key={item.id} item={item} onFix={fix} />
        ))}
      </View>
      {error ? (
        <Text tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      {check.blocked ? null : (
        <View className="gap-2">
          {check.clean ? null : (
            <Text tone="muted">
              {fixable
                ? 'You can finish anyway. What is missing stays empty, and nothing is made up.'
                : 'You can finish now. Nothing is decided for you.'}
            </Text>
          )}
          <Button
            label={fixable ? 'Finish Anyway' : 'Finish Round'}
            variant={fixable ? 'secondary' : 'primary'}
            loading={saving}
            onPress={() => void finish()}
          />
        </View>
      )}
      <Button
        label="Return to Round"
        variant="ghost"
        onPress={() => router.dismissTo(`/round/${roundId}/score`)}
      />
      <Text variant="caption" tone="muted" className="text-center">
        Works without a signal. You can reopen a finished round to fix a mistake.
      </Text>
    </Screen>
  );
}

const STATE_LABEL: Record<RoundCheckItem['state'], string> = {
  DONE: 'Done',
  OPEN: 'Needs a look',
  BLOCKED: 'Must be fixed',
};

function CheckRow({ item, onFix }: { item: RoundCheckItem; onFix: (target: ScoreTarget) => void }) {
  const colors = useThemeColors();
  const { fix } = item;
  const done = item.state === 'DONE';
  return (
    <Card className="gap-2">
      <View
        accessible
        accessibilityLabel={`${STATE_LABEL[item.state]}. ${item.message}`}
        className="flex-row items-center gap-3"
      >
        <Ionicons
          name={done ? 'checkmark-circle' : 'alert-circle'}
          size={26}
          color={done ? colors.success : colors.warning}
        />
        <Text className="flex-1">{item.message}</Text>
      </View>
      {fix ? (
        <Button
          label={item.fixLabel ?? 'Enter Scores'}
          accessibilityLabel={`${item.fixLabel ?? 'Enter scores'}. ${item.message}`}
          onPress={() => onFix(fix)}
        />
      ) : null}
    </Card>
  );
}
