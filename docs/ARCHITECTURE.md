# FairwayFaction — Architecture (Milestone 1)

This describes what is **built** after Milestone 1. The product and domain intent live in
[UX_SPEC.md](UX_SPEC.md), [SCREEN_CONTRACTS.md](SCREEN_CONTRACTS.md) and [DOMAIN_MAP.md](DOMAIN_MAP.md);
those remain the source of truth. Choices that go beyond them are recorded in [DECISIONS.md](DECISIONS.md).

## 1. Shape of the system

```text
 UI (Expo Router screens, NativeWind components)
        │ reads view models / calls services; contains no game or business rules
        ▼
 domains/*  ──  pure types + validation + capability rules (no I/O)
 games/*    ──  GameModule contract, registry, deterministic engine, game modules
        ▲
        │ wrapped by
 infrastructure/*  ──  SQLite · Supabase · sync queue · auth · config · entitlements seams
```

Dependency direction follows DOMAIN_MAP §17: infrastructure wraps domains, never the reverse.
`domains/` and `games/` import nothing from `infrastructure/`, `components/`, React Native or Expo
(checked by grep at the end of Milestone 1; consider an ESLint `no-restricted-imports` rule to enforce it).

## 2. Directory map

| Path                                    | Responsibility                                                                                                                                            |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`                              | Expo Router routes only. Files are thin: they import a screen and export it.                                                                              |
| `src/screens/`                          | Screen composition. Consume contracts/view models; hold no rules.                                                                                         |
| `src/providers/`                        | React context: `ServicesProvider` (DB + services), `AuthProvider` (session → `AuthStatus`).                                                               |
| `src/domains/<name>/`                   | `types.ts` (strongly typed models), `validation.ts`, rules. Auth, factions, scheduling, courses, rounds, scoring, games, ledger, statistics, permissions. |
| `src/domains/statistics/`               | Personal and group statistics, worked out from finished rounds. `StatisticsRepository` reads; nothing is stored (D-45).                                   |
| `src/games/core/`                       | `GameModule`, `RoundContext`, validation types, `GameRegistry`, `calculateGames`.                                                                         |
| `src/games/<key>/`                      | Production games: `stroke-play`, `modified-stableford`, `best-ball`, `bingo-bango-bongo`. Shared totals/tie logic is in `core/competitions.ts`.           |
| `src/infrastructure/database/sqlite/`   | `SqlDatabase` seam, expo-sqlite adapter, migrator + migrations, repositories.                                                                             |
| `src/infrastructure/database/supabase/` | Supabase client factory.                                                                                                                                  |
| `src/infrastructure/sync/`              | `LocalMutation`, `MutationQueue`, `SyncService`, transport/connectivity interfaces.                                                                       |
| `src/infrastructure/auth/`              | `AuthService` interface, Supabase + dev-mock implementations, secure session storage.                                                                     |
| `src/infrastructure/entitlements/`      | Entitlement seam (free tier only; no RevenueCat yet).                                                                                                     |
| `src/components/ui/`                    | Design-system primitives (`Text`, `Button`, `Card`, `Screen`, `TextField`, states).                                                                       |
| `src/design/`                           | Tokens: colors (mirrors `global.css`), spacing, typography.                                                                                               |
| `src/dev/`                              | Development-only mock data. Never imported by domain/infrastructure code.                                                                                 |
| `supabase/migrations/`                  | Postgres schema and RLS.                                                                                                                                  |
| `tests/`                                | Jest tests (see §9).                                                                                                                                      |

## 3. Local-first write flow

SQLite is the source of truth for an active round; Supabase is synchronized **from** it
(DOMAIN_MAP §13, §18). The network is never between a user action and local success.

```text
user action
  → repository method opens ONE SQLite transaction:
        1. validate input (domain validation)
        2. upsert the row                      (e.g. score_events)
        3. MutationQueue.enqueue(tx, …)        (local_mutations, status PENDING)
     commit  ─ both rows or neither
  → UI reads committed local state
  → game recalculation (pure, from local RoundContext)
  → later: SyncService drains local_mutations → SyncTransport → Supabase
