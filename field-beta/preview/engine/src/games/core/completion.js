export const COMPLETE = {
  complete: true,
};
export function incomplete(issues, unresolvedTies) {
  return unresolvedTies
    ? {
        complete: false,
        issues,
        unresolvedTies,
      }
    : {
        complete: false,
        issues,
      };
}
