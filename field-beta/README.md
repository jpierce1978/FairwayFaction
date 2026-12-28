# Fairway Faction field beta (December 26, 2026)

Temporary, isolated browser companion for field-testing score entry before the native app's first device beta. This is **not** the Expo app, production backend, or final web architecture. It uses the actual version-1 pure scoring modules from PR #11 (which includes PRs #6, #7, #9 and #10) and the game guide catalog from PR #3.

Features: customizable course pars, 9/18 holes, up to 40 manually named golfers, balanced-by-order and editable team assignment, one local score entry feeding six supported game presets, undo, round check, results, reopen, basic local history and statistics, CSV and JSON backup. Surrey Hills pars are sourced from the published [TheGrint scorecard](https://thegrint.com/golf-courses/us/oklahoma/the-golf-club-at-surrey-hills/surrey-hills) and should be checked against the course card.

Data lives exclusively in the browser's localStorage. No network synchronization, credentials, Supabase changes, cash settlement, handicaps, verified GPS, or real user data. One scorer must keep each official round. The service worker attempts to cache the static app; offline relaunch needs device acceptance testing (keep the app tab open and export a backup). The staging link is intentionally short-lived; export JSON to preserve scores across different deployment URLs.

## Reproduce the static payload

Node 24+ with the built-in TypeScript stripper. From the repository root:

```sh
node field-beta/build.mjs . field-beta/preview/engine
node field-beta/test.mjs
python -m http.server 8765 --directory field-beta/preview
```

The catalog is pinned separately to PR #3's commit and the generated scoring-engine modules are checked in so the exact static payload used for the field trial can be reviewed without npm or native tools.

## Verification

- Node model assertions: known results across all three engines, four separate two-low-ball competitions, missing scores, all-hole completion, ties, corrections, one-player and invalid-team validation, export, restored state.
- Hosted staging browser smoke test: share link opens; team assignment, four scores, undo, next hole, refresh/persistence, live game standings, finish validation, and synthetic-round cleanup.
- Browser mobile/airplane-mode automation not run because local Chromium binary was unavailable; native iOS acceptance pending. Full Expo npm checks and Prettier not run in this environment. Existing CI still applies; hold this draft until review.

No deploy tokens or share links belong in this public repository.

## Scramble update

- Separate true gross team scramble format; one stored score per team per hole.
- Supports 2–5 golfers per team, 1–20 teams, maximum 100 named golfers. Target team size and optional count produce even teams within limits, with manual reassignment. Empty or undersized selected teams block round creation.
- Uses the same tested gross stroke scoring engine against team entrants; ties remain unresolved without an agreed tiebreak. Scramble scores never enter individual golfer averages.
- Added exhaustive balancing coverage for 2–100 golfers and all four target sizes, full 20-team 18-hole scoring fixtures for each team size, CSV/team membership and ties. Hosted staging smoke-tested with 20 five-person teams (100 synthetic golfers, 360 score slots), team filtering, actual save, undo, refresh and live leaderboard. The original individual model assertions still pass.
- Updated protected staging deployment is a different browser origin. Existing beta rounds remain in the first deployment; use JSON backup/restore to move them. No public production changes.

## Moore course preset (Dec 28)

- Added Moore Golf & Athletic Club, 18 holes, par 72 (36/36), directly from the [club’s official course tour](https://www.mooregolfac.com/golf). Front-nine and full-round selection use official hole pars. No tee-specific yardage, rating, handicap or GPS data used by this score-only beta. Verify with the printed card. Existing Surrey and custom presets remain available.
