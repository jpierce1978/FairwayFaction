import type { Migration } from '../migrator';

/**
 * Who was first on the green, closest to the hole and first in, for games that strokes alone
 * cannot decide. One row per award for each group on a hole; a null player means the group
 * agreed that nobody earned it.
 */
export const migration002: Migration = {
  id: 2,
  name: 'hole_awards',
  sql: `
CREATE TABLE hole_awards (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  hole_id TEXT NOT NULL,
  scoring_group_id TEXT,
  kind TEXT NOT NULL,
  round_player_id TEXT REFERENCES round_players(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  device_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  sync_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (sync_status IN ('LOCAL_ONLY', 'PENDING', 'SYNCED', 'CONFLICT'))
);
CREATE UNIQUE INDEX idx_hole_awards_key
  ON hole_awards(round_id, hole_id, COALESCE(scoring_group_id, ''), kind);
`,
};
