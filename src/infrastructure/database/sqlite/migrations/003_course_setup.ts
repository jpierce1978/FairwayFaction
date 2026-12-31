import type { Migration } from '../migrator';

/**
 * Lets a round start before anyone has entered the course's pars, and remembers favorites and
 * where a course came from. Until now every par had to be saved, starting at 4, so a course that
 * is all par 4s was never filled in and its pars become guesses. Courses used for Modified
 * Stableford are left alone, because their points were already counted from those pars.
 */
export const migration003: Migration = {
  id: 3,
  name: 'course_setup',
  sql: `
ALTER TABLE holes ADD COLUMN par_is_guess INTEGER NOT NULL DEFAULT 0 CHECK (par_is_guess IN (0, 1));
ALTER TABLE courses ADD COLUMN catalog_key TEXT;
ALTER TABLE courses ADD COLUMN is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1));
ALTER TABLE courses ADD COLUMN is_quick INTEGER NOT NULL DEFAULT 0 CHECK (is_quick IN (0, 1));
UPDATE holes SET par_is_guess = 1
WHERE course_id NOT IN (SELECT course_id FROM holes WHERE par <> 4)
  AND course_id NOT IN (
    SELECT r.course_id FROM rounds r JOIN game_instances i ON i.round_id = r.id
    WHERE i.game_definition_key = 'modified-stableford');
`,
};
