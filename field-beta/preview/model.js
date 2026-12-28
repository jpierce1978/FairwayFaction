import {
  strokePlayModule,
  DEFAULT_STROKE_PLAY_CONFIG,
} from './engine/src/games/stroke-play/index.js';
import {
  modifiedStablefordModule,
  DEFAULT_MODIFIED_STABLEFORD_CONFIG,
  TRADITIONAL_POINTS,
  pointsFor,
} from './engine/src/games/modified-stableford/index.js';
import {
  bestBallModule,
  DEFAULT_BEST_BALL_CONFIG,
  TWO_LOW_BALLS_CONFIG,
} from './engine/src/games/best-ball/index.js';

export const SURREY = [4, 3, 5, 4, 5, 3, 4, 4, 4, 4, 4, 4, 3, 4, 4, 3, 4, 5];
// Official club course tour: https://www.mooregolfac.com/golf
export const MOORE = [5, 3, 4, 3, 4, 4, 4, 5, 4, 5, 4, 3, 4, 3, 4, 5, 4, 4];
export const MOORE_NAME = 'Moore Golf & Athletic Club';
export const GAME_LABELS = {
  stroke: 'Stroke Play',
  stableford: 'Modified Stableford',
  traditional: 'Traditional Stableford',
  one: 'One Best Ball',
  two: 'Two Best Balls (combined)',
  saturday: 'Two Low Balls by Nine',
  scramble: 'Team Scramble',
};
export const EMPTY_STATE = () => ({ version: 1, active: null, history: [] });
export const STORAGE_KEY = 'fairwayfaction-field-beta-v1';
const uid = () =>
  globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2);
