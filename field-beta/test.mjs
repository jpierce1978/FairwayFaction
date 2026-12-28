import assert from 'node:assert/strict';
import {
  SURREY,
  MOORE,
  MOORE_NAME,
  assignTeams,
  createRound,
  calculate,
  updateScore,
  finish,
  missing,
  scoreCsv,
  validateState,
  EMPTY_STATE,
} from './preview/model.js';
const names = ['A1', 'A2', 'B1', 'B2'];
let r = createRound({
  course: 'Surrey Hills Golf Club',
  pars: SURREY,
  players: assignTeams(names, 2),
  games: ['stroke', 'stableford', 'saturday'],
});
assert.equal(
  SURREY.reduce((a, b) => a + b, 0),
  71,
);
assert.equal(missing(r).length, 72);
assert.equal(calculate(r)[2].state.competitions.length, 4);
assert.equal(calculate(r)[2].state.competitions[0].winnerId, null);
const [a, b, c, d] = r.players;
for (let i = 0; i < 18; i++)
  for (const player of r.players) {
    const offset = player.id === a.id ? -1 : player.id === b.id ? 1 : player.id === c.id ? 0 : 2;
    r = updateScore(r, player.id, i, r.pars[i] + offset);
  }
assert.equal(missing(r).length, 0);
let scored = calculate(r);
assert.equal(scored[0].state.competitions[0].winnerId, a.id);
assert.equal(scored[1].state.competitions[0].winnerId, a.id);
assert.equal(scored[2].state.competitions.length, 4);
assert(scored[2].state.competitions.every((c) => c.winnerId === 't1'));
assert.equal(scored[2].state.competitions[0].standings[0].total, 27);
assert.equal(scored[2].state.competitions[2].standings[0].total, 26);
const done = finish(r);
assert.throws(() => updateScore(done, a.id, 0, 3));
assert.equal(validateState({ ...EMPTY_STATE(), history: [done] }).history.length, 1);
assert(scoreCsv(r).includes('A1'));
r = updateScore(r, a.id, 0, null);
assert.equal(missing(r).length, 1);
assert.throws(() => finish(r));
assert(!calculate(r)[2].state.competitions[0].complete);
let tie = createRound({
  course: 'Test',
  pars: SURREY,
  players: assignTeams(names, 2),
  games: ['stroke', 'saturday'],
});
for (let h = 0; h < 18; h++)
  for (let p of tie.players) tie = updateScore(tie, p.id, h, tie.pars[h]);
assert(calculate(tie)[1].state.competitions.every((c) => c.unresolvedTie.length === 2));
tie = updateScore(tie, tie.players[0].id, 0, 5);
tie = updateScore(tie, tie.players[0].id, 8, 3);
assert.equal(calculate(tie)[1].state.competitions[0].wonOnLastHoles, null); // lowest ball now below par overall
const solo = createRound({
  course: 'Solo',
  pars: SURREY.slice(0, 9),
  players: assignTeams(['Solo'], 1),
  games: ['stroke'],
});
assert.equal(missing(solo).length, 9);
assert.throws(() =>
  createRound({
    course: 'Invalid',
    pars: SURREY,
    players: assignTeams(['A', 'B'], 2),
    games: ['stroke', 'saturday'],
  }),
);
console.log('All field-beta model checks passed');

// Scramble stores one score per team, not per golfer.
const { isScramble, scoreEntrants, scrambleTeamCount, validateScrambleTeams } =
  await import('./preview/model.js');
for (const size of [2, 3, 4, 5]) {
  const golfers = Array.from({ length: 20 * size }, (_, i) => 'Golfer ' + (i + 1));
  assert.equal(scrambleTeamCount(golfers.length, size), 20);
  let round = createRound({
    course: 'Scramble test',
    pars: SURREY,
    players: assignTeams(golfers, 20),
    games: [],
    format: 'scramble',
  });
  assert(isScramble(round));
  assert.equal(round.players.length, 20 * size);
  assert.equal(scoreEntrants(round).length, 20);
  assert.equal(Object.keys(round.scores).length, 20);
  assert.equal(missing(round).length, 360);
  assert.throws(() => updateScore(round, round.players[0].id, 0, 4));
  for (let hole = 0; hole < 18; hole++)
    for (const team of scoreEntrants(round))
      round = updateScore(
        round,
        team.id,
        hole,
        SURREY[hole] + (team.team === 1 ? -1 : team.team === 20 ? 1 : 0),
      );
  assert.equal(missing(round).length, 0);
  const result = calculate(round)[0];
  assert.equal(result.key, 'scramble');
  assert.equal(result.state.competitions[0].winnerId, 'scramble-team-1');
  assert.equal(result.state.competitions[0].standings[0].total, 53);
  const csv = scoreCsv(round);
  assert(csv.includes('Golfer 1; Golfer 2'));
  assert.equal(csv.split('\r\n').length, 22);
  const closed = finish(round);
  validateState({ ...EMPTY_STATE(), history: [closed] });
  assert.throws(() => updateScore(closed, 'scramble-team-1', 0, 5));
}
for (let n = 2; n <= 100; n++)
  for (const size of [2, 3, 4, 5]) {
    const count = scrambleTeamCount(n, size),
      names = Array.from({ length: n }, (_, i) => 'G' + i);
    assert(count <= 20);
    validateScrambleTeams(assignTeams(names, count));
  }
assert.throws(() =>
  createRound({
    course: 'Invalid',
    pars: SURREY,
    players: assignTeams(['A', 'B', 'C'], 2),
    games: [],
    format: 'scramble',
  }),
);
assert.throws(() =>
  createRound({
    course: 'Invalid',
    pars: SURREY,
    players: assignTeams(['A', 'B', 'C', 'D', 'E', 'F'], 1),
    games: [],
    format: 'scramble',
  }),
);
let teams = createRound({
  course: 'Tie test',
  pars: SURREY.slice(0, 9),
  players: assignTeams(['A', 'B', 'C', 'D'], 2),
  games: [],
  format: 'scramble',
});
for (let h = 0; h < 9; h++)
  for (const team of scoreEntrants(teams)) teams = updateScore(teams, team.id, h, teams.pars[h]);
assert.equal(calculate(teams)[0].state.competitions[0].unresolvedTie.length, 2);
assert.equal(calculate(teams)[0].state.competitions[0].winnerId, null);
assert.equal(validateState({ ...EMPTY_STATE(), history: [finish(teams)] }).history.length, 1);
console.log(
  'Scramble model checks passed: 2–5 players, 20 teams, 100 golfers, 396 balancing cases, one team score, exports, missing scores and ties.',
);

// Official Moore course tour — both nines are par 36.
assert.deepEqual(MOORE, [5, 3, 4, 3, 4, 4, 4, 5, 4, 5, 4, 3, 4, 3, 4, 5, 4, 4]);
assert.equal(MOORE.slice(0, 9).reduce((a, b) => a + b, 0), 36);
assert.equal(MOORE.slice(9).reduce((a, b) => a + b, 0), 36);
let moore = createRound({
  course: MOORE_NAME,
  pars: MOORE,
  players: assignTeams(['A', 'B'], 1),
  games: ['stroke', 'stableford'],
});
for (let h = 0; h < 18; h++) {
  for (const player of moore.players) moore = updateScore(moore, player.id, h, MOORE[h]);
}
assert.equal(calculate(moore)[0].state.competitions[0].standings[0].total, 72);
assert.equal(finish(moore).course, MOORE_NAME);
console.log('Moore scorecard, 36/36 nines, 72-stroke round and finalization passed.');
