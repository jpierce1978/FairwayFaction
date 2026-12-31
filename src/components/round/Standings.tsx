import { View } from 'react-native';
import { Card, Text } from '@/components/ui';
import type { GameResultView } from '@/domains/rounds/finish';
import type { Leaderboard } from '@/games/core/types';

/** Every entrant of one competition: place, name, what the score is made of, score, progress. */
function LeaderboardView({ board }: { board: Leaderboard }) {
  return (
    <View className="gap-1">
      {board.title ? (
        <View className="mt-2">
          <Text variant="label">{board.title}</Text>
          <Text variant="caption" tone="muted">
            {board.status}
          </Text>
        </View>
      ) : null}
      {board.rows.map(({ id, position, name, score, progress, detail }) => (
        <View
          key={id}
          accessible
          accessibilityLabel={[
            position ? `${position.replace('T', 'Tied ')}. ${name}` : name,
            position ? score : null,
            progress,
            detail,
          ]
            .filter(Boolean)
            .join(', ')}
          className="min-h-touch flex-row items-center gap-3 border-t border-border py-2"
        >
          <Text variant="label" tone={position?.replace('T', '') === '1' ? 'primary' : 'muted'}>
            {position ?? '–'}
          </Text>
          <View className="flex-1">
            <Text variant="label">{name}</Text>
            {detail ? (
              <Text variant="caption" tone="muted">
                {detail}
              </Text>
            ) : null}
          </View>
          <View className="items-end">
            <Text variant="label">{score}</Text>
            <Text variant="caption" tone="muted">
              {progress}
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** One game's complete standings. `live` leaves out notes that only matter once a round is over. */
export function GameStandingsCard({
  game,
  live = false,
}: {
  game: GameResultView;
  live?: boolean;
}) {
  const notes = live && game.boards.length > 0 ? [] : game.notes;
  return (
    <Card className="gap-1">
      <Text variant="label" tone="muted">
        {game.name.toUpperCase()}
      </Text>
      {game.rules ? (
        <Text variant="caption" tone="muted">
          {game.rules}
        </Text>
      ) : null}
      <Text variant="heading">{game.headline}</Text>
      {game.boards.map((board) => (
        <LeaderboardView key={board.id} board={board} />
      ))}
      {notes.map((note) => (
        <Text key={note} variant="caption" tone="muted">
          {note}
        </Text>
      ))}
    </Card>
  );
}

/** Nothing at all when putts are not being tracked. */
export function PuttingCard({ board }: { board: Leaderboard | null }) {
  if (!board) return null;
  return (
    <Card className="gap-1">
      <Text variant="label" tone="muted">
        PUTTING
      </Text>
      <Text variant="caption" tone="muted">
        {board.status}
      </Text>
      <LeaderboardView board={board} />
    </Card>
  );
}
