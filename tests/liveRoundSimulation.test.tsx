import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { NewRound } from '@/domains/rounds/setup';
import type { AwardKey } from '@/domains/scoring/awards';
import { useScoreEntry, type ScoreEntryReady } from '@/hooks/useScoreEntry';
import { RoundIdProvider } from '@/providers/RoundIdProvider';
import { USER } from './helpers/fixtures';
import { PARS } from './helpers/scoring';
import {
  makeCourse,
  NAMES,
  openPhone,
  seeded,
  setUp,
  startRound,
  type Phone,
  type Random,
} from './helpers/simulation';

let mockServices: Phone;
let mockNetwork: object = {};
const mockAuth = { session: { user: { id: '00000000-0000-4000-8000-000000000001' } } };
jest.mock('@/providers/ServicesProvider', () => ({ useServices: () => mockServices }));
jest.mock('@/providers/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-network', () => ({ useNetworkState: () => mockNetwork }));
jest.mock('expo-haptics', () => ({ selectionAsync: jest.fn(async () => undefined) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});

/** What a golfer with a pencil has: the card, the points, and an eraser for each change. */
interface Paper {
  scores: Record<string, { gross: number; putts: number | null }>;
  awards: Record<string, string | null>;
}

const awardId = (k: AwardKey) => `${k.holeId}|${k.scoringGroupId}|${k.kind}`;

async function saved(phone: Phone): Promise<Paper> {
  const scores = await phone.db.all<{ p: string; h: string; gross: number; putts: number | null }>(
    'SELECT round_player_id AS p, hole_id AS h, gross_score AS gross, putts FROM score_events',
  );
  const awards = await phone.db.all<{ h: string; g: string; k: string; p: string | null }>(
    'SELECT hole_id AS h, scoring_group_id AS g, kind AS k, round_player_id AS p FROM hole_awards',
  );
  return {
    scores: Object.fromEntries(
      scores.map(({ p, h, gross, putts }) => [`${p}|${h}`, { gross, putts }]),
    ),
    awards: Object.fromEntries(awards.map(({ h, g, k, p }) => [`${h}|${g}|${k}`, p])),
  };
}

const openScorecard = async (round: NewRound) => {
  const view = await renderHook(() => useScoreEntry(round.context.round.id), {
    wrapper: ({ children }) => (
      <RoundIdProvider roundId={round.context.round.id}>{children}</RoundIdProvider>
    ),
  });
  await waitFor(() => expect(view.result.current.status).toBe('ready'));
  return { view, now: () => view.result.current as ScoreEntryReady };
};

const PUTT_MODES = ['OFF', 'ME', 'EVERYONE'] as const;

/** One random tap, on the screen and on paper. Returns false when there was nothing to tap. */
function tap(random: Random, state: ScoreEntryReady, paper: Paper, eraser: Paper[]) {
  const { entry } = state;
  const player = random.pick(entry.players);
  const id = `${player.id}|${entry.hole.id}`;
  const change = (next: Partial<Paper>) => {
    eraser.push({ scores: { ...paper.scores }, awards: { ...paper.awards } });
    Object.assign(paper, next);
  };
  const roll = random.next();
  if (roll < 0.5) {
    const gross = random.chance(0.9) ? random.pick(entry.likelyScores) : 1 + random.below(30);
    const old = paper.scores[id];
    if (old?.gross !== gross) {
      const putts = old?.putts != null && old.putts < gross ? old.putts : null;
      change({ scores: { ...paper.scores, [id]: { gross, putts } } });
    }
    state.recordScore(player.id, gross);
  } else if (roll < 0.62) {
    if (!player.puttChoices) return;
    const putts = random.pick(player.puttChoices);
    const old = paper.scores[id]!;
    change({
      scores: { ...paper.scores, [id]: { ...old, putts: old.putts === putts ? null : putts } },
    });
    state.pickPutts(player.id, putts);
  } else if (roll < 0.8) {
    const award = random.pick(entry.games[0]!.awards);
    const { playerId } = random.pick(award.options);
    const key = awardId(award.key);
    const awards = { ...paper.awards };
    if (key in awards && awards[key] === playerId) delete awards[key];
    else awards[key] = playerId;
    change({ awards });
    state.pickAward(award.key, award.name, playerId);
  } else if (roll < 0.87) {
    if (id in paper.scores) {
      const scores = { ...paper.scores };
      delete scores[id];
      change({ scores });
    }
    state.clearScore(player.id);
  } else {
    Object.assign(paper, eraser.pop() ?? {});
    state.undo();
  }
}

describe('a whole round of taps on the score screen', () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'ff-sim-'));
    mockNetwork = {};
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  it.each([1, 4, 5, 8, 12])(
    '%i golfers: corrections, undo, failed saves, lost signal and restarts keep the card exact',
    async (size) => {
      const random = seeded(size);
      const file = join(folder, 'phone.db');
      let session = 1;
      let phone = await openPhone(file, `${session}`);
      const course = await makeCourse(phone, PARS);
      const setup = setUp(course, NAMES.slice(0, size), [
        'stroke-play/overall',
        // Bingo Bango Bongo needs two golfers; best ball asks for no points.
        size === 1 ? 'best-ball/one-ball' : 'bingo-bango-bongo/standard',
      ]);
      const round = await startRound(phone, setup);
      mockServices = phone;
      let card = await openScorecard(round);
      const paper: Paper = { scores: {}, awards: {} };
      let eraser: Paper[] = [];

      const restart = async () => {
        await card.view.unmount();
        await phone.db.close();
        phone = await openPhone(file, `${++session}`);
        mockServices = phone;
        card = await openScorecard(round);
        eraser = [];
      };

      for (let step = 0; step < 60; step++) {
        const roll = random.next();
        if (roll < 0.05) await restart();
        else if (roll < 0.15) {
          // Signal comes and goes; it must change nothing.
          mockNetwork = {
            isConnected: random.chance(0.5),
            isInternetReachable: random.chance(0.5),
          };
          await act(async () => card.now().trackPutts(random.pick(PUTT_MODES)));
        } else if (roll < 0.25 && card.now().groups.length > 1) {
          await act(async () => card.now().selectGroup(random.pick(card.now().groups).key));
        } else if (roll < 0.32) {
          // A save that fails leaves the old card, says so, and is not something to undo.
          const player = random.pick(card.now().entry.players);
          jest.spyOn(phone.queue, 'enqueue').mockRejectedValueOnce(new Error('disk full'));
          const gross = player.gross === 9 ? 8 : 9;
          await act(async () => card.now().recordScore(player.id, gross));
          await waitFor(() => expect(card.now().saveError).toMatch(/wasn't saved/));
          jest.restoreAllMocks();
        } else if (roll < 0.5) {
          await act(async () => card.now().goToHole(random.pick(course.holes).id));
        } else {
          const state = card.now();
          if (state.entry.games.length === 0 && size > 1) throw new Error('No points to pick');
          await act(async () => {
            // Without points to pick, a tap is a score.
            if (size === 1) {
              const [me] = state.entry.players;
              const gross = random.pick(state.entry.likelyScores);
              const id = `${me!.id}|${state.entry.hole.id}`;
              const old = paper.scores[id];
              if (old?.gross !== gross) {
                eraser.push({ scores: { ...paper.scores }, awards: {} });
                paper.scores = { ...paper.scores, [id]: { gross, putts: null } };
              }
              state.recordScore(me!.id, gross);
            } else tap(random, state, paper, eraser);
          });
        }
        // Nothing is still being saved once the queue settles.
        await act(async () => new Promise((resolve) => setImmediate(resolve)));
        expect({ step, ...(await saved(phone)) }).toEqual({ step, ...paper });
        expect({ step, canUndo: card.now().canUndo }).toEqual({ step, canUndo: eraser.length > 0 });
        for (const p of card.now().entry.players) {
          const line = paper.scores[`${p.id}|${card.now().entry.hole.id}`];
          expect({ step, gross: p.gross, putts: p.putts }).toEqual({
            step,
            gross: line?.gross ?? null,
            putts: line?.putts ?? null,
          });
        }
      }

      // Undo all the way back to where this session began, then nothing more.
      while (card.now().canUndo) {
        await act(async () => card.now().undo());
        Object.assign(paper, eraser.pop());
        await waitFor(async () => expect(await saved(phone)).toEqual(paper));
      }
      expect(eraser).toEqual([]);
      await card.view.unmount();
      await phone.db.close();
    },
  );

  it('a burst of taps with no pause between them is saved in order', async () => {
    const phone = await openPhone(join(folder, 'phone.db'));
    const setup = setUp(await makeCourse(phone, PARS), NAMES.slice(0, 4), ['stroke-play/overall']);
    const round = await startRound(phone, setup);
    mockServices = phone;
    const card = await openScorecard(round);
    const ids = card.now().entry.players.map((p) => p.id);
    await act(async () => {
      const state = card.now();
      for (const gross of [3, 4, 5, 6, 4]) ids.forEach((id) => state.recordScore(id, gross));
      state.undo();
      state.undo();
    });
    await waitFor(async () =>
      expect(Object.values((await saved(phone)).scores).map((s) => s.gross)).toEqual([4, 4, 6, 6]),
    );
    await card.view.unmount();
  });

  it.each([1, 7, 10, 18])(
    'a group starting on hole %i is brought back to its next hole after every restart',
    async (first) => {
      const phone = await openPhone(join(folder, 'phone.db'));
      const course = await makeCourse(phone, PARS);
      const setup = setUp(course, NAMES.slice(0, 4), ['stroke-play/overall']);
      const round = await startRound(phone, setup);
      mockServices = phone;
      for (let n = 0; n < 18; n += 1) {
        const number = ((first - 1 + n) % 18) + 1;
        const card = await openScorecard(round);
        if (n === 0) await act(async () => card.now().goToHole(course.holes[first - 1]!.id));
        expect(card.now().entry.hole.holeNumber).toBe(number);
        await act(async () =>
          card.now().entry.players.forEach((p) => card.now().recordScore(p.id, 4)),
        );
        await waitFor(() => expect(card.now().entry.holeComplete).toBe(true));
        expect(card.now().readyToFinish).toBe(n === 17);
        await card.view.unmount();
      }
    },
  );
});
