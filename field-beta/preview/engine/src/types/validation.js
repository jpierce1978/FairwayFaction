export const VALID = {
    valid: true
};
export function invalid(...issues) {
    return {
        valid: false,
        issues
    };
}
export function fromIssues(issues) {
    return issues.length === 0 ? VALID : {
        valid: false,
        issues
    };
}
export function mergeValidation(...results) {
    return fromIssues(results.flatMap((r)=>r.valid ? [] : r.issues));
}
