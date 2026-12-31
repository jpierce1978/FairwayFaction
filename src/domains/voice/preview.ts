/** What the golfer checks before anything is saved. Every Bogey command ends in one of these. */
export interface CommandPreview {
  lines: PreviewLine[];
  /** Has to be settled first, by saying it again or fixing the words. */
  problems: string[];
  /** Worth a look: a guessed name, a skipped word. */
  notes: string[];
  /** Nothing is unclear, and something would change. */
  canSave: boolean;
}

export interface PreviewLine {
  key: string;
  title: string;
  detail: string;
  /** What it replaces, e.g. "was 4". */
  was: string | null;
}
