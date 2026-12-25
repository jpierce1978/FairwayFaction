import type { RoundContext } from '@/games/core/types';
import type { ScoreEvent } from '@/domains/scoring/types';
import { asId } from '@/types/ids';
import { contextWith, makeScore } from './context';

/** Par 72: 36 out, 36 in. */
export const PARS = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];

/** A player's card from hole 1; null is a hole with no score entered. */
export function card(player: string, strokes: readonly (number | null)[]): ScoreEvent[] {
  return strokes.flatMap((gross, i) =>
    gross === null
      ? []
      : [
          {
            ...makeScore(player, 0, gross),
            id: asId<'ScoreEventId'>(`s-${player}-${i + 1}`),
            holeId: asId<'HoleId'>(`h${i + 1}`),
          },
        ],
  );
}

/** PARS with strokes added on the given holes: parsPlus({ 1: 1, 18: -1 }). */
export const parsPlus = (changes: Record<number, number> = {}): number[] =>
  PARS.map((par, i) => par + (changes[i + 1] ?? 0));

export function fullCourse(over: Partial<RoundContext> = {}, holeCount: 9 | 18 = 18): RoundContext {
  const base = contextWith();
  return {
    ...base,
    course: { ...base.course, numberOfHoles: holeCount },
    holes: PARS.slice(0, holeCount).map((par, i) => ({
      id: asId<'HoleId'>(`h${i + 1}`),
      courseId: base.course.id,
      holeNumber: i + 1,
      par,
    })),
    ...over,
  };
}

/** teamsOf({ A: ['a1', 'a2'] }) → round teams and their members. */
export function teamsOf(
  teams: Record<string, string[]>,
): Pick<RoundContext, 'teams' | 'teamMembers'> {
  const roundId = asId<'RoundId'>('r1');
  return {
    teams: Object.keys(teams).map((id, displayOrder) => ({
      id: asId<'RoundTeamId'>(id),
      roundId,
      name: `Team ${id}`,
      displayOrder,
    })),
    teamMembers: Object.entries(teams).flatMap(([id, members]) =>
      members.map((m) => ({
        teamId: asId<'RoundTeamId'>(id),
        roundPlayerId: asId<'RoundPlayerId'>(m),
      })),
    ),
  };
}
