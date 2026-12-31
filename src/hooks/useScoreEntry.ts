import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useNetworkState } from 'expo-network';
import { updatePracticeRound, isPracticeRound } from '@/dev/practiceRound';
import { parOf, withPar } from '@/domains/courses/setup';
import type { GameInstance } from '@/domains/games/types';
import { awardsNeeded, buildGameStatus, type GameStatusLine } from '@/domains/games/status';
import { canFinishRound } from '@/domains/rounds/finish';
import { isRoundOpenForScoring, type Scorer } from '@/domains/scoring/access';
import {
  clearScore,
  enterScore,
  pickAward,
  pickPutts,
  type RoundAction,
} from '@/domains/scoring/actions';
import type { AwardKey } from '@/domains/scoring/awards';
import {
  buildScoreEntry,
  defaultGroup,
  resumeHole,
  scoringGroups,
  type ScoreEntryViewModel,
  type ScoringGroup,
} from '@/domains/scoring/entry';
import type { PuttTracking } from '@/domains/scoring/putts';
import { reverseChanges, type RoundChange } from '@/domains/scoring/changes';
import {
  commandAction,
  planScoreCommand,
  type PlanInput,
  type ScorePlan,
} from '@/domains/voice/scorePlan';
import type { RoundContext } from '@/games/core/types';
import {
  loadFactionRole,
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { ParsLockedError } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import {
  ChangedSinceError,
  saveRoundChanges,
} from '@/infrastructure/database/sqlite/repositories/roundChanges';
import { loadPuttTracking, savePuttTracking } from '@/infrastructure/database/sqlite/puttTracking';
import { useAuth } from '@/providers/AuthProvider';
import { useSelectedHole } from '@/providers/RoundIdProvider';
import { useServices } from '@/providers/ServicesProvider';
import type { HoleId, RoundId, RoundPlayerId } from '@/types/ids';
import { confirmHaptic } from '@/utils/haptics';

interface LoadedRound {
  context: RoundContext;
  instances: GameInstance[];
  scorer: Scorer;
}

export interface ScoreEntryReady {
  status: 'ready';
  entry: ScoreEntryViewModel;
  groups: ScoringGroup[];
  groupKey: string;
  games: GameStatusLine[];
  isOffline: boolean;
  isPractice: boolean;
  /** What was just saved, e.g. "JP: 4 on hole 6". */
  lastSaved: string | null;
  canUndo: boolean;
  saveError: string | null;
  recordScore(playerId: RoundPlayerId, gross: number): void;
  clearScore(playerId: RoundPlayerId): void;
  /** Picking the number already shown removes it. */
  pickPutts(playerId: RoundPlayerId, putts: number): void;
  puttTracking: PuttTracking;
  /** Whether the scorer is playing, so "me" means something. */
  isPlaying: boolean;
  trackPutts(value: PuttTracking): void;
  /** Null records that nobody earned it. Picking the same answer again removes it. */
  pickAward(key: AwardKey, label: string, playerId: RoundPlayerId | null): void;
  /** What a spoken command would change. Saves nothing. */
  previewCommand(text: string): ScorePlan;
  /** Saves everything in the plan, or nothing. A plan is saved at most once. */
  saveCommand(plan: ScorePlan): Promise<CommandOutcome>;
  undo(): void;
  goToHole(holeId: HoleId): void;
  /** The organizer corrects the par of the hole on screen. */
  canSetPar: boolean;
  setPar(par: number): void;
  selectGroup(key: string): void;
  /** Everyone has every score, and this person may finish the round. */
  readyToFinish: boolean;
  /** Opens the hole and group where this player's score is entered. */
  openPlayerHole(playerId: RoundPlayerId, holeId: HoleId): void;
}

/** `changed`: a score was edited after the preview, so it has to be looked at again. */
export type CommandOutcome = 'saved' | 'changed' | 'failed';

export type ScoreEntryState =
  | { status: 'loading' | 'notFound' | 'empty' }
  | { status: 'error'; retry(): void }
  | ScoreEntryReady;

const STILL_SAFE = 'Your other scores are safe on this phone. Please try again.';

/**
 * Live Score state. Every change commits to SQLite before the UI shows it, and changes run
 * strictly one after another so quick taps are saved in the order they were made. Nothing
 * here waits for the network.
 */
export function useScoreEntry(roundId: RoundId): ScoreEntryState {
  const { db, courses, scores, awards, registry } = useServices();
  const { session } = useAuth();
  const network = useNetworkState();
  const userId = session?.user.id ?? null;

  const [load, setLoad] = useState<'loading' | 'notFound' | 'error' | 'ready'>('loading');
  const [round, setRound] = useState<LoadedRound | null>(null);
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const { holeId, selectHole } = useSelectedHole();
  const [undoSteps, setRoundActions] = useState<RoundAction[]>([]);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [puttTracking, setPuttTracking] = useState<PuttTracking>('OFF');

  // Latest committed values for queued work, which outlives the render that started it.
  const roundRef = useRef<LoadedRound | null>(null);
  const undoRef = useRef<RoundAction[]>([]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const inOrder = useCallback((work: () => Promise<void>) => {
    queueRef.current = queueRef.current.then(work);
  }, []);

  const commitRound = useCallback((next: LoadedRound) => {
    roundRef.current = next;
    setRound(next);
  }, []);

  const commitUndo = useCallback((next: RoundAction[]) => {
    undoRef.current = next;
    setRoundActions(next);
  }, []);

  const reload = useCallback(() => {
    if (!userId) return;
    inOrder(async () => {
      try {
        if (isPracticeRound(roundId)) await updatePracticeRound(db, userId);
        const context = await loadRoundContext(db, roundId);
        if (!context) {
          setLoad('notFound');
          return;
        }
        const instances = await loadGameInstances(db, roundId);
        const factionRole = await loadFactionRole(db, context.round.factionId, userId);
        const scorer: Scorer = { userId, factionRole };
        if (!roundRef.current) {
          const group = defaultGroup(scoringGroups(context, scorer));
          setGroupKey(group?.key ?? null);
          // The GPS tab may already have moved to a hole.
          selectHole((chosen) => chosen ?? resumeHole(context, group?.players ?? []));
          setPuttTracking(await loadPuttTracking(db, userId));
        }
        commitRound({ context, instances, scorer });
        setLoad('ready');
      } catch {
        // A failed refresh keeps showing the round that is already loaded.
        if (!roundRef.current) setLoad('error');
      }
    });
  }, [commitRound, db, inOrder, roundId, selectHole, userId]);

  // Other round tabs can change scores or games, so refresh whenever this one is shown.
  useFocusEffect(reload);

  /** Saves a change and returns the round as saved, or says what kept it from being saved. */
  const save = useCallback(
    async (changes: readonly RoundChange[], checkUnchanged = true): Promise<CommandOutcome> => {
      if (!userId) return 'failed';
      const showRound = (context: RoundContext) => commitRound({ ...roundRef.current!, context });
      try {
        const input = { roundId, userId, changes, checkUnchanged };
        showRound(await saveRoundChanges({ db, scores, awards }, input));
        setSaveError(null);
        confirmHaptic();
        return 'saved';
      } catch (e) {
        if (!(e instanceof ChangedSinceError)) return 'failed';
        const context = await loadRoundContext(db, roundId).catch(() => null);
        if (context) showRound(context);
        return 'changed';
      }
    },
    [awards, commitRound, db, roundId, scores, userId],
  );

  /** Does what a tap asks, from the round as it is once earlier taps are saved. */
  const perform = useCallback(
    (decide: (context: RoundContext) => RoundAction | null) => {
      inOrder(async () => {
        const action = roundRef.current && decide(roundRef.current.context);
        if (!action) return;
        const outcome = await save(action.changes);
        if (outcome === 'saved') {
          commitUndo([...undoRef.current, action]);
          setLastSaved(action.saved);
        } else {
          setSaveError(
            outcome === 'changed'
              ? `${action.failed} It was changed somewhere else first. Check it, then try again.`
              : `${action.failed} ${STILL_SAFE}`,
          );
        }
      });
    },
    [commitUndo, inOrder, save],
  );

  const recordScore = useCallback(
    (roundPlayerId: RoundPlayerId, gross: number) => {
      if (holeId) perform((context) => enterScore(context, { roundPlayerId, holeId }, gross));
    },
    [holeId, perform],
  );

  const removeScore = useCallback(
    (roundPlayerId: RoundPlayerId) => {
      if (holeId) perform((context) => clearScore(context, { roundPlayerId, holeId }));
    },
    [holeId, perform],
  );

  const recordPutts = useCallback(
    (roundPlayerId: RoundPlayerId, putts: number) => {
      if (holeId) perform((context) => pickPutts(context, { roundPlayerId, holeId }, putts));
    },
    [holeId, perform],
  );

  const recordAward = useCallback(
    (key: AwardKey, label: string, playerId: RoundPlayerId | null) =>
      perform((context) => pickAward(context, key, label, playerId)),
    [perform],
  );

  const setPar = useCallback(
    (par: number) => {
      if (!holeId) return;
      inOrder(async () => {
        const { context } = roundRef.current!;
        const hole = context.holes.find((h) => h.id === holeId);
        if (!hole || parOf(hole) === par) return;
        try {
          await courses.setPar(holeId, par);
          commitRound({
            ...roundRef.current!,
            context: {
              ...context,
              holes: context.holes.map((h) => (h.id === holeId ? withPar(h, par) : h)),
            },
          });
          setSaveError(null);
          confirmHaptic();
        } catch (e) {
          setSaveError(
            e instanceof ParsLockedError
              ? "A finished round used this course, so its pars can't change. Your scores are safe."
              : "The par wasn't changed. Your scores are safe on this phone. Please try again.",
          );
        }
      });
    },
    [commitRound, courses, holeId, inOrder],
  );

  const trackPutts = useCallback(
    (value: PuttTracking) => {
      if (!userId) return;
      inOrder(async () => {
        try {
          await savePuttTracking(db, userId, value);
          setPuttTracking(value);
          setSaveError(null);
        } catch {
          setSaveError("Putt tracking wasn't changed. Your scores are safe on this phone.");
        }
      });
    },
    [db, inOrder, userId],
  );

  const planInput = useMemo((): PlanInput | null => {
    if (!round || !holeId) return null;
    const { context, scorer, instances } = round;
    const groups = scoringGroups(context, scorer);
    const group = groups.find((g) => g.key === groupKey) ?? defaultGroup(groups);
    return group
      ? { context, scorer, group, holeId, awards: awardsNeeded(registry, instances) }
      : null;
  }, [groupKey, holeId, registry, round]);

  const savedPlans = useRef(new WeakSet<ScorePlan>());
  const saveCommand = useCallback(
    (plan: ScorePlan) =>
      new Promise<CommandOutcome>((resolve) => {
        inOrder(async () => {
          // A second tap on Save while the first is running saves nothing more.
          if (savedPlans.current.has(plan)) return resolve('saved');
          const action = commandAction(plan);
          const outcome = action ? await save(action.changes) : 'failed';
          if (action && outcome === 'saved') {
            savedPlans.current.add(plan);
            commitUndo([...undoRef.current, action]);
            setLastSaved(action.saved);
          }
          resolve(outcome);
        });
      }),
    [commitUndo, inOrder, save],
  );

  const undo = useCallback(() => {
    inOrder(async () => {
      const last = undoRef.current.at(-1);
      if (!last) return;
      if ((await save(reverseChanges(last.changes), false)) === 'saved') {
        commitUndo(undoRef.current.slice(0, -1));
        setLastSaved(last.undone);
      } else setSaveError(`Undo didn't work. ${STILL_SAFE}`);
    });
  }, [commitUndo, inOrder, save]);

  const selectGroup = useCallback(
    (key: string) => {
      const current = roundRef.current;
      if (!current) return;
      const group = scoringGroups(current.context, current.scorer).find((g) => g.key === key);
      if (!group) return;
      setGroupKey(key);
      selectHole(resumeHole(current.context, group.players));
    },
    [selectHole],
  );

  const openPlayerHole = useCallback(
    (playerId: RoundPlayerId, atHole: HoleId) => {
      const current = roundRef.current;
      if (!current) return;
      const group = scoringGroups(current.context, current.scorer).find((g) =>
        g.players.some((p) => p.id === playerId),
      );
      if (!group || !current.context.holes.some((h) => h.id === atHole)) return;
      setGroupKey(group.key);
      selectHole(atHole);
    },
    [selectHole],
  );

  const retry = useCallback(() => {
    setLoad('loading');
    reload();
  }, [reload]);

  const view = useMemo(() => {
    if (!round || !holeId) return null;
    const groups = scoringGroups(round.context, round.scorer);
    const group = groups.find((g) => g.key === groupKey) ?? defaultGroup(groups);
    const entry =
      group &&
      buildScoreEntry(round.context, round.scorer, group, holeId, {
        puttTracking,
        awards: awardsNeeded(registry, round.instances),
      });
    if (!group || !entry) return null;
    const { context, scorer } = round;
    const isOrganizer = canFinishRound(context.round, scorer.userId, scorer.factionRole);
    const canSetPar =
      isOrganizer && isRoundOpenForScoring(context.round) && !isPracticeRound(context.round.id);
    const everyGroupDone = groups.every(
      (g) => buildScoreEntry(context, scorer, g, holeId)?.roundComplete,
    );
    const readyToFinish = everyGroupDone && canSetPar;
    const isPlaying = context.players.some((p) => p.userId === scorer.userId);
    return { groups, groupKey: group.key, entry, readyToFinish, canSetPar, isPlaying };
  }, [groupKey, holeId, puttTracking, registry, round]);

  const games = useMemo(
    () => (round ? buildGameStatus(registry, round.context, round.instances) : []),
    [registry, round],
  );

  if (load === 'error') return { status: 'error', retry };
  if (load !== 'ready') return { status: load };
  if (!view || !planInput) return { status: 'empty' };
  return {
    status: 'ready',
    ...view,
    games,
    isOffline: network.isConnected === false || network.isInternetReachable === false,
    isPractice: isPracticeRound(roundId),
    lastSaved,
    canUndo: undoSteps.length > 0 && isRoundOpenForScoring(round!.context.round),
    saveError,
    recordScore,
    clearScore: removeScore,
    pickPutts: recordPutts,
    puttTracking,
    trackPutts,
    pickAward: recordAward,
    previewCommand: (text) => planScoreCommand(text, planInput),
    saveCommand,
    undo,
    goToHole: selectHole,
    setPar,
    selectGroup,
    openPlayerHole,
  };
}
