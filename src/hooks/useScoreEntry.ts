import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useNetworkState } from 'expo-network';
import { ensurePracticeRound, isPracticeRound } from '@/dev/practiceRound';
import type { GameInstance } from '@/domains/games/types';
import { buildGameStatus, type GameStatusLine } from '@/domains/games/status';
import { canFinishRound } from '@/domains/rounds/finish';
import { isRoundOpenForScoring, type Scorer } from '@/domains/scoring/access';
import {
  applyScore,
  buildScoreEntry,
  defaultGroup,
  resumeHole,
  scoringGroups,
  type ScoreEntryViewModel,
  type ScoringGroup,
} from '@/domains/scoring/entry';
import type { ScoreEvent } from '@/domains/scoring/types';
import type { RoundContext } from '@/games/core/types';
import {
  loadFactionRole,
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { useAuth } from '@/providers/AuthProvider';
import { useServices } from '@/providers/ServicesProvider';
import type { HoleId, RoundId, RoundPlayerId } from '@/types/ids';
import { confirmHaptic } from '@/utils/haptics';

interface LoadedRound {
  context: RoundContext;
  instances: GameInstance[];
  scorer: Scorer;
}

interface UndoStep {
  roundPlayerId: RoundPlayerId;
  holeId: HoleId;
  /** The score before the change; null when the hole was empty. */
  previous: ScoreEvent | null;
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
  undo(): void;
  goToHole(holeId: HoleId): void;
  selectGroup(key: string): void;
  /** Everyone has every score, and this person may finish the round. */
  readyToFinish: boolean;
  /** Opens the hole and group where this player's score is entered. */
  openPlayerHole(playerId: RoundPlayerId, holeId: HoleId): void;
}

export type ScoreEntryState =
  | { status: 'loading' | 'notFound' | 'empty' }
  | { status: 'error'; retry(): void }
  | ScoreEntryReady;

/**
 * Live Score state. Every change commits to SQLite before the UI shows it, and changes run
 * strictly one after another so quick taps are saved in the order they were made. Nothing
 * here waits for the network.
 */
export function useScoreEntry(roundId: RoundId): ScoreEntryState {
  const { db, scores, registry } = useServices();
  const { session } = useAuth();
  const network = useNetworkState();
  const userId = session?.user.id ?? null;

  const [load, setLoad] = useState<'loading' | 'notFound' | 'error' | 'ready'>('loading');
  const [round, setRound] = useState<LoadedRound | null>(null);
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [holeId, setHoleId] = useState<HoleId | null>(null);
  const [undoSteps, setUndoSteps] = useState<UndoStep[]>([]);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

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
        if (isPracticeRound(roundId)) await ensurePracticeRound(db, userId);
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
          setHoleId(resumeHole(context, group?.players ?? []));
        }
        commitRound({ context, instances, scorer });
        setLoad('ready');
      } catch {
        // A failed refresh keeps showing the round that is already loaded.
        if (!roundRef.current) setLoad('error');
      }
    });
  }, [commitRound, db, inOrder, roundId, userId]);

  // Other round tabs can change scores or games, so refresh whenever this one is shown.
  useFocusEffect(reload);

  const write = useCallback(
    (
      playerId: RoundPlayerId,
      atHole: HoleId,
      describe: (where: { name: string; hole: number }) => { saved: string; failed: string },
      save: () => Promise<ScoreEvent | null>,
      isUndo = false,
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
      return save().then(
        (saved) => {
          commitRound({ ...current, context: applyScore(current.context, key, saved) });
          if (!isUndo) commitUndo([...undoRef.current, { ...key, previous }]);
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
      );
    },
    [commitRound, commitUndo],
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
        );
      });
    },
    [holeId, inOrder, scores, write],
  );

  const undo = useCallback(() => {
    if (!userId) return;
    inOrder(async () => {
      const step = undoRef.current.at(-1);
      if (!step) return;
      const { previous } = step;
      const undone = await write(
        step.roundPlayerId,
        step.holeId,
        ({ name, hole }) => ({
          saved: previous
            ? `${name}: back to ${previous.grossScore} on hole ${hole}`
            : `${name}: hole ${hole} is empty again`,
          failed: "Undo didn't work.",
        }),
        () =>
          previous
            ? scores.recordScore({
                roundId,
                roundPlayerId: step.roundPlayerId,
                holeId: step.holeId,
                grossScore: previous.grossScore,
                putts: previous.putts,
                fairwayResult: previous.fairwayResult,
                gir: previous.gir,
                penalties: previous.penalties,
                updatedBy: userId,
              })
            : scores.clearScore(step.roundPlayerId, step.holeId).then(() => null),
        true,
      );
      if (undone) commitUndo(undoRef.current.slice(0, -1));
    });
  }, [commitUndo, inOrder, roundId, scores, userId, write]);

  const selectGroup = useCallback((key: string) => {
    const current = roundRef.current;
    if (!current) return;
    const group = scoringGroups(current.context, current.scorer).find((g) => g.key === key);
    if (!group) return;
    setGroupKey(key);
    setHoleId(resumeHole(current.context, group.players));
  }, []);

  const openPlayerHole = useCallback((playerId: RoundPlayerId, atHole: HoleId) => {
    const current = roundRef.current;
    if (!current) return;
    const group = scoringGroups(current.context, current.scorer).find((g) =>
      g.players.some((p) => p.id === playerId),
    );
    if (!group || !current.context.holes.some((h) => h.id === atHole)) return;
    setGroupKey(group.key);
    setHoleId(atHole);
  }, []);

  const retry = useCallback(() => {
    setLoad('loading');
    reload();
  }, [reload]);

  const view = useMemo(() => {
    if (!round || !holeId) return null;
    const groups = scoringGroups(round.context, round.scorer);
    const group = groups.find((g) => g.key === groupKey) ?? defaultGroup(groups);
    const entry = group && buildScoreEntry(round.context, round.scorer, group, holeId);
    if (!group || !entry) return null;
    const { context, scorer } = round;
    const everyGroupDone = groups.every(
      (g) => buildScoreEntry(context, scorer, g, holeId)?.roundComplete,
    );
    const readyToFinish =
      everyGroupDone &&
      isRoundOpenForScoring(context.round) &&
      !isPracticeRound(context.round.id) &&
      canFinishRound(context.round, scorer.userId, scorer.factionRole);
    return { groups, groupKey: group.key, entry, readyToFinish };
  }, [groupKey, holeId, round]);

  const games = useMemo(
    () => (round ? buildGameStatus(registry, round.context, round.instances) : []),
    [registry, round],
  );

  if (load === 'error') return { status: 'error', retry };
  if (load !== 'ready') return { status: load };
  if (!view) return { status: 'empty' };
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
    undo,
    goToHole: setHoleId,
    selectGroup,
    openPlayerHole,
  };
}