```

`ScoreRepository.recordScore` is the reference implementation. The Live Score screen calls it through `useScoreEntry`, which runs
changes one at a time and takes everything it shows from the pure view model in `domains/scoring/entry.ts`. It is covered by
`tests/writeFlow.test.ts`, including rollback when the queue write fails and the full
write → load context → recalculate loop.

`RoundRepository.finishRound` completes a round the same way: it re-checks the saved scores with `domains/rounds/finish.ts`, then writes the
round status, game statuses, decided `game_results` and their mutations together. `reopenRound` reverses it. After that, score writes to a
round that is not open are refused.

`MutationQueue` guarantees: FIFO claim (`rowid` order), an entity's next change is claimed only once the one before
it is settled, claimed rows become `SYNCING`, transient failures return to `PENDING` with `retryCount+1` and never
give up (D-110), rejected changes become `FAILED`, conflicts are parked as `CONFLICT` (never overwritten), and rows
stranded `SYNCING` by a crash are released on the next sync and count as attempted.

`expoAdapter` runs writes one at a time, because SQLite answers a second simultaneous writer with "database is locked".

`SyncService` coalesces concurrent calls, skips cleanly when offline, never holds a DB transaction across
network I/O, and stops draining for now when anything has to be sent again. **No real transport exists yet**:
the app wires `unconfiguredTransport`, which reports every push as a retryable failure so nothing is ever dropped.

> Note for the sync milestone: queued payloads are camelCase domain objects. The Supabase transport must map
> them to snake_case columns, drop local-only fields, and decide conflict resolution (see DECISIONS D-12).

## 4. Local database

- Access goes through `SqlDatabase`/`SqlExecutor` (`run/all/get/exec/transaction`). `expoAdapter.ts` is the only
  file importing `expo-sqlite`; tests use a `node:sqlite` adapter against the same SQL.
- Migrations are TypeScript modules (`migrations/NNN_name.ts`) so Metro bundles them. `runMigrations` is safe on
  every launch, applies each migration in its own transaction with its bookkeeping row, verifies a checksum of
  already-applied migrations (editing a shipped migration is an error), and refuses a database newer than the app.
- **Never edit a shipped migration; append a new one** in `migrations/index.ts`.
- Schema conventions: UUID `TEXT` ids, ISO-8601 `TEXT` timestamps, JSON as `TEXT`, booleans `0/1`, enums as `CHECK`s.
  Foreign keys only inside a round's aggregate; cross-domain references are plain indexed columns so cloud data can be cached in any order.

## 5. Cloud schema (Supabase / Postgres)

- `20261005000001_core_schema.sql`: every core entity from DOMAIN_MAP, enums, constraints, `updated_at` triggers, RLS enabled on **all** tables.
- `20261005000002_rls_policies.sql`: helper functions, policies, `join_faction_by_code`, `preview_faction_invite`.
- The "User" entity is Supabase's `auth.users`.
- RLS mirrors the capability model: faction admins manage; round creators/admins "manage" a round; players score
  themselves; members of a player's `scoring_group_id` score that group (the foursome scorer). Members join factions
  only through the `join_faction_by_code` RPC, never by inserting into `faction_members`.
- A test asserts every public table has RLS enabled **and** at least one policy.

## 6. Game engine

```ts
GameModule<TConfig, TState, TResult> {
  key, version, name, description, capabilities
  validateConfiguration(context, config: unknown): ValidationResult
  initialize(context, config): TState
  calculate(context, config): { state, results, summary }
  validateCompletion(context, config): CompletionValidation   // missing scores, unresolved ties
}
```

- `RoundContext` is a plain snapshot (round, course, holes, tees, players, teams, scores). Modules are pure
  functions of `(context, config)`; they never touch SQLite, Supabase or UI.
- `GameRegistry` is code-backed and versioned: `get(key)` returns the latest, `get(key, version)` the pinned
  version a round was created with; duplicate key+version is rejected.
- `calculateGames` recomputes every `GameInstance` deterministically (DOMAIN_MAP §20). One broken or unavailable
  game yields an `INVALID`/`UNAVAILABLE` outcome and never blocks the others. Ties are surfaced through
  `validateCompletion.unresolvedTies`; nothing invents a result (UX_SPEC §31).
- The UI displays `summary`/results; it never calculates. The production registry holds Stroke Play,
  Modified Stableford and Team Best Ball, gross only (DECISIONS D-23, D-24). No screen offers them yet.

## 7. Permissions and entitlements

- `domains/permissions` defines `Capability`s (`faction.manage`, `round.edit`, `round.score_group`, …),
  role → capability mapping, and `resolveCapabilities(context)` (faction role + round creator + participant + scoring group).
- UI/services ask `can(caps, 'round.edit')`; no `role === 'ADMIN'` checks. Server-side enforcement is RLS (§5).
- Entitlements (paid features) are a separate seam (`EntitlementService`); RevenueCat is not integrated.

### Actions

Every change to scores, putts and points is a `RoundAction` from `domains/scoring/actions.ts`, saved by `saveRoundChanges` in one
transaction: permission and "nothing changed since it was shown" are checked there, for taps and voice alike (DECISIONS D-79).

### Bogey (voice)

`domains/voice` is pure: `scoreCommand` reads words, `scorePlan` turns them into a preview and a list of `RoundChange`s, and
`setupCommand` does the same for a `RoundSetup`. `repositories/roundChanges.ts` saves a list in one transaction after checking permission
and that nothing changed since the preview. `components/bogey/BogeyPanel` is the only UI, and takes text from any source (DECISIONS D-67 to D-73).

### GPS

`domains/courses/gps.ts` is the measuring math, `holeDistances.ts` decides what may be shown, and `mappedGreens.ts` holds the open map data.
`LocationService` is the only door to `expo-location`. `useLiveLocation` listens only while the GPS tab is open and the app is in front;
`CoursePointRepository` keeps the points a golfer marks. The selected hole lives in `RoundIdProvider`, so Score and GPS agree (DECISIONS D-90 to D-95).
Shot tracking adds `domains/rounds/shotTracking.ts` (measuring), `clubs.ts` (club distances) and `ShotRepository` (D-96 to D-99).

## 8. App shell and auth

- `ServicesProvider` opens SQLite, runs migrations, builds services, and shows loading/error states before anything else renders.
- `AuthProvider` maps a session to `AuthStatus`: `loading → signedOut → needsProfile → ready`.
- Root layout uses `Stack.Protected` groups so reachability is decided in one place:
  `(auth)` (signed out) · `(onboarding)` (signed in, no local profile) · `(tabs)` + detail routes (ready).
- `(tabs)`: Home / Play / Groups / Me. `round/[roundId]`: Score / Games / GPS / Round (replaces the main tabs, UX_SPEC §4).
- Without Supabase env vars the app uses an **in-memory dev auth mock** (flagged in the UI in dev builds).
  Apple/Google buttons exist but return a clear "not set up yet" message.
- Built screens: auth flow, basic profile, Start Round, Play, Home (real active and recent rounds, mock data otherwise), Me, Live Score, Round Check, Results, Statistics, Standings, shells for everything else.

## 9. Testing

| Suite                                                                               | What it proves                                                                                                  |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `migrations`                                                                        | tables exist, idempotent, ordered, failed migration rolls back, tamper/newer-DB refusal, schema constraints     |
| `mutationQueue`                                                                     | enqueue/claim/retry/conflict/crash recovery, atomicity with domain writes, SyncService behaviour                |
| `roundSimulation`, `liveRoundSimulation`, `connectivitySimulation`, `fullRoundFlow` | whole seeded rounds, checked against `helpers/handScorer`, a separate scorekeeper that never imports from `src` |
| `expoAdapter`                                                                       | simultaneous writes through the device adapter, with real SQLite locks                                          |
| `writeFlow`                                                                         | local-first score write, version bump on correction, rollback, write → context → recalculation                  |
| `scoreEntry`                                                                        | par-aware buttons, groups, scoring permissions, resume hole, game strip, clearing a score                       |
| `scoreScreen`                                                                       | the Live Score screen on real SQLite: save, undo, failed save, offline, close and reopen                        |
| `roundActions`                                                                      | whole rounds, 1 to 12 golfers, tapped and spoken, end with the same scores and standings; mixed undo            |
| `scoreCommand`                                                                      | known sentences → scores, putts, points, holes and corrections, and what Bogey must ask about                   |
| `scorePlan`                                                                         | Bogey's preview, saving whole or not at all, duplicates, changed scores, who may score, undo                    |
| `setupCommand`                                                                      | known sentences → players, teams, groups and swaps                                                              |
| `startRound`                                                                        | setup rules, teams and groups, saving a round whole or not at all, repeating the last round                     |
| `startRoundFlow`                                                                    | Start Round screens on real SQLite, from Play through to a scored hole, and back via Home                       |
| `finishRound`                                                                       | Round Check items, results, saving once, rollback, refusing unseen changes, reopening, score lock               |
| `finishRoundFlow`                                                                   | last score → Round Check → Results → Home on real SQLite, fixing a missing score, reopening, failures           |
| `statistics`                                                                        | known-answer averages, wins, head-to-head and standings; part rounds, corrections, who may see which rounds     |
| `statisticsFlow`                                                                    | Statistics, Standings and golfer screens on real SQLite, from Me and Groups, empty and failed states            |
| `gps`, `holeDistances`                                                              | distance math, signal limits, clock differences, mapped greens, a golfer's own marks                            |
| `gpsScreen`                                                                         | the GPS tab on real SQLite with a simulated phone: permission, signal, marking, 18 holes offline                |
| `shotTracking`, `clubs`                                                             | shot distance and accuracy rules, typical distance per club                                                     |
| `shotsFlow`                                                                         | tracking, correcting and undoing shots offline on real SQLite, and My Bag                                       |
| `domainValidation`                                                                  | auth/profile/faction/score/player/team/round-start rules                                                        |
| `gameRegistry`                                                                      | registry semantics, engine isolation + determinism, sample module                                               |
| `games`                                                                             | known-answer Stroke Play, Modified Stableford and Best Ball rounds, ties, countback, corrections, bad settings  |
| `permissions`                                                                       | capability resolution                                                                                           |
| `home`, `navigation`                                                                | Home priority order/staleness; real route components: 4 main tabs vs 4 round tabs                               |
| `designTokens`                                                                      | CSS vars ⇄ TS tokens ⇄ Tailwind config in sync; WCAG AA contrast of text pairs                                  |
| `auth`                                                                              | dev auth, chunked secure storage, config                                                                        |
| `supabase`                                                                          | migrations on real Postgres (PGlite) and RLS behaviour per role                                                 |

## 10. Known limits after Milestone 1

- Not exercised on a physical device or simulator (no Xcode on the build machine). Verified by type-check,
  lint, Metro bundle, component/navigation tests, and a web render of the error state.
- The Supabase RLS suite runs on PGlite with `auth.users`/`auth.uid()`/roles stubbed; it is strong evidence, not a substitute for
  `supabase db reset` against the real stack.
- No cloud transport, no pull sync, no real-time, no settlement, no hole map, no payments/RevenueCat/GHIN/push.
- Web is intentionally unsupported (expo-sqlite web is experimental).
