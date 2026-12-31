import {
  calculateGames,
  createProductionRegistry,
  type CompletionValidation,
  type RoundContext,
  type ValidationResult,
} from '@/games';
import {
  bestBallModule,
  DEFAULT_BEST_BALL_CONFIG,
  TWO_LOW_BALLS_CONFIG,
  type BestBallConfig,
} from '@/games/best-ball';
import {
  DEFAULT_MODIFIED_STABLEFORD_CONFIG,
  modifiedStablefordModule,
  pointsFor,
  SATURDAY_POINTS,
  TRADITIONAL_POINTS,
} from '@/games/modified-stableford';
import {
  DEFAULT_STROKE_PLAY_CONFIG,
  strokePlayModule,
  type StrokePlayConfig,
} from '@/games/stroke-play';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import { makePlayer } from './helpers/context';
import { migratedDb, seedRound, ROUND } from './helpers/fixtures';
import { card, fullCourse, PARS, parsPlus, teamsOf } from './helpers/scoring';

const JP = makePlayer('jp', 'JP', { startOrder: 1 });
const PAUL = makePlayer('paul', 'Paul', { startOrder: 2 });
const LEAH = makePlayer('leah', 'Leah', { startOrder: 3 });

const issueCodes = (r: ValidationResult | CompletionValidation) =>
  'issues' in r ? r.issues.map((i) => i.code) : [];

