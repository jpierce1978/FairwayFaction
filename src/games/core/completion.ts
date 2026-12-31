import type { HoleId, RoundPlayerId } from '@/types/ids';
import type { ValidationIssue } from '@/types/validation';

export interface CompletionIssue extends ValidationIssue {
  /** Where to go to put it right. */
  fix?: { roundPlayerId: RoundPlayerId; holeId: HoleId };
}

/** Whether a game has enough data to be finalized, and what is missing (feeds Round Check). */
export type CompletionValidation =
  { complete: true } | { complete: false; issues: CompletionIssue[]; unresolvedTies?: string[] };

export const COMPLETE: CompletionValidation = { complete: true };

export function incomplete(
  issues: CompletionIssue[],
  unresolvedTies?: string[],
): CompletionValidation {
  return unresolvedTies ? { complete: false, issues, unresolvedTies } : { complete: false, issues };
}
