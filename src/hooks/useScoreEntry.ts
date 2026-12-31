import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useNetworkState } from 'expo-network';
import { updatePracticeRound, isPracticeRound } from '@/dev/practiceRound';
import type { GameInstance } from '@/domains/games/types';
import { awardsNeeded, buildGameStatus, type GameStatusLine } from '@/domains/games/status';
import { canFinishRound } from '@/domains/rounds/finish';
import { isRoundOpenForScoring, type Scorer } from '@/domains/scoring/access';
import { findAward, type AwardKey, type HoleAward } from '@/domains/scoring/awards';
import {
  applyAward,
  applyScore,
  buildScoreEntry,
  defaultGroup,
  resumeHole,
  scoringGroups,
  type ScoreEntryViewModel,
  type ScoringGroup,
} from '@/domains/scoring/entry';
import { formatPutts, type PuttTracking } from '@/domains/scoring/putts';
import { reverseChanges, type RoundChange } from '@/domains/scoring/changes';
import type { ScoreEvent } from '@/domains/scoring/types';
import { planScoreCommand, type PlanInput, type ScorePlan } from '@/domains/voice/scorePlan';
import type { RoundContext } from '@/games/core/types';
import {
  loadFactionRole,
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { ParLockedError } from '@/infrastructure/database/sqlite/repositories/courseRepository';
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

type Where = { name: string; hole: number };

type UndoStep =
  | {
      kind: 'score';
      roundPlayerId: RoundPlayerId;
      holeId: HoleId;
      /** The score before the change; null when the hole was empty. */
      previous: ScoreEvent | null;
      /** What the golfer is told once it is back. */
      undone: (where: Where) => string;
    }
  | { kind: 'award'; key: AwardKey; label: string; previous: HoleAward | null }
  | { kind: 'command'; changes: readonly RoundChange[] };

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

const scoreUndone = (previous: ScoreEvent | null, { name, hole }: Where) =>
  previous
    ? `${name}: back to ${previous.grossScore} on hole ${hole}`
    : `${name}: hole ${hole} is empty again`;

const puttsUndone = (previous: ScoreEvent | null, { name, hole }: Where) =>
  previous?.putts == null
    ? `${name}: putts removed on hole ${hole}`
    : `${name}: back to ${formatPutts(previous.putts)} on hole ${hole}`;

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
  const [undoSteps, setUndoSteps] = useState<UndoStep[]>([]);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [puttTracking, setPuttTracking] = useState<PuttTracking>('OFF');

  // Latest committed values for queued work, which outlives the render that started it.
  const roundRef = useRef<LoadedRound | null>(null);
  const undoRef = useRef<UndoStep[]>([]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());

  const inOrder = useCallback((work: () => Promise<void>) => {
    queueRef.current = queueRef.current.then(work);
  }, []);

  const commitRound = useCallback((next: LoadedRound) => {
    roundRef.current = next;
    setRound(next);
  }, []);

  const commitUndo = useCallback((next: UndoStep[]) => {
    undoRef.current = next;
    setUndoSteps(next);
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

  /** Shows a change once it is saved, or says that it wasn't. */
  const settle = useCallback(
    (
      text: { saved: string; failed: string },
      saving: Promise<RoundContext>,
      step?: UndoStep,
    ): Promise<boolean> =>
      saving.then(
        (context) => {
          commitRound({ ...roundRef.current!, context });
          if (step) commitUndo([...undoRef.current, step]);
          setLastSaved(text.saved);
          setSaveError(null);
          confirmHaptic();
          return true;
        },
        () => {
          setSaveError(
            `${text.failed} Your other scores are safe on this phone. Please try again.`,
          );
          return false;
        },
      ),
    [commitRound, commitUndo],
  );

  const write = useCallback(
    (
      playerId: RoundPlayerId,
      atHole: HoleId,
      describe: (where: Where) => { saved: string; failed: string },
      save: () => Promise<ScoreEvent | null>,
      /** Left out when this change is itself an undo. */
      undone?: (previous: ScoreEvent | null, where: Where) => string,
    ): Promise<boolean> => {
      const current = roundRef.current!;
      const where = {
        name:
          current.context.players.find((p) => p.id === playerId)?.displayNameSnapshot ?? 'Player',
        hole: current.context.holes.find((h) => h.id === atHole)?.holeNumber ?? 0,
      };
      const text = describe(where);
      const key = { roundPlayerId: playerId, holeId: atHole };
      const previous =
        current.context.scores.find((s) => s.roundPlayerId === playerId && s.holeId === atHole) ??
        null;
      return settle(
        text,
        save().then((saved) => applyScore(current.context, key, saved)),
        undone && {
          kind: 'score',
          ...key,
          previous,
          undone: (at) => undone(previous, at),
        },
      );
    },
    [settle],
  );

  const recordScore = useCallback(
    (playerId: RoundPlayerId, gross: number) => {
      if (!holeId || !userId) return;
      inOrder(async () => {
        const already = roundRef.current?.context.scores.some(
          (s) =>
            s.roundPlayerId === playerId &&
            s.holeId === holeId &&
            s.grossScore === gross &&
            // Entering a disputed score again confirms it.
            s.syncStatus !== 'CONFLICT',
        );
        if (already) return;
        await write(
          playerId,
          holeId,
          ({ name, hole }) => ({
            saved: `${name}: ${gross} on hole ${hole}`,
            failed: `${name}'s ${gross} on hole ${hole} wasn't saved.`,
          }),
          () =>
            scores.recordScore({
              roundId,
              roundPlayerId: playerId,
              holeId,
              grossScore: gross,
              updatedBy: userId,
            }),
          scoreUndone,
        );
      });
    },
    [holeId, inOrder, roundId, scores, userId, write],
  );

  const clearScore = useCallback(
    (playerId: RoundPlayerId) => {
      if (!holeId) return;
      inOrder(async () => {
        const exists = roundRef.current?.context.scores.some(
          (s) => s.roundPlayerId === playerId && s.holeId === holeId,
        );
        if (!exists) return;
        await write(
          playerId,
          holeId,
          ({ name, hole }) => ({
            saved: `${name}: hole ${hole} cleared`,
            failed: `${name}'s score on hole ${hole} wasn't cleared.`,
          }),
          () => scores.clearScore(playerId, holeId).then(() => null),
          scoreUndone,
        );
      });
    },
    [holeId, inOrder, scores, write],
  );

  const pickPutts = useCallback(
    (playerId: RoundPlayerId, picked: number) => {
      if (!holeId || !userId) return;
      inOrder(async () => {
        const score = roundRef.current?.context.scores.find(
          (s) => s.roundPlayerId === playerId && s.holeId === holeId,
        );
        // The score may have been cleared or lowered by a tap that was saved just before this one.
        if (!score || picked >= score.grossScore) return;
        const putts = score.putts === picked ? null : picked;
        await write(
          playerId,
          holeId,
          ({ name, hole }) => ({
            saved:
              putts === null
                ? `${name}: putts removed on hole ${hole}`
                : `${name}: ${formatPutts(putts)} on hole ${hole}`,
            failed: `${name}'s putts on hole ${hole} weren't saved.`,
          }),
          () =>
            scores.recordScore({
              roundId,
              roundPlayerId: playerId,
              holeId,
              grossScore: score.grossScore,
              putts,
              updatedBy: userId,
            }),
          puttsUndone,
        );
      });
    },
    [holeId, inOrder, roundId, scores, userId, write],
  );

  const setPar = useCallback(
    (par: number) => {
      if (!holeId) return;
      inOrder(async () => {
        const { context } = roundRef.current!;
        const hole = context.holes.find((h) => h.id === holeId);
        if (!hole || hole.par === par) return;
        try {
          await courses.setPar(holeId, par);
          commitRound({
            ...roundRef.current!,
            context: {
              ...context,
              holes: context.holes.map((h) => (h.id === holeId ? { ...h, par } : h)),
            },
          });
          setSaveError(null);
          confirmHaptic();
        } catch (e) {
          setSaveError(
            e instanceof ParLockedError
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

  const writeAward = useCallback(
    (key: AwardKey, label: string, playerId: RoundPlayerId | null | undefined, step?: UndoStep) => {
      const { context } = roundRef.current!;
      const hole = context.holes.find((h) => h.id === key.holeId)?.holeNumber ?? 0;
      const name =
        playerId === undefined
          ? 'not picked'
          : (context.players.find((p) => p.id === playerId)?.displayNameSnapshot ?? 'nobody');
      const save =
        playerId === undefined
          ? awards.clearAward(roundId, key).then(() => null)
          : awards.recordAward({ ...key, roundId, roundPlayerId: playerId, updatedBy: userId! });
      return settle(
        {
          saved: `${label}: ${name} on hole ${hole}`,
          failed: `${label} on hole ${hole} wasn't saved.`,
        },
        save.then((saved) => applyAward(context, key, saved)),
        step,
      );
    },
    [awards, roundId, settle, userId],
  );

  const pickAward = useCallback(
    (key: AwardKey, label: string, playerId: RoundPlayerId | null) => {
      if (!userId) return;
      inOrder(async () => {
        const previous = findAward(roundRef.current!.context.awards, key) ?? null;
        const again = previous !== null && previous.roundPlayerId === playerId;
        await writeAward(key, label, again ? undefined : playerId, {
          kind: 'award',
          key,
          label,
          previous,
        });
      });
    },
    [inOrder, userId, writeAward],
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
          if (!userId || !plan.canSave) return resolve('failed');
          try {
            const context = await saveRoundChanges(
              { db, scores, awards },
              { roundId, userId, changes: plan.changes },
            );
            savedPlans.current.add(plan);
            commitRound({ ...roundRef.current!, context });
            commitUndo([...undoRef.current, { kind: 'command', changes: plan.changes }]);
            const [only] = plan.lines;
            setLastSaved(
              plan.changes.length === 1 && plan.lines.length === 1
                ? `${only!.title}, ${only!.detail}`
                : `${plan.changes.length} changes saved`,
            );
            setSaveError(null);
            confirmHaptic();
            resolve('saved');
          } catch (e) {
            if (e instanceof ChangedSinceError) {
              const context = await loadRoundContext(db, roundId).catch(() => null);
              if (context) commitRound({ ...roundRef.current!, context });
              resolve('changed');
            } else resolve('failed');
          }
        });
      }),
    [awards, commitRound, commitUndo, db, inOrder, roundId, scores, userId],
  );

  const undo = useCallback(() => {
    if (!userId) return;
    inOrder(async () => {
      const step = undoRef.current.at(-1);
      if (!step) return;
      let undone: boolean;
      if (step.kind === 'command') {
        undone = await settle(
          { saved: 'Those changes were undone', failed: "Undo didn't work." },
          saveRoundChanges(
            { db, scores, awards },
            { roundId, userId, changes: reverseChanges(step.changes), checkUnchanged: false },
          ),
        );
      } else if (step.kind === 'award') {
        undone = await writeAward(step.key, step.label, step.previous?.roundPlayerId);
      } else {
        const { previous, roundPlayerId, holeId: atHole } = step;
        undone = await write(
          roundPlayerId,
          atHole,
          (where) => ({ saved: step.undone(where), failed: "Undo didn't work." }),
          () =>
            previous
              ? scores.recordScore({
                  roundId,
                  roundPlayerId,
                  holeId: atHole,
                  grossScore: previous.grossScore,
                  putts: previous.putts,
                  fairwayResult: previous.fairwayResult,
                  gir: previous.gir,
                  penalties: previous.penalties,
                  updatedBy: userId,
                })
              : scores.clearScore(roundPlayerId, atHole).then(() => null),
        );
      }
      if (undone) commitUndo(undoRef.current.slice(0, -1));
    });
  }, [awards, commitUndo, db, inOrder, roundId, scores, settle, userId, write, writeAward]);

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
    clearScore,
    pickPutts,
    puttTracking,
    trackPutts,
    pickAward,
    previewCommand: (text) => planScoreCommand(text, planInput),
    saveCommand,
    undo,
    goToHole: selectHole,
    setPar,
    selectGroup,
    openPlayerHole,
  };
}