describe('Stroke Play', () => {
  const config = DEFAULT_STROKE_PLAY_CONFIG;
  const play = (context: RoundContext, over: Partial<StrokePlayConfig> = {}) =>
    strokePlayModule.calculate(context, { ...config, ...over });

  it('names the lowest total the winner once every card is full', () => {
    const context = fullCourse({
      players: [JP, PAUL],
      scores: [...card('jp', parsPlus({ 1: 2 })), ...card('paul', parsPlus({ 18: -1 }))],
    });
    const { state, results, summary } = play(context, { unitsPerWin: 5 });
    expect(state.competitions[0]!.standings).toMatchObject([
      { entrantId: 'paul', total: 71, rankValue: -1, position: 1 },
      { entrantId: 'jp', total: 74, rankValue: 2, position: 2 },
    ]);
    expect(results).toMatchObject([{ winnerId: 'paul', winnerType: 'PLAYER', unitCount: 5 }]);
    expect(summary.headline).toBe('Paul wins (71, -1)');
    expect(
      summary.boards[0]!.rows.map((r) => `${r.position} ${r.name} ${r.score} ${r.progress}`),
    ).toEqual(['1 Paul 71 (-1) Final', '2 JP 74 (+2) Final']);
    expect(strokePlayModule.validateCompletion(context, config)).toEqual({ complete: true });
  });

  it('ranks unfinished cards by score to par, and awards nothing yet', () => {
    // JP has more strokes only because he has played more holes.
    const context = fullCourse({
      players: [JP, PAUL, LEAH],
      scores: [...card('jp', [4, 4, 3]), ...card('paul', [5])],
    });
    const { state, results, summary } = play(context);
    expect(state.competitions[0]!.standings.map((s) => [s.entrantId, s.position])).toEqual([
      ['jp', 1],
      ['paul', 2],
      ['leah', null],
    ]);
    expect(results).toEqual([]);
    expect(summary.headline).toBe('JP leads (11, E thru 3)');
  });

  it('treats a missing hole as incomplete, not zero, and says which hole', () => {
    const context = fullCourse({
      players: [JP, PAUL],
      scores: [
        ...card('jp', parsPlus()),
        ...card(
          'paul',
          PARS.map((p, i) => (i === 6 ? null : p)),
        ),
      ],
    });
    expect(play(context).results).toEqual([]);
    expect(strokePlayModule.validateCompletion(context, config)).toEqual({
      complete: false,
      issues: [
        { code: 'MISSING_SCORES', message: 'Paul is missing hole 7.', path: 'players.paul' },
      ],
    });
  });

  it('reports a tie and picks nobody when no tiebreak is chosen', () => {
    const context = fullCourse({
      players: [JP, PAUL],
      scores: [...card('jp', parsPlus({ 1: 1 })), ...card('paul', parsPlus({ 18: 1 }))],
    });
    expect(play(context).results).toEqual([]);
    expect(strokePlayModule.validateCompletion(context, config)).toMatchObject({
      complete: false,
      issues: [{ code: 'TIE', message: 'Overall requires a tiebreak.' }],
      unresolvedTies: ['jp', 'paul'],
    });
  });

  it('scores front, back and overall as separate wins', () => {
    const context = fullCourse({
      players: [JP, PAUL],
      scores: [...card('jp', parsPlus({ 1: -1, 10: 2 })), ...card('paul', parsPlus())],
    });
    const { results } = play(context, { segments: ['OVERALL', 'BACK', 'FRONT'] });
    expect(results.map((r) => [r.metadata.competitionId, r.winnerId])).toEqual([
      ['FRONT', 'jp'],
      ['BACK', 'paul'],
      ['OVERALL', 'paul'],
    ]);
  });

  it('decides the front nine while the back is still being played', () => {
    const context = fullCourse({
      players: [JP, PAUL],
      scores: [
        ...card('jp', parsPlus({ 1: -1 }).slice(0, 10)),
        ...card('paul', parsPlus().slice(0, 9)),
      ],
    });
    const { results, summary } = play(context, { segments: ['FRONT', 'BACK'] });
    expect(results.map((r) => r.winnerId)).toEqual(['jp']);
    expect(summary.headline).toBe('Back: JP leads (4, E thru 1)');
  });

  describe('last 6, 3, 1 tiebreak', () => {
    const tie = (cards: Record<string, Record<number, number>>, segments = config.segments) =>
      play(
        fullCourse({
          players: [JP, PAUL, LEAH].filter((p) => p.id in cards),
          scores: Object.entries(cards).flatMap(([id, c]) => card(id, parsPlus(c))),
        }),
        { tiebreak: 'LAST_6_3_1', segments },
      );

    it.each([
      [6, { jp: { 1: 1 }, paul: { 13: 1 } }],
      [3, { jp: { 13: 1 }, paul: { 16: 1 } }],
      [1, { jp: { 16: 1 }, paul: { 18: 1 } }],
    ])('decides on the last %i', (lastHoles, cards) => {
      const { state, results } = tie(cards);
      expect(state.competitions[0]).toMatchObject({ winnerId: 'jp', wonOnLastHoles: lastHoles });
      expect(results).toHaveLength(1);
    });
    it('stays tied when the last 6, 3 and 1 are all level', () => {
      const { state, results } = tie({ jp: { 1: 1 }, paul: { 2: 1 } });
      expect(state.competitions[0]!.unresolvedTie).toEqual(['jp', 'paul']);
      expect(results).toEqual([]);
    });
    it('does not let an entrant beaten on the last 6 back in on the last 3', () => {
      // Leah loses on the last 6 but has the best last 3.
      const { state } = tie({
        jp: { 1: 1, 16: 1 },
        paul: { 1: 1, 18: 1 },
        leah: { 13: 2 },
      });
      expect(state.competitions[0]).toMatchObject({ winnerId: 'jp', wonOnLastHoles: 1 });
    });
    it('counts back from hole 9 on the front nine', () => {
      const { state } = tie({ jp: { 1: 1 }, paul: { 9: 1 } }, ['FRONT']);
      expect(state.competitions[0]).toMatchObject({ winnerId: 'jp', wonOnLastHoles: 6 });
    });
  });

  it('gives a solo golfer a finished card but no win', () => {
    const context = fullCourse({ players: [JP], scores: card('jp', parsPlus()) });
    const { results, summary } = play(context);
    expect(results).toEqual([]);
    expect(summary.headline).toBe('JP finished (72, E)');
    expect(strokePlayModule.validateCompletion(context, config)).toEqual({ complete: true });
  });

  it('leaves out withdrawn players', () => {
    const context = fullCourse({
      players: [JP, PAUL, makePlayer('leah', 'Leah', { status: 'WITHDRAWN' })],
      scores: [
        ...card('jp', parsPlus()),
        ...card('paul', parsPlus({ 2: 1 })),
        ...card('leah', [1]),
      ],
    });
    expect(play(context).results).toMatchObject([{ winnerId: 'jp' }]);
  });

  it('rejects settings it cannot honour', () => {
    const codes = (over: object, context = fullCourse()) =>
      issueCodes(strokePlayModule.validateConfiguration(context, { ...config, ...over }));
    expect(codes({})).toEqual([]);
    expect(codes({ basis: 'NET' })).toEqual(['UNSUPPORTED_BASIS']);
    expect(codes({ segments: [] })).toEqual(['INVALID_SEGMENTS']);
    expect(codes({ segments: ['FRONT', 'FRONT'] })).toEqual(['INVALID_SEGMENTS']);
    expect(codes({ segments: ['MIDDLE'] })).toEqual(['INVALID_SEGMENTS']);
    expect(codes({ tiebreak: 'COIN_FLIP' })).toEqual(['INVALID_TIEBREAK']);
    expect(codes({ unitsPerWin: 0 })).toEqual(['INVALID_UNITS']);
    expect(codes({ carryover: true })).toEqual(['UNKNOWN_SETTING']);
    expect(codes({ segments: ['BACK'] }, fullCourse({}, 9))).toEqual(['NO_BACK_NINE']);
    expect(codes({}, fullCourse({ holes: fullCourse().holes.slice(1) }))).toEqual([
      'COURSE_HOLES_MISSING',
    ]);
    for (const bad of [null, undefined, [], 'x']) {
      expect(strokePlayModule.validateConfiguration(fullCourse(), bad).valid).toBe(false);
    }
  });
});

