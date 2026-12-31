import type { Migration } from '../migrator';

/**
 * Shots a golfer chose to track. A row without a club is the shot in play: its start is locked
 * and it waits for the ball to be found, even if the app closes. Positions stay on this phone (D-96).
 */
export const migration005: Migration = {
  id: 5,
  name: 'shots',
  sql: `
CREATE TABLE shots (
  id TEXT PRIMARY KEY,
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  round_player_id TEXT NOT NULL REFERENCES round_players(id) ON DELETE CASCADE,
  hole_id TEXT NOT NULL,
  start_latitude REAL NOT NULL,
  start_longitude REAL NOT NULL,
  start_accuracy_meters REAL,
  started_at_ms INTEGER NOT NULL,
  club TEXT,
  end_latitude REAL,
  end_longitude REAL,
  end_accuracy_meters REAL,
  ended_at_ms INTEGER,
  distance_yards REAL,
  accuracy_sum_meters REAL,
  saved_at_ms INTEGER,
  counts INTEGER NOT NULL DEFAULT 1 CHECK (counts IN (0, 1)),
  CHECK ((club IS NULL) = (distance_yards IS NULL) AND (club IS NULL) = (saved_at_ms IS NULL)
    AND (club IS NULL) = (end_latitude IS NULL) AND (club IS NULL) = (end_longitude IS NULL)
    AND (club IS NULL) = (ended_at_ms IS NULL) AND (club IS NULL) = (accuracy_sum_meters IS NULL))
);
CREATE INDEX idx_shots_round_player ON shots(round_player_id);
CREATE UNIQUE INDEX idx_shots_in_play ON shots(round_player_id) WHERE club IS NULL;
`,
};
