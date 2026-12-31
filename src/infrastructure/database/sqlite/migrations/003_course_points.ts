import type { Migration } from '../migrator';

/**
 * Greens, bunkers and other spots a golfer marked by standing on them. They belong to the
 * course, so every later round there has them. Positions stay on this phone (D-93).
 */
export const migration003: Migration = {
  id: 3,
  name: 'course_points',
  sql: `
CREATE TABLE course_points (
  id TEXT PRIMARY KEY,
  hole_id TEXT NOT NULL REFERENCES holes(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('FRONT', 'CENTER', 'BACK', 'BUNKER', 'WATER', 'TARGET')),
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy_meters REAL NOT NULL,
  marked_at TEXT NOT NULL,
  marked_by TEXT NOT NULL
);
CREATE INDEX idx_course_points_hole ON course_points(hole_id);
CREATE UNIQUE INDEX idx_course_points_green
  ON course_points(hole_id, kind) WHERE kind IN ('FRONT', 'CENTER', 'BACK');
`,
};