describe('Modified Stableford', () => {
  const config = DEFAULT_MODIFIED_STABLEFORD_CONFIG;

  it('scores the Saturday table', () => {
    // Par 5, from a hole in one to four over par.
    const points = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => pointsFor(g, 5, SATURDAY_POINTS));
    expect(points).toEqual([8, 8, 6, 4, 2, 0, -2, -4, -6]);
  });
  it('scores the traditional table, which never goes negative', () => {
    const points = [2, 3, 4, 5, 6, 7, 8, 12].map((g) => pointsFor(g, 5, TRADITIONAL_POINTS));
    expect(points).toEqual([5, 4, 3, 2, 1, 0, 0, 0]);
  });

  it('gives the win to the most points, even with more strokes', () => {
    // JP: two birdies and a quadruple, 74 strokes. Paul: two bogeys, 74 strokes. Leah: +3 with an eagle.
    const context = fullCourse({
      players: [JP, PAUL, LEAH],
      scores: [
        ...card('jp', parsPlus({ 1: -1, 2: -1, 3: 4 })),
        ...card('paul', parsPlus({ 1: 1, 2: 1 })),
        ...card('leah', parsPlus({ 4: -2, 5: 1, 6: 1, 7: 1, 9: 1, 10: 1 })),
      ],
    });
    const { state, results, summary } = modifiedStablefordModule.calculate(context, config);
    expect(state.competitions[0]!.standings.map((s) => [s.entrantId, s.total])).toEqual([
      ['jp', 32],
      ['paul', 32],
      ['leah', 30],
    ]);
    expect(results).toEqual([]); // JP and Paul tie
    expect(summary.headline).toBe('JP, Paul tied (32 pts), needs a tiebreak');

    const eagle = fullCourse({
      players: [PAUL, LEAH],
      scores: [
        ...card('paul', parsPlus({ 1: 1 })), // 73 strokes, 34 points
        ...card('leah', parsPlus({ 4: -2, 8: -2, 13: 6 })), // 74 strokes, 32 points
      ],
    });
    expect(modifiedStablefordModule.calculate(eagle, config).results).toMatchObject([
      { winnerId: 'paul', metadata: { total: 34 } },
    ]);
    const softer = { ...config, points: { ...SATURDAY_POINTS, perExtraStroke: 0 } };
    // Same strokes, softer table: the blow-up hole costs 2 rather than 10, so Leah wins with more strokes.
    expect(modifiedStablefordModule.calculate(eagle, softer).results).toMatchObject([
      { winnerId: 'leah', metadata: { total: 40 } },
    ]);
  });

  it('gives no points for an unplayed hole, and keeps the round incomplete', () => {
    const context = fullCourse({
      players: [JP, PAUL],
      scores: [...card('jp', [7]), ...card('paul', [])],
    });
    const { state } = modifiedStablefordModule.calculate(context, config);
    // JP is on -4 and leads: Paul has not started, which is not zero points.
    expect(state.competitions[0]!.standings).toMatchObject([
      { entrantId: 'jp', total: -4, position: 1 },
      { entrantId: 'paul', position: null },
    ]);
    expect(modifiedStablefordModule.validateCompletion(context, config).complete).toBe(false);
  });

  it('uses the highest points for countback', () => {
    const context = fullCourse({
      players: [JP, PAUL],
      scores: [...card('jp', parsPlus({ 1: -1 })), ...card('paul', parsPlus({ 18: -1 }))],
    });
    const { state } = modifiedStablefordModule.calculate(context, {
      ...config,
      tiebreak: 'LAST_6_3_1',
    });
    expect(state.competitions[0]).toMatchObject({ winnerId: 'paul', wonOnLastHoles: 6 });
  });

  it('rejects broken point tables', () => {
    const codes = (points: unknown) =>
      issueCodes(
        modifiedStablefordModule.validateConfiguration(fullCourse(), { ...config, points }),
      );
    expect(codes(SATURDAY_POINTS)).toEqual([]);
    expect(codes(TRADITIONAL_POINTS)).toEqual([]);
    expect(codes(undefined)).toEqual(['INVALID_POINTS']);
    expect(codes({ ...SATURDAY_POINTS, par: 1.5 })).toEqual(['INVALID_POINTS']);
    expect(codes({ ...SATURDAY_POINTS, bogey: 3 })).toEqual(['INVALID_POINTS']); // beats par
    expect(codes({ ...SATURDAY_POINTS, perExtraStroke: 2 })).toEqual(['INVALID_POINTS']);
    expect(codes({ ...SATURDAY_POINTS, ace: 10 })).toEqual(['UNKNOWN_SETTING']);
  });
});

