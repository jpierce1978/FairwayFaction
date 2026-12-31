import { useState } from 'react';
import { useRouter } from 'expo-router';
import { Button, Card, ErrorState, Screen, StatusPill, Text } from '@/components/ui';
import { isRoundOpenForScoring } from '@/domains/scoring/access';
import { scorecardText } from '@/domains/scoring/scorecardText';
import { useRound } from '@/hooks/useRound';
import { useRoundId } from '@/providers/RoundIdProvider';
import { copyLabel, shareText } from '@/utils/shareText';

/** Rare actions live here, away from Score (SCREEN_CONTRACTS §14). It is also the way back Home. */
export function RoundMenuScreen() {
  const router = useRouter();
  const roundId = useRoundId();
  const state = useRound(roundId);
  const round = state.status === 'ready' ? state.round : null;
  const { context } = round ?? {};
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        Round
      </Text>
      {state.status === 'error' ? (
        <ErrorState
          title="Couldn't open this round"
          message="Its scores are safe on this phone. Please try again."
          onRetry={state.reload}
        />
      ) : null}
      {state.status === 'notFound' ? (
        <Text tone="muted">{"This round isn't on this phone."}</Text>
      ) : null}
      {round && context ? (
        <Card className="gap-3">
          <Text variant="heading">{context.course.name}</Text>
          <Text tone="muted">
            {[...context.players]
              .sort((a, b) => a.startOrder - b.startOrder)
              .map((p) => p.displayNameSnapshot)
              .join(', ')}
          </Text>
          {round.isPractice ? (
            <Text tone="muted">
              This is a practice round with sample data, so it can&apos;t be finished.
            </Text>
          ) : context.round.status === 'COMPLETE' ? (
            <>
              <StatusPill label="Finished" tone="success" />
              <Button
                label="View Results"
                onPress={() => router.push(`/round-results/${roundId}`)}
              />
            </>
          ) : round.canFinish && isRoundOpenForScoring(context.round) ? (
            <Button label="Finish Round" onPress={() => router.push(`/round-check/${roundId}`)} />
          ) : (
            <Text tone="muted">The organizer finishes this round.</Text>
          )}
        </Card>
      ) : null}
      {round && context ? (
        <Button
          label={copied === 'yes' ? 'Scores Copied' : copyLabel}
          variant="secondary"
          onPress={() =>
            void shareText(scorecardText(context)).then(
              () => setCopied('yes'),
              () => setCopied('failed'),
            )
          }
        />
      ) : null}
      {copied === 'failed' ? (
        <Text tone="danger" accessibilityRole="alert">
          The scores couldn&apos;t be copied. They are still saved here.
        </Text>
      ) : null}
      <Button label="Leave Round View" variant="secondary" onPress={() => router.replace('/')} />
      <Text variant="caption" tone="muted">
        Coming later: full scorecard, changing players or teams, and sync status.
      </Text>
    </Screen>
  );
}
