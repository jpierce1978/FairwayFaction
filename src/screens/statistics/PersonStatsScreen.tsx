import { Pressable, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, EmptyState, Screen, Text } from '@/components/ui';
import type { FactionDetails } from '@/domains/factions/roster';
import {
  RECENT_ROUNDS,
  buildPersonStats,
  describeCard,
  describeTrend,
  formatAverage,
  formatAverageToPar,
  headToHead,
  type LengthStats,
  type PersonStats,
  type PuttingStats,
  type ScoreShare,
} from '@/domains/statistics/statistics';
import type { StatRound } from '@/domains/statistics/types';
import { useServices } from '@/providers/ServicesProvider';
import { FactionGate } from '@/screens/factions/FactionGate';
import { StatisticsGate } from './StatisticsGate';

/** The signed-in golfer's own statistics (UX_SPEC §36). */
export function MyStatsScreen() {
  return (
    <StatisticsGate>
      {(rounds, userId) => <PersonStatsView rounds={rounds} personId={userId} me={userId} />}
    </StatisticsGate>
  );
}

/** One golfer, from the rounds shared with them, or only those that count for one group. */
export function GolferStatsScreen() {
  const { personId, faction: factionId } = useLocalSearchParams<{
    personId: string;
    faction?: string;
  }>();
  const view = (group?: FactionDetails) => (
    <StatisticsGate>
      {(rounds, userId) => (
        <PersonStatsView
          rounds={group ? rounds.filter((r) => r.factionId === group.faction.id) : rounds}
          personId={personId}
          me={userId}
          groupName={group?.faction.name}
        />
      )}
    </StatisticsGate>
  );
  return factionId ? <FactionGate factionId={factionId}>{view}</FactionGate> : view();
}

function PersonStatsView({
  rounds,
  personId,
  me,
  groupName,
}: {
  rounds: StatRound[];
  personId: string;
  me: string;
  /** Set when only one group's rounds are counted. */
  groupName?: string;
}) {
  const router = useRouter();
  const stats = buildPersonStats(rounds, personId);
  const isMe = personId === me;
  if (!stats) {
    return (
      <Screen topInset={false}>
        <EmptyState
          title={isMe ? 'None of your scores yet.' : 'No scores for this golfer.'}
          message={
            isMe
              ? 'Your statistics start with the first finished round you have a score in.'
              : 'They have no scores in the finished rounds on this phone.'
          }
          actionLabel="View Standings"
          onAction={() => router.dismissTo('/statistics/standings')}
        />
      </Screen>
    );
  }
  return (
    <Screen topInset={false}>
      <View>
        <Text variant="title" accessibilityRole="header">
          {stats.name}
        </Text>
        <Text tone="muted">
          {stats.cards.length} finished {stats.cards.length === 1 ? 'round' : 'rounds'} •{' '}
          {stats.holesScored} holes
        </Text>
        {groupName ? <Text tone="muted">{`Only rounds that count for ${groupName}`}</Text> : null}
      </View>
      {isMe ? null : <AgainstYou rounds={rounds} personId={personId} me={me} />}
      {stats.lengths.length === 0 ? (
        <Card>
          <Text>Averages appear after the first round with a score on every hole.</Text>
        </Card>
      ) : (
        stats.lengths.map((length) => <LengthCard key={length.courseHoles} stats={length} />)
      )}
      {stats.scoring.length > 0 ? (
        <>
          <ScoringCard scoring={stats.scoring} />
          <ByParCard stats={stats} />
        </>
      ) : null}
      {stats.holesWithoutPar > 0 ? (
        <Text tone="muted">
          {`${stats.holesWithoutPar === 1 ? '1 hole has' : `${stats.holesWithoutPar} holes have`} no par set, so ${stats.holesWithoutPar === 1 ? "it isn't" : "they aren't"} compared with par. Open a round below to set its pars.`}
        </Text>
      ) : null}
      {stats.putting ? <PuttingCard putting={stats.putting} /> : null}
      <WinsCard stats={stats} />
      <RecentCard stats={stats} />
      {isMe && !groupName ? (
        <Button
          label="View Standings"
          variant="secondary"
          onPress={() => router.push('/statistics/standings')}
        />
      ) : null}
    </Screen>
  );
}