describe('Team Best Ball', () => {
  const ids = ['p1', 'p2', 'p3', 'p4'];
  const four = ids.map((id, i) => makePlayer(id, id, { startOrder: i }));
  /** One card per golfer from per-hole rows of four scores. */
  const cards = (rows: number[][], players = ids) =>
    players.flatMap((id, i) =>
      card(
        id,
        rows.map((row) => row[i]!),
      ),
    );

  // Known answer from Bogey's note on PR #3.
  const knownRows = Array.from({ length: 18 }, (_, i) =>
    i === 8 ? [4, 4, 6, 7] : i === 17 ? [6, 7, 3, 4] : [4, 5, 6, 7],
  );
  const known = fullCourse({
    players: four,
    ...teamsOf({ A: ids }),
    scores: cards(knownRows),
  });

  it('matches the known two-low-ball result: front 36/44, back 35/44', () => {
    const { state } = bestBallModule.calculate(known, TWO_LOW_BALLS_CONFIG);
    expect(state.competitions.map((c) => [c.label, c.standings[0]!.total])).toEqual([
      ['Front #1', 36],
      ['Front #2', 44],
      ['Back #1', 35],
      ['Back #2', 44],
    ]);
  });

  it('matches the known combined totals: 80 and 79', () => {
    const { state } = bestBallModule.calculate(known, {
      ...TWO_LOW_BALLS_CONFIG,
      ballScoring: 'COMBINED',
    });
    expect(state.competitions.map((c) => c.standings[0]!.total)).toEqual([80, 79]);
  });

  it('records which golfers counted: ties count two people, and contributors change by hole', () => {
    const { state } = bestBallModule.calculate(known, TWO_LOW_BALLS_CONFIG);
    const counted = (hole: string) =>
      state.teamHoles
        .find((h) => h.holeId === hole)!
        .counted.map((b) => [b.roundPlayerId, b.grossScore]);
    expect(counted('h9')).toEqual([
      ['p1', 4],
      ['p2', 4],
    ]);
    expect(counted('h18')).toEqual([
      ['p3', 3],
      ['p4', 4],
    ]);
  });

  it('leaves a team hole unfinished until every active teammate has a score', () => {
    const context = { ...known, scores: known.scores.filter((s) => s.id !== 's-p4-1') };
    const { state } = bestBallModule.calculate(context, TWO_LOW_BALLS_CONFIG);
    expect(state.competitions[0]!.standings[0]).toMatchObject({ holesPlayed: 8, total: 32 });
    expect(state.competitions[0]!.complete).toBe(false);
    expect(bestBallModule.validateCompletion(context, TWO_LOW_BALLS_CONFIG)).toMatchObject({
      complete: false,
      issues: [{ code: 'MISSING_SCORES', message: 'p4 is missing hole 1.' }],
    });
  });

  it('plays teams of 3, 4 and 5 against each other by ball position', () => {
    const rosters = {
      A: { a1: 5, a2: 4, a3: 7 },
      B: { b1: 6, b2: 3, b3: 7, b4: 6 },
      C: { c1: 5, c2: 4, c3: 9, c4: 8, c5: 6 },
    };
    const golfers = Object.values(rosters).flatMap((r) => Object.entries(r));
    const context = fullCourse({
      players: golfers.map(([id], i) => makePlayer(id, id, { startOrder: i })),
      ...teamsOf(Object.fromEntries(Object.entries(rosters).map(([t, r]) => [t, Object.keys(r)]))),
      scores: golfers.flatMap(([id, gross]) => card(id, Array<number>(18).fill(gross))),
    });
    const { state } = bestBallModule.calculate(context, TWO_LOW_BALLS_CONFIG);
    const totals = (label: string) =>
      Object.fromEntries(
        state.competitions
          .find((c) => c.label === label)!
          .standings.map((s) => [s.entrantId, s.total]),
      );
    expect(totals('Front #1')).toEqual({ A: 36, B: 27, C: 36 });
    expect(totals('Front #2')).toEqual({ A: 45, B: 54, C: 45 });
    // B wins ball #1; A and C are level on ball #2 to the last hole, so nobody wins it.
    expect(state.competitions.map((c) => c.winnerId)).toEqual(['B', null, 'B', null]);
    expect(state.competitions[1]!.unresolvedTie).toEqual(['A', 'C']);
  });

  describe('team against team', () => {
    const players = ['a1', 'a2', 'b1', 'b2'].map((id, i) => makePlayer(id, id, { startOrder: i }));
    const teams = teamsOf({ A: ['a1', 'a2'], B: ['b1', 'b2'] });
    const versus = (a1: number[], a2: number[], b1: number[], b2: number[]) =>
      fullCourse({
        players,
        ...teams,
        scores: [...card('a1', a1), ...card('a2', a2), ...card('b1', b1), ...card('b2', b2)],
      });
    const run = (context: RoundContext, over: Partial<BestBallConfig> = {}) =>
      bestBallModule.calculate(context, { ...DEFAULT_BEST_BALL_CONFIG, ...over });

    it('changes the winner with the number of balls counted', () => {
      // A has one birdie and a poor partner; B is two steady cards.
      const context = versus(
        parsPlus({ 1: -1 }),
        parsPlus({ 2: 3, 3: 3 }),
        parsPlus(),
        parsPlus({ 4: 1 }),
      );
      expect(run(context).results).toMatchObject([{ winnerId: 'A', winnerType: 'TEAM' }]);
      expect(run(context, { ballsCounted: 2 }).results).toMatchObject([{ winnerId: 'B' }]);
    });

    it('lets different teams win each ball, and settles ties per ball', () => {
      const context = versus(
        parsPlus({ 1: -1 }),
        parsPlus({ 2: 3, 10: 1 }),
        parsPlus(),
        parsPlus({ 18: 1 }),
      );
      const { results, state } = run(context, TWO_LOW_BALLS_CONFIG);
      expect(results.map((r) => r.description)).toEqual([
        'Front #1: Team A wins (35, -1)',
        'Front #2: Team B wins (36, E)',
        'Back #2: Team A wins on the last 6 holes (37, +1)',
      ]);
      expect(state.competitions[2]!.unresolvedTie).toEqual(['A', 'B']);
      expect(bestBallModule.validateCompletion(context, TWO_LOW_BALLS_CONFIG)).toMatchObject({
        complete: false,
        issues: [{ code: 'TIE', message: 'Back #1 requires a tiebreak.' }],
      });
    });

    it("keeps a withdrawn golfer's finished holes and stops waiting for the rest", () => {
      const context = {
        ...versus(parsPlus(), [3], parsPlus(), parsPlus()),
        players: players.map((p) => (p.id === 'a2' ? { ...p, status: 'WITHDRAWN' as const } : p)),
      };
      expect(run(context).results).toMatchObject([{ winnerId: 'A', metadata: { total: 71 } }]);
      // Two balls cannot be counted with one golfer left, so nobody is declared the winner.
      const two = { ...DEFAULT_BEST_BALL_CONFIG, ballsCounted: 2 };
      expect(run(context, two).results).toEqual([]);
      expect(issueCodes(bestBallModule.validateCompletion(context, two))).toEqual([
        'NOT_ENOUGH_PLAYERS',
      ]);
    });

    it('checks teams and ball settings', () => {
      const codes = (over: object, context = versus([], [], [], [])) =>
        issueCodes(
          bestBallModule.validateConfiguration(context, { ...DEFAULT_BEST_BALL_CONFIG, ...over }),
        );
      expect(codes({})).toEqual([]);
      expect(codes({ ballsCounted: 3 })).toEqual(['TEAM_TOO_SMALL', 'TEAM_TOO_SMALL']);
      expect(codes({ ballsCounted: 0 })).toEqual(['INVALID_BALLS_COUNTED']);
      expect(codes({ ballScoring: 'AVERAGE' })).toEqual(['INVALID_BALL_SCORING']);
      expect(codes({}, fullCourse({ players }))).toEqual(['NO_TEAMS']);
      const doubled = fullCourse({ players, ...teamsOf({ A: ['a1', 'a2'], B: ['a1', 'b1'] }) });
      expect(codes({}, doubled)).toEqual(['PLAYER_ON_TWO_TEAMS']);
    });
  });
});

