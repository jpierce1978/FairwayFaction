import { useCallback, useEffect, useState } from 'react';
import { isPracticeData } from '@/dev/practiceRound';
import type { CourseDetails } from '@/domains/courses/setup';
import { guestPlayer, type SetupPlayer } from '@/domains/rounds/setup';
import { loadRoundContext } from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import type { CourseId, RoundId } from '@/types/ids';

export interface FactionFormChoices {
  courses: CourseDetails[];
  /** Every guest this golfer has added, those played with most recently first. */
  guests: SetupPlayer[];
  /** Set when the group is being made from a round. */
  fromRound: { guests: SetupPlayer[]; courseId: CourseId | null } | null;
}

/** What can be picked while saving a group. Read once, so nothing moves under a golfer's thumb. */
export function useFactionForm(roundId: RoundId | null) {
  const { db, courses, rounds } = useServices();
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [choices, setChoices] = useState<FactionFormChoices | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const load = async (): Promise<FactionFormChoices> => {
      const context = roundId ? await loadRoundContext(db, roundId) : null;
      return {
        courses: (await courses.list()).filter((c) => !isPracticeData(c.course.id)),
        guests: (await rounds.listGuests(userId))
          .filter((g) => !isPracticeData(g.id))
          .map((g) => guestPlayer(g.id, g.displayName)),
        fromRound: context && {
          guests: context.players.flatMap((p) =>
            p.guestProfileId ? [guestPlayer(p.guestProfileId, p.displayNameSnapshot)] : [],
          ),
          // An unnamed Quick Round is nobody's home course.
          courseId: context.course.isQuick ? null : context.round.courseId,
        },
      };
    };
    load().then(
      (next) => active && setChoices(next),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [attempt, courses, db, roundId, rounds, userId]);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  return { choices, failed, retry };
}
