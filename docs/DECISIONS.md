# FairwayFaction — Decision Log

Decisions made during implementation that the three specs do not dictate. Newest last within each milestone.
Format: **ID · decision** — why · consequence/revisit trigger. Spec deviations are marked **[deviation]**.

## Milestone 1

**D-01 · Expo SDK 57 / React Native 0.86 / React 19, TypeScript strict, Expo Router, expo-sqlite, Supabase, NativeWind.**
Per the project brief. Versions are whatever `create-expo-app` pinned; `npx expo install --check` is clean.
`noUncheckedIndexedAccess` is on, so index access returns `T | undefined`.

**D-02 · NativeWind v4.2.7 + Tailwind 3.4, not NativeWind v5.**
v5 is a release candidate that requires Tailwind 4 and `react-native-css`. v4 is the stable line and works with this stack
(Metro bundle verified). Revisit when v5 is stable. The React Compiler experiment from the template was **disabled** to avoid an
untested combination with NativeWind's JSX transform.

**D-03 · Routes live in `src/app/`; providers in `src/providers/`; screen bodies in `src/screens/`. [deviation]**
DOMAIN_MAP §19 shows `app/routes` and `app/providers`, but Expo Router treats every file under its root as a route, so
non-route files cannot live there. Route files are thin wrappers; no business logic moved into `app/`. The "don't organize by
screens" rule is preserved: `src/screens` only composes; rules live in `domains/` and `games/`.