function CardTitle({ children }: { children: string }) {
  return (
    <Text variant="label" tone="muted" accessibilityRole="header">
      {children}
    </Text>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${value}`}
      className="flex-row justify-between gap-3"
    >
      <Text className="flex-1">{label}</Text>
      <Text variant="label">{value}</Text>
    </View>
  );
}

function AgainstYou({
  rounds,
  personId,
  me,
}: {
  rounds: StatRound[];
  personId: string;
  me: string;
}) {
  const record = headToHead(rounds, me, personId);
  return (
    <Card className="gap-1">
      <CardTitle>YOU AGAINST THEM</CardTitle>
      {record ? (
        <>
          <Text variant="heading">
            {`${record.won} won • ${record.lost} lost • ${record.tied} tied`}
          </Text>
          <Text variant="caption" tone="muted">
            Lower total score, in rounds you both finished
          </Text>
        </>
      ) : (
        <Text>No round yet where you both have every score.</Text>
      )}
    </Card>
  );
}

function LengthCard({ stats }: { stats: LengthStats }) {
  const { best } = stats;
  return (
    <Card className="gap-2">
      <CardTitle>{`${stats.courseHoles}-HOLE ROUNDS`}</CardTitle>
      <View accessible className="flex-row flex-wrap items-baseline gap-x-2">
        <Text variant="display">{formatAverage(stats.averageGross)}</Text>
        <Text tone="muted">
          {stats.averageToPar === null
            ? 'average'
            : `average, ${formatAverageToPar(stats.averageToPar)} to par`}
        </Text>
      </View>
      {stats.averageToPar !== null && stats.toParRounds < stats.rounds ? (
        <Text variant="caption" tone="muted">
          {`To par from the ${stats.toParRounds === 1 ? 'round' : `${stats.toParRounds} rounds`} with every par set`}
        </Text>
      ) : null}
      <Line label="Full rounds" value={`${stats.rounds}`} />
      <Line label="Best" value={describeCard(best)} />
      <Text variant="caption" tone="muted">
        {`${best.round.courseName}, ${longDate(best.round.playedAt)}`}
      </Text>
      {stats.recentToPar === null || stats.averageToPar === null ? null : (
        <Text>
          {`Last ${RECENT_ROUNDS} rounds: ${formatAverageToPar(stats.recentToPar)}, ${describeTrend(stats.recentToPar, stats.averageToPar)}`}
        </Text>
      )}
    </Card>
  );
}

function ScoringCard({ scoring }: { scoring: ScoreShare[] }) {
  return (
    <Card className="gap-3">
      <CardTitle>SCORES BY HOLE</CardTitle>
      {scoring.map(({ label, count, share }) => {
        const percent = Math.round(share * 100);
        return (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label}, ${count}, ${percent} percent`}
            className="gap-1"
          >
            <View className="flex-row justify-between gap-3">
              <Text className="flex-1">{label}</Text>
              <Text variant="label">{`${count} (${percent}%)`}</Text>
            </View>
            <View className="h-2 overflow-hidden rounded bg-surface-muted">
              <View className="h-2 rounded bg-primary" style={{ width: `${share * 100}%` }} />
            </View>
          </View>
        );
      })}
    </Card>
  );
}

function ByParCard({ stats }: { stats: PersonStats }) {
  return (
    <Card className="gap-2">
      <CardTitle>AVERAGE BY PAR</CardTitle>
      {stats.byPar.map(({ par, averageStrokes }) => (
        <Line
          key={par}
          label={`Par ${par}s`}
          value={`${averageStrokes.toFixed(2)} (${formatAverageToPar(averageStrokes - par)})`}
        />
      ))}
    </Card>
  );
}

function PuttingCard({ putting }: { putting: PuttingStats }) {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  return (
    <Card className="gap-2">
      <CardTitle>PUTTING</CardTitle>
      <Line label="Putts per hole" value={putting.perHole.toFixed(2)} />
      {putting.perRound === null ? null : (
        <Line label="Putts per 18 holes" value={formatAverage(putting.perRound)} />
      )}
      <Line label="One putt or fewer" value={percent(putting.oneOrFewer)} />
      <Line label="Three putts or more" value={percent(putting.threeOrMore)} />
      <Text variant="caption" tone="muted">
        {`From the ${putting.holes === 1 ? 'hole' : `${putting.holes} holes`} where putts were entered`}
      </Text>
    </Card>
  );
}

function WinsCard({ stats }: { stats: PersonStats }) {
  const { registry } = useServices();
  const { won, decided } = stats.wins;
  return (
    <Card className="gap-2">
      <CardTitle>GAME WINS</CardTitle>
      {decided === 0 ? (
        <Text>No games decided yet.</Text>
      ) : (
        <>
          <Text variant="heading">{`Won ${won} of ${decided}`}</Text>
          {stats.games.map((game) => (
            <Line
              key={game.gameKey}
              label={registry.has(game.gameKey) ? registry.get(game.gameKey).name : 'Other game'}
              value={`${game.won} of ${game.decided}`}
            />
          ))}
          <Text variant="caption" tone="muted">
            Alone or with a team. Front, back and overall count separately. Ties are left out.
          </Text>
        </>
      )}
    </Card>
  );
}

function RecentCard({ stats }: { stats: PersonStats }) {
  const router = useRouter();
  return (
    <View className="gap-2">
      <CardTitle>LATEST ROUNDS</CardTitle>
      {stats.cards.slice(0, RECENT_ROUNDS).map((card) => {
        const { id, courseName, playedAt } = card.round;
        const score = describeCard(card);
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={`Results, ${courseName}, ${longDate(playedAt)}, ${score}`}
            onPress={() => router.push(`/round-results/${id}`)}
            className="min-h-touch flex-row items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3 active:opacity-80"
          >
            <View className="flex-1">
              <Text variant="label">{courseName}</Text>
              <Text variant="caption" tone="muted">
                {longDate(playedAt)}
              </Text>
            </View>
            <Text variant="label">{score}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