export function assignTeams(names, count) {
  const sizes = Array.from(
    { length: count },
    (_, i) => Math.floor(names.length / count) + (i < names.length % count ? 1 : 0),
  );
  let group = 0,
    used = 0;
  return names.map((name) => {
    if (used === sizes[group] && group < count - 1) {
      group++;
      used = 0;
    }
    used++;
    return { id: uid(), name, team: group + 1 };
  });
}
export const isScramble = (r) => r.format === 'scramble';
export function scrambleTeamCount(playerCount, target) {
  if (
    !Number.isInteger(playerCount) ||
    playerCount < 2 ||
    playerCount > 100 ||
    ![2, 3, 4, 5].includes(target)
  )
    throw Error('Choose 2–100 golfers and a team size of 2–5.');
  const minimum = Math.ceil(playerCount / 5),
    maximum = Math.min(20, Math.floor(playerCount / 2));
  return Math.max(minimum, Math.min(maximum, Math.round(playerCount / target)));
}
export function validateScrambleTeams(players) {
  const counts = new Map();
  for (const p of players) counts.set(p.team, (counts.get(p.team) ?? 0) + 1);
  if (
    counts.size < 1 ||
    counts.size > 20 ||
    [...counts].some(([n, size]) => n < 1 || n > 20 || size < 2 || size > 5)
  )
    throw Error('Scramble needs 1–20 teams with 2–5 golfers on each team.');
}
export function scoreEntrants(r) {
  if (!isScramble(r)) return r.players;
  const teams = [...new Set(r.players.map((p) => p.team))].sort((a, b) => a - b);
  return teams.map((team) => ({
    id: 'scramble-team-' + team,
    name: 'Team ' + team,
    team,
    members: r.players.filter((p) => p.team === team).map((p) => p.name),
  }));
}
export function validateRound(r) {
  if (
    !r ||
    typeof r !== 'object' ||
    typeof r.id !== 'string' ||
    typeof r.course !== 'string' ||
    !r.course.trim() ||
    r.course.length > 100
  )
    throw Error('Enter a course name (up to 100 characters).');
  if (
    ![9, 18].includes(r.pars?.length) ||
    r.pars.some((p) => !Number.isInteger(p) || p < 3 || p > 6)
  )
    throw Error('Check all hole pars.');
  if (r.format !== undefined && !['individual', 'scramble'].includes(r.format))
    throw Error('Unknown round format.');
  if (
    !Array.isArray(r.players) ||
    r.players.length < (isScramble(r) ? 2 : 1) ||
    r.players.length > (isScramble(r) ? 100 : 40)
  )
    throw Error(isScramble(r) ? 'Enter 2 to 100 golfers.' : 'Enter 1 to 40 players.');
  if (
    r.players.some(
      (p) =>
        !p ||
        typeof p.id !== 'string' ||
        typeof p.name !== 'string' ||
        !p.name.trim() ||
        p.name.length > 60 ||
        !Number.isInteger(p.team) ||
        p.team < 1 ||
        p.team > 40,
    )
  )
    throw Error('Check player names and teams.');
  if (
    new Set(r.players.map((p) => p.id)).size !== r.players.length ||
    new Set(r.players.map((p) => p.name.trim().toLowerCase())).size !== r.players.length
  )
    throw Error('Player names must be distinct. Add a last initial if needed.');
  if (isScramble(r)) {
    validateScrambleTeams(r.players);
    if (!Array.isArray(r.games) || r.games.length !== 1 || r.games[0] !== 'scramble')
      throw Error('Scramble uses one gross team score per hole.');
  } else if (
    !Array.isArray(r.games) ||
    !r.games.includes('stroke') ||
    r.games.some((g) => g === 'scramble' || !Object.hasOwn(GAME_LABELS, g)) ||
    new Set(r.games).size !== r.games.length
  )
    throw Error('Invalid game selection.');
  if (!r.scores || typeof r.scores !== 'object' || Array.isArray(r.scores))
    throw Error('Invalid scorecard.');
  for (const p of scoreEntrants(r)) {
    const row = r.scores[p.id];
    if (
      !Array.isArray(row) ||
      row.length !== r.pars.length ||
      row.some((s) => s !== null && (!Number.isInteger(s) || s < 1 || s > 30))
    )
      throw Error('Invalid scorecard.');
  }
  if (Object.keys(r.scores).length !== scoreEntrants(r).length)
    throw Error('Unexpected scorecard entries.');
  if (
    !Number.isInteger(r.hole) ||
    r.hole < 0 ||
    r.hole >= r.pars.length ||
    typeof r.startedAt !== 'string' ||
    !Number.isFinite(Date.parse(r.startedAt))
  )
    throw Error('Invalid round history.');
  if (
    r.finishedAt != null &&
    (typeof r.finishedAt !== 'string' || !Number.isFinite(Date.parse(r.finishedAt)))
  )
    throw Error('Invalid round finish.');
  const context = roundContext(r);
  for (const { module, config } of selections(r)) {
    const validation = module.validateConfiguration(context, config);
    if (!validation.valid) throw Error(validation.issues[0].message);
  }
  return r;
}
export function createRound({ course, pars, players, games, format = 'individual' }) {
  const round = {
    id: uid(),
    course: course.trim(),
    pars: [...pars],
    players: players.map((p) => ({ ...p, name: p.name.trim() })),
    games: format === 'scramble' ? ['scramble'] : [...games],
    format,
    scores: {},
    hole: 0,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  };
  round.scores = Object.fromEntries(
    scoreEntrants(round).map((p) => [p.id, Array(pars.length).fill(null)]),
  );
  return validateRound(round);
}
export function roundContext(r) {
  const teams = [...new Set(r.players.map((p) => p.team))].sort((a, b) => a - b);
  return {
    course: { numberOfHoles: r.pars.length },
    holes: r.pars.map((par, i) => ({ id: 'h' + i, holeNumber: i + 1, par })),
    players: scoreEntrants(r).map((p, i) => ({
      id: p.id,
      displayNameSnapshot: p.name,
      status: 'ACTIVE',
      startOrder: i,
    })),
    teams: teams.map((t) => ({ id: 't' + t, name: 'Team ' + t, displayOrder: t })),
    teamMembers: scoreEntrants(r).map((p) => ({ teamId: 't' + p.team, roundPlayerId: p.id })),
    scores: scoreEntrants(r).flatMap((p) =>
      r.scores[p.id].flatMap((grossScore, i) =>
        grossScore == null ? [] : [{ roundPlayerId: p.id, holeId: 'h' + i, grossScore }],
      ),
    ),
    round: { id: r.id },
    tees: [],
    teeHoles: [],
  };
}
export function selections(r) {
  const saturday = {
    ...TWO_LOW_BALLS_CONFIG,
    segments: r.pars.length === 9 ? ['FRONT'] : ['FRONT', 'BACK'],
  };
  const configs = {
    stroke: { module: strokePlayModule, config: DEFAULT_STROKE_PLAY_CONFIG },
    scramble: { module: strokePlayModule, config: DEFAULT_STROKE_PLAY_CONFIG },
    stableford: { module: modifiedStablefordModule, config: DEFAULT_MODIFIED_STABLEFORD_CONFIG },
    traditional: {
      module: modifiedStablefordModule,
      config: { ...DEFAULT_MODIFIED_STABLEFORD_CONFIG, points: TRADITIONAL_POINTS },
    },
    one: { module: bestBallModule, config: DEFAULT_BEST_BALL_CONFIG },
    two: { module: bestBallModule, config: { ...DEFAULT_BEST_BALL_CONFIG, ballsCounted: 2 } },
    saturday: { module: bestBallModule, config: saturday },
  };
  return r.games.map((key) => ({ key, ...configs[key] }));
}
export function calculate(r) {
  const ctx = roundContext(r);
  return selections(r).map(({ key, module, config }) => ({
    key,
    label: GAME_LABELS[key],
    ...module.calculate(ctx, config),
    completion: module.validateCompletion(ctx, config),
  }));
}
export function totalScores(r, p) {
  const row = r.scores[p.id];
  return row.reduce(
    (acc, s, i) => {
      if (s !== null) {
        acc.strokes += s;
        acc.par += r.pars[i];
        acc.holes++;
        acc.points += pointsFor(s, r.pars[i], DEFAULT_MODIFIED_STABLEFORD_CONFIG.points);
        if (s < r.pars[i]) acc.birdies++;
      }
      return acc;
    },
    { strokes: 0, par: 0, holes: 0, points: 0, birdies: 0 },
  );
}
export function updateScore(r, id, hole, score) {
  if (r.finishedAt) throw Error('Reopen this round before changing scores.');
  if (
    !scoreEntrants(r).some((p) => p.id === id) ||
    !Number.isInteger(hole) ||
    hole < 0 ||
    hole >= r.pars.length ||
    (score !== null && (!Number.isInteger(score) || score < 1 || score > 30))
  )
    throw Error('Invalid score.');
  const scores = { ...r.scores, [id]: r.scores[id].map((s, i) => (i === hole ? score : s)) };
  return { ...r, scores };
}
export function missing(r) {
  return scoreEntrants(r).flatMap((p) =>
    r.scores[p.id].flatMap((s, i) => (s === null ? [{ id: p.id, name: p.name, hole: i }] : [])),
  );
}
export function finish(r) {
  if (missing(r).length) throw Error('Finish entering all scores first.');
  return { ...r, finishedAt: new Date().toISOString() };
}
export function validateState(s) {
  if (!s || s.version !== 1 || !Array.isArray(s.history) || s.history.length > 100)
    throw Error('Not a Fairway Faction beta backup.');
  if (s.active) validateRound(s.active);
  s.history.forEach((r) => {
    validateRound(r);
    if (!r.finishedAt || missing(r).length) throw Error('Invalid completed round.');
  });
  return s;
}
export const fmtPar = (n) => (n === 0 ? 'E' : n > 0 ? '+' + n : String(n));
export function scoreCsv(r) {
  const cell = (x) => {
    let s = String(x ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  if (isScramble(r)) {
    return [
      ['Team', 'Golfers', ...r.pars.map((_, i) => 'Hole ' + (i + 1)), 'Gross', 'To par'],
      ['Par', '', ...r.pars, r.pars.reduce((a, b) => a + b, 0), ''],
      ...scoreEntrants(r).map((p) => {
        const t = totalScores(r, p);
        return [
          p.name,
          p.members.join('; '),
          ...r.scores[p.id],
          t.holes ? t.strokes : '',
          t.holes ? fmtPar(t.strokes - t.par) : '',
        ];
      }),
    ]
      .map((row) => row.map(cell).join(','))
      .join('\r\n');
  }
  return [
    [
      'Player',
      'Team',
      ...r.pars.map((_, i) => 'Hole ' + (i + 1)),
      'Gross',
      'To par',
      'Modified points',
    ],
    ['Par', '', ...r.pars, r.pars.reduce((a, b) => a + b, 0), '', ''],
    ...r.players.map((p) => {
      const t = totalScores(r, p);
      return [
        p.name,
        'Team ' + p.team,
        ...r.scores[p.id],
        t.holes ? t.strokes : '',
        t.holes ? fmtPar(t.strokes - t.par) : '',
        t.holes ? t.points : '',
      ];
    }),
  ]
    .map((row) => row.map(cell).join(','))
    .join('\r\n');
}