describe('all three games on one set of scores', () => {
  const setups = [
    ['stroke-play', DEFAULT_STROKE_PLAY_CONFIG],
    ['modified-stableford', DEFAULT_MODIFIED_STABLEFORD_CONFIG],
    ['best-ball', TWO_LOW_BALLS_CONFIG],
  ] as const;

  /** An 18-hole round saved in SQLite, with all three games attached. */
  async function savedRound() {
    const db = await migratedDb();
    await seedRound(db);
    await db.exec(`UPDATE courses SET number_of_holes = 18; DELETE FROM holes;`);
    for (const [i, par] of PARS.entries()) {
      await db.run('INSERT INTO holes (id, course_id, hole_number, par) VALUES (?, ?, ?, ?)', [
        `h${i + 1}`,
        'c1',
        i + 1,
        par,
      ]);
    }
    await db.exec(`
      INSERT INTO guest_profiles (id, display_name, created_by) VALUES ('g3', 'Leah', 'u'), ('g4', 'Sam', 'u');
      INSERT INTO round_players (id, round_id, guest_profile_id, display_name_snapshot, start_order)
        VALUES ('p-leah', 'r1', 'g3', 'Leah', 3), ('p-sam', 'r1', 'g4', 'Sam', 4);
      INSERT INTO round_teams (id, round_id, name, display_order) VALUES ('tA', 'r1', 'A', 1), ('tB', 'r1', 'B', 2);
      INSERT INTO round_team_members (team_id, round_player_id)
        VALUES ('tA', 'p-jp'), ('tA', 'p-paul'), ('tB', 'p-leah'), ('tB', 'p-sam');
    `);
    for (const [key, config] of setups) {
      await db.run(
        'INSERT INTO game_instances (id, round_id, game_definition_key, game_definition_version, configuration) VALUES (?, ?, ?, 1, ?)',
        [`gi-${key}`, ROUND, key, JSON.stringify(config)],
      );
    }
    return db;
  }

  it('loads saved settings and scores from SQLite and calculates every game', async () => {
    const db = await savedRound();
    const saved = (await loadRoundContext(db, ROUND))!;
    const instances = await loadGameInstances(db, ROUND);
    const registry = createProductionRegistry();
    const run = (scores: RoundContext['scores']) =>
      Object.fromEntries(
        calculateGames(registry, { ...saved, scores }, instances).map((o) => [o.gameInstanceId, o]),
      );

    const scores = [
      ...card('p-jp', parsPlus({ 9: -1, 18: -1 })),
      ...card('p-paul', parsPlus({ 1: 1, 18: 1 })),
      ...card('p-leah', parsPlus({ 2: 1, 9: 1, 17: 1 })),
      ...card('p-sam', parsPlus({ 3: 2, 9: 1, 10: 2 })),
    ];
    const before = run(scores);
    expect(Object.values(before).map((o) => o.status)).toEqual(['OK', 'OK', 'OK']);
    expect(before['gi-stroke-play']!.results).toMatchObject([
      { gameInstanceId: 'gi-stroke-play', winnerId: 'p-jp' },
    ]);
    expect(before['gi-modified-stableford']!.results).toMatchObject([{ winnerId: 'p-jp' }]);
    expect(before['gi-best-ball']!.results[0]).toMatchObject({
      winnerType: 'TEAM',
      winnerId: 'tA',
    });

    // Row order must not matter, and correcting one score moves every game.
    expect(run([...scores].reverse())).toEqual(before);
    const corrected = run(scores.map((s) => (s.id === 's-p-jp-1' ? { ...s, grossScore: 12 } : s)));
    expect(corrected['gi-stroke-play']!.results[0]!.winnerId).not.toBe('p-jp');
    expect(run(scores)).toEqual(before);
  });
});
