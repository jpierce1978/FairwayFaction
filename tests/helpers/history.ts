import { DEFAULT_STROKE_PLAY_CONFIG, STROKE_PLAY_KEY } from '@/games/stroke-play';
import { openMessages, buildRoundCheck } from '@/domains/rounds/finish';
import type { GameRegistry } from '@/games/core/registry';
import type { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { asId } from '@/types/ids';
import { USER } from './fixtures';
import { PARS } from './scoring';

/** Who appears in made-up rounds: JP is the signed-in golfer, the others are guests. */
export const PEOPLE = { JP: USER as string, Paul: 'guest-paul', Ann: 'guest-ann' };
type Name = keyof typeof PEOPLE;
type Strokes = readonly (number | null)[];

export interface PastRound {
  id: string;
  /** Day of October 2026. */
  day: number;
  holes?: 9 | 18;
  /** Strokes from hole 1; null is a hole with no score. */
  cards: Partial<Record<Name, Strokes>>;
  createdBy?: string;
  games?: { key: string; configuration: object }[];
  teams?: Record<string, Name[]>;
  finish?: boolean;
}

/** Saves a round with its scores, then finishes it the way the app does. */
export async function playRound(
  db: SqlDatabase,
  rounds: RoundRepository,
  registry: GameRegistry,
  past: PastRound,
): Promise<void> {
  const { id, day, holes = 18, cards, createdBy = USER, teams = {}, finish = true } = past;
  const games = past.games ?? [{ key: STROKE_PLAY_KEY, configuration: DEFAULT_STROKE_PLAY_CONFIG }];
  const course = `course-${holes}`;
  const at = `2026-10-${String(day).padStart(2, '0')}T17:00:00.000Z`;
  await db.run(
    `INSERT OR IGNORE INTO courses (id, name, timezone, number_of_holes) VALUES (?, ?, 'UTC', ?)`,
    [course, `Course ${holes}`, holes],
  );
  for (const [i, par] of PARS.slice(0, holes).entries())
    await db.run(
      'INSERT OR IGNORE INTO holes (id, course_id, hole_number, par) VALUES (?, ?, ?, ?)',
      [`${course}-${i + 1}`, course, i + 1, par],
    );
  await db.run(
    `INSERT INTO rounds (id, course_id, status, created_by, started_at) VALUES (?, ?, 'ACTIVE', ?, ?)`,
    [id, course, createdBy, at],
  );
  for (const [order, [name, strokes]] of Object.entries(cards).entries()) {
    const person = PEOPLE[name as Name];
    await db.run(
      `INSERT INTO round_players (id, round_id, user_id, guest_profile_id, display_name_snapshot, start_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [`${id}-${name}`, id, ...(person === USER ? [person, null] : [null, person]), name, order],
    );
    for (const [i, gross] of strokes.entries())
      if (gross !== null)
        await db.run(
          `INSERT INTO score_events (id, round_id, round_player_id, hole_id, gross_score, updated_at, updated_by, device_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'd')`,
          [`${id}-${name}-${i}`, id, `${id}-${name}`, `${course}-${i + 1}`, gross, at, USER],
        );
  }
  for (const [team, members] of Object.entries(teams)) {
    await db.run('INSERT INTO round_teams VALUES (?, ?, ?, 0)', [`${id}-${team}`, id, team]);
    for (const name of members)
      await db.run('INSERT INTO round_team_members VALUES (?, ?)', [
        `${id}-${team}`,
        `${id}-${name}`,
      ]);
  }
  for (const [i, game] of games.entries())
    await db.run(`INSERT INTO game_instances VALUES (?, ?, ?, 1, NULL, ?, 'ACTIVE')`, [
      `${id}-g${i}`,
      id,
      game.key,
      JSON.stringify(game.configuration),
    ]);
  if (!finish) return;
  const roundId = asId<'RoundId'>(id);
  const context = (await loadRoundContext(db, roundId))!;
  const check = buildRoundCheck(registry, context, await loadGameInstances(db, roundId));
  await rounds.finishRound(roundId, asId<'UserId'>(createdBy), openMessages(check));
}