**D-04 · IDs are client-generated UUIDs with branded TypeScript types.**
Required for offline creation (a row has the same identity locally and in Postgres). Branding (`RoundId` vs `RoundPlayerId`)
prevents mixing ids. Mapper functions cast at the database edge. Test fixtures use readable non-UUID strings against SQLite
(SQLite doesn't care) and real UUIDs against Postgres.

**D-05 · A `SqlDatabase` seam over expo-sqlite; tests use `node:sqlite`.**
Lets migrations, the mutation queue and repositories run in Jest with no simulator. Only `expoAdapter.ts` imports expo-sqlite.
`transaction()` uses expo-sqlite's _exclusive_ transactions so other queries cannot interleave into a score write.
Residual risk: the Node and expo SQLite builds can differ in version/pragmas; verify on-device when a simulator is available.

**D-06 · Local migrations are TS modules with checksums.**
Metro cannot import `.sql` files without extra config. The runner refuses edited-after-applied migrations and databases newer than
the app. Cloud migrations are plain `.sql` for the Supabase CLI.

**D-07 · Local foreign keys only within a round's aggregate.**
`round → players/teams/scores/games/ledger` cascade. Cross-domain references (`course_id`, `user_id`, `faction_id`, `hole_id`)
are plain indexed columns so synced data can arrive in any order without FK failures.

**D-08 · `GameModule.validateConfiguration` takes `unknown`, not `TConfig`. [deviation]**
Configuration arrives from persisted JSON and presets, so the boundary must narrow untrusted data; typing it as `TConfig`
would hide invalid input. `calculate` returns a human-readable `summary` in addition to `{ state, results }` so the Games UI
displays module-generated text instead of computing anything (SCREEN_CONTRACTS §12). `TResult` is constrained to a
`GameResultDraft`; the engine stamps `gameInstanceId`.

**D-09 · The production game registry is empty; the sample module is registered only by `createDevelopmentRegistry()`.** _(The sample is now a test helper, D-75.)_
Milestone brief: prove the architecture, ship no real games. `__DEV__` selects the registry in `services.ts`.
Round start validation treats an unknown game key as invalid, which is also the behaviour when an old app opens a newer round.

**D-10 · Ties produce no result and are reported via `validateCompletion.unresolvedTies`.**
UX_SPEC §31: never silently invent a result. The Round Check screen (later) consumes this.

**D-11 · Permissions: capabilities in TS, mirrored by RLS.**
The brief and DOMAIN_MAP §15 want centralized capabilities. Server enforcement must be independent of the client, so Postgres
RLS re-expresses the same rules in SQL. The duplication is deliberate; the `supabase` tests pin the behaviour. Notable rules:
faction rounds can only be created by faction admins (matching the `round.start` capability); a **round creator** has manage
rights on their own round even without a faction role (solo rounds); `round.score_group` is implemented as "same
`scoring_group_id`".

**D-12 · Sync: transport not implemented; conflict policy deferred.**
Milestone 1 delivers the queue and `SyncService`. The app wires `unconfiguredTransport` (always retryable) so nothing is lost.
Open questions for the sync milestone: payload→column mapping, pull/merge, conflict detection using `ScoreEvent.version`/`updatedAt`,
and UX_SPEC §30's "which score is correct?" flow. RLS deliberately has **no status gate** on score writes: an offline scorer syncing
after the round was finalized must surface as a conflict, not a silent 403.

**D-13 · Invites are reusable until revoked/expired; joining is an RPC.**
`join_faction_by_code` (security definer) is the only way a non-admin becomes a member; `INVITE USED` status is reserved for
single-use invites. Removed members cannot rejoin via invite. `preview_faction_invite` backs the "Join Group" preview card.

**D-14 · Auth falls back to an in-memory mock when Supabase is not configured.**
So the app is runnable and testable offline from day one. It is flagged `isDevelopmentMock` and shown in dev builds only.
Supabase sessions are stored in the Keychain/Keystore (expo-secure-store) with value chunking (SecureStore limit ≈ 2 KB).
Apple/Google sign-in: buttons present (UX_SPEC §6), service returns `PROVIDER_NOT_CONFIGURED`.

**D-15 · Profile gating is local-first.**
"Has a profile" means a row exists in local SQLite for that user. First sign-in on a _new device_ for an existing account will
show the profile screen until profile pull-sync exists (sync milestone). Acceptable for now; noted so it isn't mistaken for a bug.

**D-16 · UX_SPEC §6 screen 4 ("Intent: join / create / just keep scores") is not built.**
It is not in the MVP screen inventory (§42) and depends on Faction creation/joining. Onboarding currently ends at the basic profile.

**D-17 · Web is unsupported.**
expo-sqlite's web build is experimental and needs extra bundler/worker config; this is a mobile product with on-device SQLite as
source of truth. `expoAdapter.web.ts` fails with a clear message so `expo start --web` doesn't crash the bundler.

**D-18 · Two Jest projects.**
`app` (jest-expo; component/navigation tests need it) and `supabase` (PGlite ships ESM using `import.meta`, so it runs as native ESM
under `--experimental-vm-modules`, which breaks jest-expo's CJS loading, hence separate runs). `npm test` runs both.
`@babel/preset-typescript` is declared explicitly for the ESM project.

**D-19 · Design tokens have three mirrors, enforced by a test.**
CSS variables (`global.css`, light/dark via `prefers-color-scheme`), TS tokens (for icons/nav chrome), Tailwind config.
`designTokens.test.ts` fails on drift and checks WCAG AA contrast for text pairs (UX_SPEC §39). Dark mode follows the system.

**D-20 · Prettier excludes the three specs.**
`.prettierignore` lists them; they are authoritative and byte-identical to what was provided.

**D-21 · No git repository was initialized.**
The workspace was not a repo and Milestone 1 did not request one. `.gitignore` is in place; run `git init` when ready.

## Milestone 2A

**D-22 · Game guides are content, separate from game modules; Four-Ball and Team Best Ball are separate guides.**
`src/games/catalog` holds offline rules text only, and a guide never implies that a scoring module exists. Official Four-Ball
(Rule 23: two partners, one score counts) has its own `four-ball` guide. The configurable best-N house format keeps the
`best-ball` id and is titled "Team Best Ball / Two Low Balls".

## Milestone 2B

**D-23 · Totals games name a winner only when everyone has finished; missing scores are never zero.**
Applies to `stroke-play`, `modified-stableford` and `best-ball`. Before that, standings and the summary show who leads, ranked by
score to par (or points) over the holes each entrant has finished. A team hole is finished when every active member has a score,
because a missing score could still be one of the lowest. A lone player or team gets a scorecard but no win. Withdrawn individuals are
not ranked; a withdrawn team member's entered scores still count on the holes they finished, and the team stops waiting for them.

**D-24 · Settings are explicit, gross only, and unknown settings are rejected.**
Every setting is stored on the game instance, so a saved round keeps its own rules. Asking for net makes the game `INVALID` instead of
quietly scoring gross. Front, back and overall are separate wins. The optional tiebreak is last 6, then 3, then 1 holes of the
segment by hole number, dropping beaten entrants at each step; if still level, the tie is reported (D-10).
Best Ball can add its counted balls (`COMBINED`) or play each ball as its own competition (`SEPARATE`). `SEPARATE` is the
Saturday format: Front #1 is each team's lowest ball on every hole and Front #2 its second lowest, won independently, and the same on
the back (confirmed in Bogey's comment on PR #6). It works by position, so teams of 3, 4 and 5 can play each other.

## Live Score

**D-25 · A score is shown as entered only after SQLite commits it, and changes save strictly in tap order.**
No optimistic UI: the local write is fast, and a golfer must never see a score that was not saved. A failed save says which score,
and leaves the previous one showing. Undo steps back through every change made since the screen opened.

**D-26 · Undoing a first entry removes the score.**
`ScoreRepository.clearScore` drops the row together with its queued mutations when none was ever sent. Otherwise it queues a `DELETE`.
Open for the sync milestone: RLS lets only round managers delete `score_events`, so the cloud would reject that `DELETE` from an
ordinary foursome scorer. Changing the policy, or sending a "cleared" marker instead, needs the owner's decision.

**D-27 · Holes do not advance by themselves.**
UX_SPEC §22 asks for testing with real golfers before locking this. Next Hole becomes the primary button once everyone has a score.
Next wraps from the last hole to the first, and reopening resumes after the last hole scored, so shotgun starts work.

**D-28 · Scoring is open while a round is `ACTIVE` or `FINALIZING`; other statuses are view only.**
This is a screen rule, not a server one (D-12). Correcting a completed round belongs with Round Check.

**D-29 · The sync service is not triggered after a score.**
There is no transport yet, so there is nothing to send it to. The screen says "Saved on this phone" and never claims a score is synced.

**D-30 · Home's simulated round is a real local round in development builds.**
`src/dev/practiceRound.ts` creates a made-up course and foursome the first time it is opened. It is for trying score entry without
setting anything up. It is unreachable in production builds, and its course, guests and round never appear in Start Round or Play.
_Replaced by D-75: the app no longer creates it._

## Start Round

**D-31 · Start Round is one summary with every row editable, prefilled from the last round.**
UX_SPEC §13.2 asks four questions and §14 asks for a summary; the summary covers both, because each row opens its own question and a
repeat round is one tap. Course, players and games carry over. Teams and playing groups do not: they are dealt again. Choices live in
memory until Start is tapped, so no `DRAFT` rounds are written. Group quick start from a template waits for groups to exist.

**D-32 · Courses are typed in from the scorecard: a name and each hole's par.**
There is no course data source yet (issue #4). Nothing is estimated: without a tee's real rating, slope and yardage the round has no
tee and no hole handicaps, which gross scoring does not need. A saved course cannot be edited yet, because its pars are shared by every
round played on it.

**D-33 · A round starts whole or not at all.**
`RoundRepository.startRound` re-checks the start rules, then writes the guests, round, players, teams and games with their queued
mutations in one transaction, parents first. `course` and `hole` joined the synced entities. As with scores, sync is not triggered (D-29).

**D-34 · Guests belong to whoever added them and are reused by name.**
Typing a known guest's name picks that guest, so history does not split across copies. Two players with the same name cannot be in one
round, because a scorecard could not tell them apart.

**D-35 · Default split: foursomes as even as possible, and two teams (or one per foursome when there are more than eight players).**
Five players are 3 and 2, never 4 and 1. Once arranged by hand, late changes only move the people who came or went. Team sizes are
judged by the game (SCREEN_CONTRACTS §6), so its own message is what blocks Start.

**D-36 · Games offer ready-made settings, and the round stores the full configuration.**
`src/games/options.ts` lists them. A last round whose settings no longer match an option leaves that game out instead of swapping rules.

**D-37 · Several rounds can be in progress.**
An unfinished round must not block the next one. Home shows the newest; Play lists them all.

**D-38 · The development auth mock gives the same email the same user id on that phone.**
Sessions still end when the app closes, but signing up again with the same email reopens that person's rounds instead of orphaning them.

## Finish Round

**D-39 · Finishing is allowed with missing scores or ties, but only after they are shown.**
Golfers stop for rain and darkness, and ties happen. Round Check lists every open item; a round with any that could still be entered
needs "Finish Anyway". Missing
scores stay empty, an undecided game saves no winner, and a tie is saved as a tie (D-10). Only two things block finishing: a round with no
scores at all, and a score in conflict. Picking a tie's winner by hand is not built.

**D-40 · Finishing goes from `ACTIVE` to `COMPLETE` in one transaction. [deviation]**
SCREEN_CONTRACTS §15 shows `ACTIVE → FINALIZING → COMPLETE`. Everything happens on one phone in one transaction, so there is no in-between
state to be stranded in. `FINALIZING` stays available for when several phones must agree. `RoundRepository.finishRound` checks the round
again from the saved scores and refuses if anything is open that the golfer was not shown. Finishing twice changes nothing.

**D-41 · Decided results are saved to `game_results`; screens still recompute.**
Saved rows let history and statistics count wins without running every game. They are written from the same calculation Results shows, and
scores lock when the round completes, so the two cannot drift. Ledger entries are not written: settlement is separate work.

**D-42 · A finished round can be reopened by whoever may finish it.**
This is how a wrong score is corrected (D-28). Reopening removes the saved results and makes the round active; finishing again saves new
ones. `ScoreRepository` refuses changes to a round that is not open, so a late tap cannot alter a finished one. This guards this phone's own
writes only: scores arriving from other phones after a round is final are still a sync conflict to resolve (D-12).

**D-43 · Development practice rounds cannot be finished.**
They never sync (D-30), and must not appear in history or statistics.

**D-44 · A part round never shows a total on Home, and is listed after full cards in Results.**
Totals over different numbers of holes do not compare. Home lists the five latest finished rounds; a full Round History screen comes later.

## Statistics

**D-45 · Statistics are worked out on the phone from finished rounds, each time a screen opens; nothing is stored.**
DOMAIN_MAP §18 allows one source of truth for scores. A reopened or corrected round is therefore right at once. Strokes are read once per
round, so several games on one round never count them twice. The rounds are the ones Home lists: finished, and organized or played by this
golfer. Wins come from `game_results` (D-41).

**D-46 · Averages, best rounds and head-to-head use full cards only, and 9 and 18 holes are never mixed.**
Totals over different holes do not compare (D-44). Scores by hole and average by par use every hole with a score, so a round stopped by
rain still counts there. A golfer played a round when they have at least one score in it. Everything is gross until net scoring exists.

**D-47 · Standings cover everyone in this golfer's finished rounds, ranked by average, wins or rounds as they choose.**
Persistent groups are not built, so there is no group to filter by yet. UX_SPEC §35 asks for no single universal leaderboard. Averages are
ranked to par, because courses differ, and golfers whose shown averages match share a place. There is no minimum number of rounds; the
count is shown beside each average.

**D-48 · Wins are shown out of decided competitions.**
Front, back and overall each count, as they do in Results. A tie or an undecided game has no winner, so it is left out of both numbers.
Someone who withdrew is not counted as losing on their own, but shares their team's result.

**D-49 · Golfers are recognised by account or guest id, never by name.**
Two people may share a name, so merging on names would mix their history. Joining a guest's history to the account they later create needs
its own confirmed step, which is not built.

## Phone testing

**D-51 · The development sign-in is remembered on the device until sign-out.**
Closing the app mid-round must not lock a golfer out of their scorecard. The session is stored, never the password. This extends D-38.
(D-50 and D-52 are used by the browser beta branch.)

**D-60 · Expo SDK 58 / React Native 0.88 / React 19.3 (updates the versions in D-01).**
The App Store's Expo Go runs only the current SDK, so staying on 57 blocked free testing on an iPhone. Versions come from Expo's
SDK 58 list. `@react-native/jest-preset` is now a direct dev dependency because `jest-expo` 58 requires it as a peer. Expect the
same step for each new SDK while testing relies on Expo Go; SDK 59 is due in early January 2027.

## Side games and putts

**D-61 · Bingo, Bango and Bongo are facts of the round, saved in their own table.**
`hole_awards` holds who was first on the green, closest once everyone is on, and first in, one row per award for each group on a hole.
They cannot live on a score: they are often known before anyone has one, clearing a score must not erase them, and "nobody" has no player.
No row means not picked yet, which is never the same as nobody. Local migration 2 adds the table and changes nothing else. An older version
of the app refuses a database that has it (D-06), so a phone that has run this version cannot go back to an earlier branch without clearing
the app's data. **Not done:** the matching Supabase table and its row-level security. Cloud sync does not exist yet, and security policy needs
the owner's approval; until then the changes wait in the queue like every other one (D-29).

**D-62 · A game module says what it needs picked; the score screen only asks.**
`GameModule.awards` lists the prompts in the game's own words, so another game that needs hole events adds no screen code. Every game in the
round reads the same scores and awards, so Stroke Play and Bingo Bango Bongo run together from one entry.

**D-63 · Bingo Bango Bongo rules.**
Three points on every hole, one per award, and most points wins. Each group playing together is its own game, because first on the green means
nothing between foursomes; a group needs at least two players. An award may go to nobody. Points show as they are picked, but a winner is
named only when every award on every hole is settled (D-23), and a tie is reported (D-10). Strokes are not needed. The one variant doubles a
hole where one golfer wins all three. The game does not check who was away or whether an order of play was kept.

**D-64 · Missing points never block scoring or finishing.**
The hole says "Points still to pick", and Round Check names the holes and leads to the first one. Finishing anyway leaves the game with no
winner and does not touch the other games.

**D-65 · Putts are off until asked for, then "Just me" or "Everyone", remembered on this phone.**
UX_SPEC §24 disables advanced stats by default. Putts are picked under a recorded score and never needed to save it. They must be fewer than
the score, so lowering a score below its putts removes them. `recordScore` now tells a stat left out (kept) from `null` (removed); before,
undo could not take a stat away.

**D-66 · Putting statistics use only the holes where putts were entered.**
Putts per 18 holes needs a full 18-hole card with putts on every hole (D-46). The other numbers say how many holes they come from.

## Bogey, the voice golf assistant

"Bogey" here is the assistant inside the app, not the collaborator of the same name on GitHub.

**D-67 · Bogey reads words with fixed rules on the phone, never with an AI service.**
`domains/voice` turns text into scores, putts, points, players and teams. The same words always mean the same thing, it works without a
signal, and it costs nothing. It knows the round's own names, holes and teams, which is most of what makes golf speech hard. It never
calculates a game: it only fills in the same scores a tap would, and the engines do the rest.

**D-68 · The first version listens through the phone keyboard's microphone.**
A custom speech recognizer needs native code, which Expo Go does not have. An iPhone development build made from a Windows PC needs the
paid Apple Developer Program, so that step waits for the owner's approval. Keyboard dictation works in Expo Go today and is only text to
us, so a native recognizer can feed the same reader later. The text field is left uncontrolled so that dictation is not interrupted.

**D-69 · Bogey asks instead of guessing, and any open question blocks saving.**
An unknown name, a name that fits two people, two scores for one player, a player without a score, or a score whose hole is unclear all stop
Save. A name that only sounds right ("Lia" for Leah) is used, and the preview says so. "No", "actually" and "make that" correct what was
just said.

**D-70 · A spoken command is previewed, then saved whole or not at all.**
Every line shows the hole, the new score and what it replaces. `saveRoundChanges` writes everything in one transaction and compares each
score with the one the preview showed; if any changed in between, nothing is saved and the golfer looks again. A repeated command or a
second tap therefore adds nothing. One Undo takes back the whole command.

**D-71 · Who may score is checked again inside the save.**
The preview refuses players this person may not score, and `saveRoundChanges` repeats the check from the saved round, so no caller can skip
it. Tapped scores keep their existing check. The cloud rules (RLS) are unchanged.

**D-72 · A team gets a score only through its players.**
"Team 2 all par" gives each player on it a par. "Team 2 four" is refused, because every game built so far reads individual scores and guessing
whose ball it was would corrupt them. One score per team arrives with a scramble format.

**D-73 · Voice setup picks from people already on the phone.**
It places, adds, removes and swaps the golfer and their guests. A new name is never created from speech, since a misheard name would become
a second person in the statistics (D-49).

**D-74 · Bogey reads the preview aloud only when asked, and never while the microphone is on.**
`expo-speech` uses the phone's own voice, is free, and is part of Expo Go. "Read It to Me" closes the keyboard first, because dictation would
otherwise type Bogey's own words. Reading stops when the words change. It never saves: Save is still a tap. If the phone has no voice or is
in silent mode, the preview on screen is unaffected.

## Saved groups

**D-80 · A group's regular guests are kept in the group's settings.**
`FactionMember` is only for accounts, and most regulars don't have one yet. `factions.settings.guests` lists each guest's id and when they
were added; names stay on `guest_profiles`. This needs no local migration and no change to Supabase tables or security rules. **Limits, for
the sync milestone:** two admins editing the same group on two phones would overwrite each other's roster, and the cloud lets another
member see a guest only through a round they share. A `faction_guests` table with its own policies would fix both; that needs the owner's
approval.

**D-81 · Creating a group asks for a name, who plays, and optionally a home course.**
UX_SPEC §8 also asks for visibility. Joining by invite is not built, so the choice would do nothing: groups are saved `PRIVATE`, and
choosing arrives with invites. The creator is the group's `ADMIN`. Two of a golfer's groups can't share a name, nor can two golfers in one
group (D-34).

**D-82 · Starting from a group prefills its usual round.**
The course is the group's home course, or else the last one it played. Games come from its last round. Players are those from that round
who are still in the group, plus anyone added since; visitors are left out. The first round starts with everyone. This stands in for
`FactionRoundTemplate` until schedules exist: there is nothing to set up, and nothing separate to keep up to date. Teams are dealt again (D-31).

**D-83 · Every round shows what it counts for, and that can be changed later.**
Start Round and Results both say which group a round counts for, or none. Changing it touches no player or score. The organizer may change
it, to a group they are allowed to start rounds for. Results can also save that round's golfers as a new group with the round already in it,
so earlier rounds are not lost to a group made later.

**D-84 · Group standings use only the group's rounds and rank only its current golfers.**
Visitors are not ranked, but beating them still counts as a win. Someone taken off the roster drops out of the standings and returns with
their history if added back. Tapping a golfer there shows only that group's rounds. Standings across all rounds stay as they were (D-47).

**D-85 · Deleting a group keeps its rounds, scores and golfers.**
Only the group and its standings go, after a second tap. The rounds count for no group from then on, as the cloud's `ON DELETE SET NULL`
does too.

## GPS

**D-90 · GPS never holds up scoring, and runs only while its tab is open.**
The phone's permission question appears only after "Turn On GPS". Listening stops on leaving the tab or the app, to save the battery over a
four-hour round. Nothing asks for background location. Score and GPS share one selected hole, whichever tab changed it.

**D-91 · A distance says how good it is, or is not shown.**
Up to 10 m of reported error counts as good, 10 to 25 m is shown as approximate, and anything worse, unknown or older than 15 seconds shows no
number. A position dated up to 15 seconds ahead is a clock difference, not an old position. The limits come from reading, not from a course, and
should be tuned there. `gps.ts` is the file from PR #5 unchanged; the stricter rules sit on top in `holeDistances.ts`.

**D-92 · Green points come from open map data or from the golfer, never from a guess.**
`mappedGreens.ts` has Surrey Hills and Moore, copied unchanged from PR #16. It is a derived database under ODbL 1.0, separate from the code's
license, and the screen shows the attribution. The points have not been checked on the course, and the screen says that too. On any other
course a golfer stands on the green and marks it, which needs no map, connection or paid service. A golfer's own mark beats the map. A
missing front or back stays blank. A ready-made course is matched by its key in `catalog.ts`, any other by name; one typed in under another name is offered the map when the golfer is there.

**D-93 · Marked points stay on the phone.**
`course_points` belongs to the course's holes, so later rounds there have them. They are where a person stood, so they are not queued for sync;
sharing them needs its own decision. Marking needs a good position (D-91).

**D-94 · Distances are straight lines on flat ground.**
No slope, wind or pin position. A point more than 3 km away shows no number, since the golfer is not at the course.

**D-95 · Not done: hole map, distance to any spot.** Shot tracking came later (D-96).
There are no tee, fairway or hazard outlines yet, so nothing is drawn. Bunkers and water have a distance once marked.

**D-96 · A shot is two taps, on the GPS tab only.**
Track Shot before hitting, then the club at the ball, which saves it. The club is never asked for up front. The Score tab has nothing about
shots, and a shot never changes a score or stroke count. Only the golfer's own shots are tracked, and never in a practice round.

**D-97 · A shot's distance is where the ball ended up, in a straight line, or is not shown.**
It is not carry. Both ends need a good position (D-91) and the ball must be clear of the position error, or no club can be picked.
Saving uses the calculations from PR #13 unchanged.

**D-98 · Shots stay on the phone.**
Like marked points (D-93), they are never queued for sync. The shot in play is saved at once, so closing the app loses nothing; one golfer has
one shot in play per round, and it stays on the hole where it began. Undo after saving puts the shot back in play.

**D-99 · A typical distance is the median of at least five shots.**
Under five, My Bag shows the count and range only. A mishit or penalty can be left out and still stays in the history. The bag starts as a common
set of 13 clubs with no putter; taking a club out keeps its shots.

## Simulated rounds

**D-110 · A change that could not be sent waits forever; only a rejected one stops.**
Before, five failed attempts marked a change `FAILED`, and simulated rounds with weak signal left scores stranded on the phone. No answer
says nothing about the change itself, so it stays `PENDING`. An entity's changes go out one at a time in order, so a resent older score
cannot replace a newer one. A change that was being sent when the app closed counts as possibly delivered, so clearing that score still
queues a `DELETE`.

**D-111 · Simulated rounds are checked by a second scorekeeper.**
`tests/helpers/handScorer.ts` scores paper cards from the written rules and never imports from `src`, so the app is not checked against
itself. Every random round has a seed, shown when it fails, that plays it again exactly.

**D-112 · The browser build's backup is split into parts once it outgrows one document.**
The hosting page refuses a document over 256 KiB, and the backup holds every round on the phone: one finished round takes about 72 KB for
four golfers and 234 KB for sixteen. Up to 200,000 characters it stays one document. Beyond that the parts are saved first, under new names,
and the main document names them last, so a save cut short leaves the previous copy whole. Replaced parts are deleted two minutes later,
in case a save that timed out still lands and names them.

## Live standings and test builds

**D-75 · The app creates no sample round and contains no sample game.**
The first iPhone test of the Games tab opened Home's simulated round, which looked like real play but was scored by a placeholder with no
leaderboard. Home's development card is gone and the sample game lives in `tests/helpers`. A phone that already has the practice round keeps
it and every score in it: Play lists it apart from real rounds, it is labelled as practice, and it is scored as Stroke Play when opened.

**D-76 · Every game reports a leaderboard for each competition, with everyone in it.**
`GameSummary.boards` replaced free-text lines, so a game played as front and back, as two balls, or by several groups lists everybody
in each part. A shared place shows as "T1". The detail under a name says what the score is made of: points by kind, gross strokes, or the
team's players. Games and Results draw the same boards.

**D-77 · Putting is ranked by putts per hole.**
It appears under the games once any putts are entered, only for golfers who have some (D-66). Totals over different numbers of holes do not
compare, so the average decides the order and the number of holes is shown.

**D-78 · Settings shows the version, branch and commit.**
`app.config.js` reads them from git when the development server starts, and Me shows the version and commit too. Without git they say
"unknown" and the app still starts.

## Browser build for a phone

**D-100 · A private browser build backs up to the page that hosts it.**
A phone can open it without a computer running, which Expo Go cannot do. `browserAdapter.ts` runs SQLite in memory and stores the whole file in
IndexedDB before a change counts as saved. Safari deletes what an embedded page stored once the browser quits, so `backedUpStore.ts` also copies
every change to storage that only the signed-in viewer can read. Opening takes the newer copy, and never starts empty while the backup can't be
checked. A copy changed in another window is never overwritten. It is for testing: opening the page needs a signal, an open page does not.
Phones with the installed app keep using expo-sqlite.

**D-79 · Taps, voice and undo share one set of actions.**
`domains/scoring/actions.ts` turns what a golfer wants (enter, clear, putts, points, or a confirmed command) into a `RoundAction`: the
changes, and the words for saved, not saved and undone. `saveRoundChanges` is the only way the app saves one. So a tap now gets the same
checks as a spoken command: who may score is read again from the saved round (this replaces the exception in D-71), and a score that changed
since it was shown is never overwritten. `tests/roundActions.test.ts` plays whole rounds both ways and expects the same scores, standings
and results. A new way in, such as a native recognizer or a widget, should build a `RoundAction` and never call the repositories itself.
Starting, finishing and reopening a round keep their own single entry points in `RoundRepository`, which already check again when saving.

## Course setup

**D-120 · A par nobody has set is marked as unset, not saved as a 4.**
Quick Round starts with no pars. `holes.par_is_guess` marks them, and `par` holds a neutral 4 that only decides which score buttons come
first. Strokes always count. Scores to par, score names, par statistics and average standings leave those holes out until the par is set, on
the Score screen or afterwards from Results. Local migration 003 also marks saved courses where every par is still 4, because the old form
started there, unless Modified Stableford was played on them.

**D-121 · Pars are asked for before the round only when a game is played against them.**
Modified Stableford refuses a course with an unset par, so its points and winner never come from a guess. The other games compare strokes.

**D-122 · A par that a finished round used can't change; an unset one can always be filled in.**
Pars are shared by every round on a course (D-32), so a later change would rewrite results. Reopening the round unlocks them.

**D-123 · A Quick Round without a name belongs to its round only.**
It could be anywhere, so it isn't listed or repeated until the golfer names it. A named, ready-made or quick course is saved in the same
transaction as its first round, so changing your mind during setup leaves nothing behind.

**D-124 · Ready-made courses hold only pars, each with its source.**
Moore's come from the club's website. Surrey Hills' come from TheGrint and the app asks the golfer to check them. The keys match the GPS
green positions. A course the golfer already has under the same name is never duplicated or replaced. Favorites stay on the phone.
**Before cloud sync:** the cloud `holes` and `courses` tables need matching columns, or an unset par would arrive as a real 4. No cloud
migration has been written or applied.
