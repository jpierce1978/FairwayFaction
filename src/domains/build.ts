/** Which code this phone is running, so a tester and a developer can be sure they mean the same one. */
export interface BuildInfo {
  version: string;
  commit: string;
  branch: string;
}

const text = (value: unknown): string =>
  typeof value === 'string' && value !== '' ? value : 'unknown';

/** Reads what app.config.js recorded. Anything missing says "unknown", never a guess. */
export function readBuildInfo(
  config: { version?: string; extra?: Record<string, unknown> } | null | undefined,
): BuildInfo {
  const build = (config?.extra?.build ?? {}) as Record<string, unknown>;
  return {
    version: text(config?.version),
    commit: text(build.commit),
    branch: text(build.branch),
  };
}
