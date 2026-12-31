/* global __dirname */
const { execFileSync } = require('node:child_process');

/** Null without git or outside a clone, so the app always starts. */
function git(...args) {
  try {
    const out = execFileSync('git', args, {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
      windowsHide: true,
    });
    return out.trim() || null;
  } catch {
    return null;
  }
}

/** app.json holds the settings; this only adds which code is running, for Me > Settings. */
module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...config.extra,
    build: {
      // A build made from a copy of the code, without its git history, passes these in.
      commit: process.env.BUILD_COMMIT || git('rev-parse', '--short=7', 'HEAD'),
      // Null when a commit is checked out directly.
      branch: process.env.BUILD_BRANCH || git('symbolic-ref', '--short', '-q', 'HEAD'),
    },
  },
});
