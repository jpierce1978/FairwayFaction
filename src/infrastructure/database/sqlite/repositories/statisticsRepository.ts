import type { StatPlayer, StatResult, StatRound } from '@/domains/statistics/types';
import { asId, type UserId } from '@/types/ids';
import type { SqlDatabase } from '../types';

/** Finished rounds this person organized or played in, the same ones Home lists. */
const VISIBLE_ROUNDS = `
  SELECT r.id FROM rounds r
  WHERE r.status = 'COMPLETE' AND (r.created_by = ? OR EXISTS (
    SELECT 1 FROM round_players me WHERE me.round_id = r.id AND me.user_id = ?))`;

/** Read only. SQL counts holes; what the counts mean is decided in domains/statistics. */
export class StatisticsRepository {
  constructor(private readonly db: SqlDatabase) {}

  /** Newest first. */
  async loadRounds(userId: UserId): Promise<StatRound[]> {
    const params = [userId, userId];
    const [rounds, players, tallies, putts, results] = await Promise.all([
      this.db.all<{
        id: string;
        faction_id: string | null;
        course_name: string;
        course_holes: number;
        played_at: string;
      }>(
        `SELECT r.id, r.faction_id, c.name AS course_name, COALESCE(r.started_at, r.completed_at) AS played_at,
           (SELECT COUNT(*) FROM holes h WHERE h.course_id = c.id) AS course_holes
         FROM rounds r
         JOIN courses c ON c.id = r.course_id
         WHERE r.id IN (${VISIBLE_ROUNDS})
         ORDER BY played_at DESC, r.rowid DESC`,
        params,
      ),
      this.db.all<{
        id: string;
        round_id: string;
        person_id: string;
        name: string;
        team_id: string | null;
        status: string;
      }>(
        `SELECT p.id, p.round_id, COALESCE(p.user_id, p.guest_profile_id) AS person_id,
           p.display_name_snapshot AS name, p.status,
           (SELECT m.team_id FROM round_team_members m WHERE m.round_player_id = p.id) AS team_id
         FROM round_players p
         WHERE p.round_id IN (${VISIBLE_ROUNDS})
         ORDER BY p.start_order, p.id`,
        params,
      ),
      this.db.all<{
        round_player_id: string;
        known_par: number | null;
        strokes: number;
        count: number;
      }>(
        `SELECT s.round_player_id, CASE h.par_is_guess WHEN 0 THEN h.par END AS known_par,
           s.gross_score AS strokes, COUNT(*) AS count
         FROM score_events s
         JOIN rounds r ON r.id = s.round_id
         JOIN holes h ON h.id = s.hole_id AND h.course_id = r.course_id
         WHERE s.round_id IN (${VISIBLE_ROUNDS})
         GROUP BY s.round_player_id, known_par, s.gross_score`,
        params,
      ),
      this.db.all<{ round_player_id: string; putts: number; count: number }>(
        `SELECT s.round_player_id, s.putts, COUNT(*) AS count
         FROM score_events s
         JOIN rounds r ON r.id = s.round_id
         JOIN holes h ON h.id = s.hole_id AND h.course_id = r.course_id
         WHERE s.putts IS NOT NULL AND s.round_id IN (${VISIBLE_ROUNDS})
         GROUP BY s.round_player_id, s.putts`,
        params,
      ),
      this.db.all<{
        round_id: string;
        game_key: string;
        winner_type: StatResult['winnerType'];
        winner_id: string;
        entrant_ids: string | null;
      }>(
        `SELECT i.round_id, i.game_definition_key AS game_key, g.winner_type, g.winner_id,
           json_extract(g.metadata, '$.entrantIds') AS entrant_ids
         FROM game_results g
         JOIN game_instances i ON i.id = g.game_instance_id
         WHERE i.round_id IN (${VISIBLE_ROUNDS})
         ORDER BY g.rowid`,
        params,
      ),
    ]);

    const byRound = new Map<string, StatRound>(
      rounds.map((r) => [
        r.id,
        {
          id: asId<'RoundId'>(r.id),
          factionId: r.faction_id === null ? null : asId<'FactionId'>(r.faction_id),
          courseName: r.course_name,
          courseHoles: r.course_holes,
          playedAt: r.played_at,
          players: [],
          results: [],
        },
      ]),
    );
    const byPlayer = new Map<string, StatPlayer>();
    for (const p of players) {
      const player: StatPlayer = {
        roundPlayerId: p.id,
        personId: p.person_id,
        name: p.name,
        teamId: p.team_id,
        withdrawn: p.status === 'WITHDRAWN',
        holes: [],
        putts: [],
      };
      byPlayer.set(p.id, player);
      byRound.get(p.round_id)?.players.push(player);
    }
    for (const { round_player_id, known_par: par, ...tally } of tallies)
      byPlayer.get(round_player_id)?.holes.push({ par, ...tally });
    for (const { round_player_id, ...tally } of putts)
      byPlayer.get(round_player_id)?.putts.push(tally);
    for (const r of results)
      byRound.get(r.round_id)?.results.push({
        gameKey: r.game_key,
        winnerType: r.winner_type,
        winnerId: r.winner_id,
        entrantIds: r.entrant_ids === null ? null : (JSON.parse(r.entrant_ids) as string[]),
      });
    return [...byRound.values()];
  }
}
