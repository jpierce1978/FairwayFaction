import {
  SURREY,
  MOORE,
  MOORE_NAME,
  GAME_LABELS,
  EMPTY_STATE,
  STORAGE_KEY,
  assignTeams,
  isScramble,
  scoreEntrants,
  scrambleTeamCount,
  validateScrambleTeams,
  createRound,
  validateState,
  calculate,
  totalScores,
  updateScore,
  missing,
  finish,
  fmtPar,
  scoreCsv,
} from './model.js';
import { GAME_GUIDES } from './engine/src/games/catalog/gameGuides.js';
const app = document.querySelector('#app'),
  nav = document.querySelector('#nav'),
  toastNode = document.querySelector('#toast');
const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const option = (value, label, selected) =>
  '<option value="' +
  esc(value) +
  '"' +
  (selected ? ' selected' : '') +
  '>' +
  esc(label) +
  '</option>';
const btn = (action, label, cls = '', attrs = '') =>
  '<button data-action="' + action + '" class="' + cls + '" ' + attrs + '>' + label + '</button>';
const card = (content, cls = '') => '<section class="card ' + cls + '">' + content + '</section>';
let state = EMPTY_STATE(),
  screen = 'home',
  filter = 'all',
  undo = null,
  detail = null,
  extra = null,
  setup = null,
  readError = null,
  timer;
try {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) state = validateState(JSON.parse(raw));
  const test = STORAGE_KEY + '-probe';
  localStorage.setItem(test, 'ok');
  localStorage.removeItem(test);
} catch (e) {
  readError =
    'Cannot read or save local storage. Use a normal Safari or Chrome tab, not a private or restricted view. Do not enter scores until storage works.';
}
if (state.active) screen = 'score';
function notify(text) {
  toastNode.textContent = text;
  toastNode.classList.add('visible');
  clearTimeout(timer);
  timer = setTimeout(() => toastNode.classList.remove('visible'), 3500);
}
function persist(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    state = next;
    return true;
  } catch (e) {
    notify('NOT SAVED — storage unavailable. Keep a paper scorecard.');
    return false;
  }
}
function saveRound(r) {
  return persist({ ...state, active: r });
}
function beginSetup(repeat, format = 'individual') {
  const r = repeat ? state.history[0] : null;
  const scramble = r ? isScramble(r) : format === 'scramble';
  setup = {
    course: r?.course ?? 'Surrey Hills Golf Club',
    pars: r ? [...r.pars] : [...SURREY],
    names: r ? r.players.map((p) => p.name).join('\n') : '',
    count: r ? Math.max(...r.players.map((p) => p.team)) : 2,
    countOverride: '',
    size:
      r && scramble
        ? Math.max(
            2,
            Math.min(5, Math.round(r.players.length / new Set(r.players.map((p) => p.team)).size)),
          )
        : 4,
    players: r ? r.players.map((p) => ({ ...p })) : null,
    games: r && !scramble ? [...r.games] : ['stroke', 'stableford', 'saturday'],
    format: scramble ? 'scramble' : 'individual',
  };
  screen = 'setup';
  render();
}
function navRender() {
  const tabs = state.active
    ? [
        ['score', '●', 'Score'],
        ['results', '▤', 'Games'],
        ['round', '☰', 'Round'],
        ['library', '◇', 'Library'],
      ]
    : [
        ['home', '⌂', 'Home'],
        ['library', '◇', 'Games'],
        ['history', '▤', 'History'],
        ['stats', '◉', 'Stats'],
      ];
  nav.innerHTML = tabs
    .map(([s, i, l]) =>
      btn(
        'tab',
        '<span aria-hidden="true">' + i + '</span>' + l,
        '',
        'data-tab="' + s + '" ' + (screen === s ? 'aria-current="page"' : ''),
      ),
    )
    .join('');
}
function home() {
  return (
    '<section class="hero"><h1>Ready to play?</h1><p>One scorecard. Multiple games.</p>' +
    btn('new', 'Start a round', 'full primary') +
    '<div style="margin-top:9px">' +
    btn('scramble', 'Start a scramble', 'full') +
    '</div>' +
    (state.history.length
      ? '<div style="margin-top:9px">' + btn('repeat', 'Repeat last round', 'full') + '</div>'
      : '') +
    '</section>' +
    card(
      '<h2>Today’s field test</h2><p>Keep score for everyone from one phone. Play Stroke Play, Stableford, Team Best Ball or a team scramble with up to 20 teams.</p><div class="note">This beta is device-local. There is no live sharing between golfers. Designate one scorer, and export the scorecard when finished.</div>' +
        btn('tab', 'Explore game rules', 'full secondary', 'data-tab="library"'),
    ) +
    card(
      '<h2>Local data</h2><p class="muted">Rounds stay in this browser. Save a backup before clearing browser data.</p>' +
        btn('backup', 'Export backup', 'full secondary') +
        '<label for="restore">Restore a beta backup</label><input type="file" id="restore" accept="application/json,.json">',
    )
  );
}
function setupPage() {
  const s = setup,
    scramble = s.format === 'scramble';
  const games = [
    ['stableford', 'Modified Stableford', 'Saturday points: 8 / 6 / 4 / 2 / 0 / −2'],
    ['traditional', 'Traditional Stableford', '5 / 4 / 3 / 2 / 1 / 0'],
    ['one', 'One Best Ball', 'Lowest score per team, whole round'],
    ['two', 'Two Best Balls', 'Two lowest scores added together'],
    [
      'saturday',
      'Two Low Balls by Nine',
      'Each low ball is a separate contest on each nine. Last 6 / 3 / 1 tiebreak.',
    ],
  ];
  const format = card(
    '<h2>Play format</h2><label for="format">Scoring format</label><select id="format">' +
      option('individual', 'Individual / Best Ball', !scramble) +
      option('scramble', 'Team Scramble', scramble) +
      '</select><p class="muted">' +
      (scramble
        ? 'Everyone hits, the team selects the best shot, and you record one team score per hole.'
        : 'Record each golfer’s own strokes; compatible games are calculated from the same scores.') +
      '</p>',
  );
  const course = card(
    '<h2>Course</h2><label for="preset">Course preset</label><select id="preset">' +
      option('surrey', 'Surrey Hills · par 71', s.course === 'Surrey Hills Golf Club') +
      option('moore', 'Moore Golf & Athletic Club · par 72', s.course === MOORE_NAME) +
      option(
        'custom',
        'Custom course',
        s.course !== 'Surrey Hills Golf Club' && s.course !== MOORE_NAME,
      ) +
      '</select><label for="course">Course name</label><input id="course" maxlength="100" value="' +
      esc(s.course) +
      '"><label for="holes">Holes</label><select id="holes">' +
      option(18, '18 holes', s.pars.length === 18) +
      option(9, '9 holes (front)', s.pars.length === 9) +
      '</select><details><summary>Review and edit hole pars · ' +
      s.pars.reduce((a, b) => a + b, 0) +
      '</summary><div class="pars">' +
      s.pars
        .map(
          (p, i) =>
            '<label>Hole ' +
            (i + 1) +
            '<select class="par" data-i="' +
            i +
            '">' +
            [3, 4, 5, 6].map((v) => option(v, v, p === v)).join('') +
            '</select></label>',
        )
        .join('') +
      '</div><p class="muted">Check against your printed scorecard. Surrey preset: <a href="https://thegrint.com/golf-courses/us/oklahoma/the-golf-club-at-surrey-hills/surrey-hills" target="_blank" rel="noopener">TheGrint scorecard</a>. Moore preset: <a href="https://www.mooregolfac.com/golf" target="_blank" rel="noopener">official course tour</a>.</p></details>',
  );
  const controls = scramble
    ? '<label for="size">Target players per team</label><select id="size">' +
      [2, 3, 4, 5].map((n) => option(n, n + ' players', s.size === n)).join('') +
      '</select><label for="count">Number of teams (optional)</label><input id="count" type="number" min="1" max="20" placeholder="Automatic · up to 20" value="' +
      esc(s.countOverride ?? '') +
      '"><p class="muted">Up to 20 teams, 100 golfers. Uneven rosters are balanced into teams of 2–5. Enter a team count to override automatic grouping.</p>'
    : '<label for="count">Number of teams</label><input id="count" type="number" min="1" max="40" value="' +
      s.count +
      '">';
  const summary = s.players
    ? '<div class="teamlist" style="margin-top:12px"><p class="muted">' +
      s.players.length +
      ' golfers · ' +
      s.count +
      ' teams: ' +
      Array.from(
        { length: s.count },
        (_, i) => 'T' + (i + 1) + ' (' + s.players.filter((p) => p.team === i + 1).length + ')',
      ).join(' · ') +
      '</p>' +
      s.players
        .map(
          (p, i) =>
            '<div class="teamrow"><strong>' +
            esc(p.name) +
            '</strong><select aria-label="Team for ' +
            esc(p.name) +
            '" class="teamselect" data-i="' +
            i +
            '">' +
            Array.from({ length: s.count }, (_, t) =>
              option(t + 1, 'Team ' + (t + 1), p.team === t + 1),
            ).join('') +
            '</select></div>',
        )
        .join('') +
      '</div>'
    : '<p class="muted">Arrange automatically, then adjust the teams manually if desired.</p>';
  const teams = card(
    '<h2>Players & teams</h2><label for="names">Player names (one per line)</label><textarea id="names" placeholder="JP&#10;Paul&#10;Leah&#10;Enrique">' +
      esc(s.names) +
      '</textarea>' +
      controls +
      btn('assign', 'Arrange teams', 'full secondary') +
      summary,
  );
  const gameCard = scramble
    ? card(
        '<h2>Scoring</h2><p><strong>Gross Team Scramble</strong></p><p class="muted">Lowest overall team stroke total wins. Tied teams share the lead; no automatic tiebreak or payout. Individual statistics are not affected.</p>',
      )
    : card(
        '<h2>Games</h2><p class="muted">Stroke Play is always calculated. Gross scoring only.</p><label class="check"><input type="checkbox" checked disabled> Stroke Play</label>' +
          games
            .map(
              ([id, name, d]) =>
                '<label class="check"><input type="checkbox" class="game" value="' +
                id +
                '" ' +
                (s.games.includes(id) ? 'checked' : '') +
                '><span>' +
                name +
                '<small class="muted" style="display:block;font-weight:400">' +
                d +
                '</small></span></label>',
            )
            .join(''),
      );
  return (
    '<div class="flex between"><h1>Start round</h1>' +
    btn('tab', 'Cancel', 'smallbutton', 'data-tab="home"') +
    '</div>' +
    format +
    course +
    teams +
    gameCard +
    '<p id="setup-error" class="error" role="alert"></p>' +
    btn('start', 'Start scoring', 'full primary', readError ? 'disabled' : '')
  );
}
function visiblePlayers(r) {
  const entrants = scoreEntrants(r);
  return filter === 'all' ? entrants : entrants.filter((p) => p.team === Number(filter));
}
function score() {
  const r = state.active,
    h = r.hole,
    par = r.pars[h],
    needed = missing(r).length,
    total = scoreEntrants(r).length * r.pars.length,
    visible = visiblePlayers(r);
  const done = (i) => scoreEntrants(r).every((p) => r.scores[p.id][i] !== null);
  const selectedDone = visible.every((p) => r.scores[p.id][h] !== null);
  return (
    '<div class="flex between"><div><h2 style="margin:0">' +
    esc(r.course) +
    '</h2><span class="muted">' +
    r.players.length +
    ' players · ' +
    (isScramble(r) ? scoreEntrants(r).length + ' teams · Scramble · ' : '') +
    r.pars.length +
    ' holes</span></div>' +
    btn('tab', 'Round', 'smallbutton secondary', 'data-tab="round"') +
    '</div><section class="card" style="margin-top:12px"><div class="hole">' +
    btn('prev', '‹', '', 'aria-label="Previous hole" ' + (h === 0 ? 'disabled' : '')) +
    '<div><h1>HOLE ' +
    (h + 1) +
    '</h1><span class="pill">PAR ' +
    par +
    '</span></div>' +
    btn('next', '›', '', 'aria-label="Next hole" ' + (h === r.pars.length - 1 ? 'disabled' : '')) +
    '</div><div class="progress"><div style="width:' +
    ((total - needed) / total) * 100 +
    '%"></div></div><p class="muted" style="margin:6px 0 0">' +
    (total - needed) +
    ' of ' +
    total +
    ' scores saved · ' +
    r.pars.filter((_, i) => done(i)).length +
    ' holes complete</p><div class="holegrid">' +
    r.pars
      .map((_, i) =>
        btn(
          'hole',
          String(i + 1),
          (done(i) ? 'done ' : '') + (i === h ? 'current' : ''),
          'data-hole="' + i + '" aria-label="Hole ' + (i + 1) + '"',
        ),
      )
      .join('') +
    '</div><div class="flex"><select aria-label="' +
    (isScramble(r) ? 'Teams to score' : 'Players to score') +
    '" id="filter">' +
    option('all', isScramble(r) ? 'All teams' : 'All players', filter === 'all') +
    [...new Set(r.players.map((p) => p.team))]
      .sort((a, b) => a - b)
      .map((t) => option(t, 'Team ' + t, filter === String(t)))
      .join('') +
    '</select>' +
    btn('undo', 'Undo', 'smallbutton secondary', undo ? '' : 'disabled') +
    '</div></section>' +
    visible
      .map((p) => {
        const n = r.scores[p.id][h],
          t = totalScores(r, p);
        const choices = [par - 1, par, par + 1, par + 2];
        return (
          '<section class="playercard"><div class="flex between"><div><div class="playername">' +
          esc(p.name) +
          (isScramble(r)
            ? ' <span>' + p.members.length + ' GOLFERS</span>'
            : ' <span>TEAM ' + p.team + '</span>') +
          '</div>' +
          (isScramble(r) ? '<div class="muted">' + p.members.map(esc).join(', ') + '</div>' : '') +
          '<div class="muted">' +
          (t.holes
            ? fmtPar(t.strokes - t.par) + ' · ' + t.strokes + ' strokes · ' + t.holes + ' holes'
            : 'No scores yet') +
          '</div></div><div class="scorevalue">' +
          (n ?? '—') +
          '</div></div><div class="scorebuttons">' +
          choices
            .map((v) =>
              btn(
                'score',
                String(v),
                n === v ? 'selected' : '',
                'data-id="' +
                  esc(p.id) +
                  '" data-score="' +
                  v +
                  '" aria-label="' +
                  esc(p.name) +
                  ', ' +
                  v +
                  ' strokes" aria-pressed="' +
                  (n === v) +
                  '"',
              ),
            )
            .join('') +
          btn(
            'extra',
            n !== null && !choices.includes(n) ? String(n) : '+',
            n !== null && !choices.includes(n) ? 'selected' : '',
            'data-id="' + esc(p.id) + '" aria-label="Other score for ' + esc(p.name) + '"',
          ) +
          '</div>' +
          (extra === p.id
            ? '<div class="flex" style="margin-top:10px"><input type="number" min="1" max="30" id="other" aria-label="Other strokes" value="' +
              (n ?? par) +
              '">' +
              btn('saveextra', 'Save', 'primary', 'data-id="' + esc(p.id) + '"') +
              btn('clear', 'Clear', 'danger', 'data-id="' + esc(p.id) + '"') +
              '</div>'
            : '') +
          '</section>'
        );
      })
      .join('') +
    '<div style="margin:12px 0">' +
    (selectedDone
      ? '<span class="pill">' + (done(h) ? 'Hole complete' : 'Selected team complete') + '</span>'
      : '<span class="muted">' +
        (isScramble(r)
          ? 'Enter one total team score per hole, including penalties.'
          : 'Tap actual strokes, including penalties.') +
        '</span>') +
    '</div>' +
    btn(
      h === r.pars.length - 1 ? 'finishcheck' : 'next',
      h === r.pars.length - 1 ? 'Review round' : 'Next hole →',
      'full primary',
    ) +
    '<p class="muted" style="text-align:center;margin-top:12px">Saved on this device after every score.</p>'
  );
}
function competitions(r) {
  return calculate(r)
    .map((game) =>
      card(
        '<h2>' +
          esc(game.label) +
          '</h2>' +
          game.state.competitions
            .map((c) => {
              const points = game.key === 'stableford' || game.key === 'traditional';
              const w = c.standings.find((s) => s.entrantId === c.winnerId);
              const tied = c.standings.filter((s) => c.unresolvedTie.includes(s.entrantId));
              return (
                '<div style="margin:12px 0"><h3>' +
                esc(c.label) +
                '</h3>' +
                (w
                  ? '<div class="winner">Winner: ' +
                    esc(w.name) +
                    (c.wonOnLastHoles ? ' · last ' + c.wonOnLastHoles : '') +
                    '</div>'
                  : tied.length
                    ? '<div class="note">Tie: ' +
                      tied.map((s) => esc(s.name)).join(', ') +
                      ' · no winner assigned</div>'
                    : '') +
                '<table><thead><tr><th>Player / team</th><th>Holes</th><th>' +
                (points ? 'Points' : 'Strokes') +
                '</th>' +
                (points ? '' : '<th>To par</th>') +
                '</tr></thead><tbody>' +
                c.standings
                  .map(
                    (s) =>
                      '<tr><td>' +
                      esc(s.name) +
                      '</td><td>' +
                      s.holesPlayed +
                      '/' +
                      c.holeCount +
                      '</td><td>' +
                      (s.holesPlayed ? s.total : '—') +
                      '</td>' +
                      (points
                        ? ''
                        : '<td>' + (s.holesPlayed ? fmtPar(s.rankValue) : '—') + '</td>') +
                      '</tr>',
                  )
                  .join('') +
                '</tbody></table></div>'
              );
            })
            .join(''),
      ),
    )
    .join('');
}
function results(r = state.active) {
  return (
    '<h1>' +
    (r.finishedAt ? 'Round results' : 'Game standings') +
    '</h1><p class="muted">' +
    esc(r.course) +
    ' · gross scores</p>' +
    (!r.finishedAt
      ? '<p class="note">Live standings are provisional when players or teams have different numbers of completed holes. Winners are only assigned when a competition is complete.</p>'
      : '') +
    competitions(r) +
    btn('csv', 'Export CSV', 'full secondary', 'data-round="' + esc(r.id) + '"') +
    (r.finishedAt
      ? '<p class="muted">Ties that survive the configured countback stay unresolved. No cash settlement is calculated in this beta.</p>'
      : '')
  );
}
function roundPage() {
  const r = state.active,
    absent = missing(r);
  return (
    '<h1>Round details</h1>' +
    card(
      '<h2>' +
        esc(r.course) +
        '</h2><p>' +
        r.players.length +
        ' players · ' +
        (isScramble(r) ? scoreEntrants(r).length + ' teams · Scramble · ' : '') +
        r.pars.length +
        ' holes · ' +
        r.pars.reduce((a, b) => a + b, 0) +
        ' par</p><p class="muted">' +
        r.games.map((g) => GAME_LABELS[g]).join(' · ') +
        '</p>' +
        btn('tab', 'Return to scorecard', 'full primary', 'data-tab="score"'),
    ) +
    card(
      '<h2>Scorecard</h2><div class="scroll"><table><thead><tr><th>' +
        (isScramble(r) ? 'Team' : 'Player') +
        '</th>' +
        r.pars.map((_, i) => '<th>' + (i + 1) + '</th>').join('') +
        '<th>Total</th></tr></thead><tbody><tr><th>Par</th>' +
        r.pars.map((p) => '<td>' + p + '</td>').join('') +
        '<td>' +
        r.pars.reduce((a, b) => a + b, 0) +
        '</td></tr>' +
        scoreEntrants(r)
          .map(
            (p) =>
              '<tr><th>' +
              esc(p.name) +
              (isScramble(r)
                ? '<small class="muted" style="display:block">' +
                  p.members.map(esc).join(', ') +
                  '</small>'
                : '') +
              '</th>' +
              r.scores[p.id].map((s) => '<td>' + (s ?? '—') + '</td>').join('') +
              '<td>' +
              totalScores(r, p).strokes +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table></div>',
    ) +
    card(
      '<h2>Finish round</h2>' +
        (absent.length
          ? '<p>' +
            absent.length +
            ' scores missing.</p>' +
            btn('missing', 'Go to next missing score', 'full secondary')
          : '<p>All scores entered. Review the game standings before completing.</p>') +
        btn('finishcheck', 'Review & finish', 'full primary'),
    ) +
    card(
      '<h2>Backup</h2>' +
        btn('csv', 'Export scorecard CSV', 'full secondary', 'data-round="' + esc(r.id) + '"') +
        '<div style="margin-top:8px">' +
        btn('backup', 'Export full round backup', 'full secondary') +
        '</div><details><summary>Discard this test round</summary><p>Discarding removes the active round from this device. Export a backup first.</p>' +
        btn('discard', 'Discard round', 'full danger') +
        '</details>',
    )
  );
}
function finishCheck() {
  const r = state.active,
    absent = missing(r);
  const ties = calculate(r).flatMap((g) =>
    g.state.competitions
      .filter((c) => c.unresolvedTie.length)
      .map((c) => g.label + ' · ' + c.label),
  );
  return (
    '<h1>Round check</h1>' +
    card(
      absent.length
        ? '<h2>' +
            absent.length +
            ' scores still missing</h2>' +
            absent
              .slice(0, 30)
              .map((a) => '<p>' + esc(a.name) + ' · Hole ' + (a.hole + 1) + '</p>')
              .join('') +
            btn('missing', 'Go to missing score', 'full primary')
        : '<h2>All scores recorded</h2><p>Your scorecard is complete.</p>' +
            (ties.length
              ? '<p class="note">The following ties will remain unresolved: ' +
                ties.map(esc).join('; ') +
                '. No payouts are calculated.</p>'
              : '') +
            btn('finish', 'Save completed round', 'full primary'),
    ) +
    btn('tab', 'Back to round', 'full secondary', 'data-tab="round"') +
    competitions(r)
  );
}
function history() {
  return (
    '<h1>Round history</h1>' +
    (!state.history.length
      ? card('<p>No completed rounds yet.</p>' + btn('new', 'Start a round', 'full primary'))
      : state.history
          .map((r) =>
            card(
              '<h2>' +
                esc(r.course) +
                '</h2><p class="muted">' +
                new Date(r.startedAt).toLocaleDateString() +
                ' · ' +
                r.players.length +
                ' players · ' +
                (isScramble(r) ? scoreEntrants(r).length + ' teams · Scramble · ' : '') +
                r.pars.length +
                ' holes</p>' +
                btn('view', 'View results', 'full secondary', 'data-round="' + esc(r.id) + '"'),
            ),
          )
          .join(''))
  );
}
function stats() {
  const people = new Map();
  for (const r of state.history.filter((r) => !isScramble(r)))
    for (const p of r.players) {
      const t = totalScores(r, p);
      const name = p.name.trim().toLowerCase();
      const s = people.get(name) ?? {
        name: p.name,
        rounds: 0,
        strokes: 0,
        holes: 0,
        toPar: 0,
        birdies: 0,
      };
      s.rounds++;
      s.strokes += t.strokes;
      s.holes += t.holes;
      s.toPar += t.strokes - t.par;
      s.birdies += t.birdies;
      people.set(name, s);
    }
  return (
    '<h1>Golfer statistics</h1><p class="muted">Completed individual rounds on this device; golfers matched by name. Scramble team scores do not affect personal averages.</p>' +
    card(
      people.size
        ? '<div class="scroll"><table><thead><tr><th>Golfer</th><th>Rounds</th><th>Avg/18*</th><th>To par</th><th>Birdie+</th></tr></thead><tbody>' +
            [...people.values()]
              .sort((a, b) => a.strokes / a.holes - b.strokes / b.holes)
              .map(
                (s) =>
                  '<tr><td>' +
                  esc(s.name) +
                  '</td><td>' +
                  s.rounds +
                  '</td><td>' +
                  ((s.strokes / s.holes) * 18).toFixed(1) +
                  '</td><td>' +
                  fmtPar(s.toPar) +
                  '</td><td>' +
                  s.birdies +
                  '</td></tr>',
              )
              .join('') +
            '</tbody></table></div><p class="muted">*Normalized by holes played, not a handicap.</p>'
        : '<p>Finish your first round to see statistics.</p>',
    )
  );
}
function library(query = '') {
  const guides = GAME_GUIDES.filter((g) =>
    (g.title + ' ' + g.shortDescription).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    '<h1>Games library</h1><p class="muted">Learn the rules. Stroke Play, Stableford, Team Best Ball and Team Scramble are playable here.</p><input id="search" type="search" placeholder="Find a game" aria-label="Search games" value="' +
    esc(query) +
    '"><div id="guides" style="margin-top:12px">' +
    guideList(guides) +
    '</div>'
  );
}
function guideList(guides) {
  return guides.length
    ? guides
        .map((g) =>
          card(
            '<details><summary>' +
              esc(g.title) +
              ' <small>' +
              esc(g.shortDescription) +
              '</small></summary><p>' +
              esc(g.summary) +
              '</p><h3>Setup</h3><ul>' +
              g.setup.map((x) => '<li>' + esc(x) + '</li>').join('') +
              '</ul><h3>How to play</h3><ol>' +
              g.howToPlay.map((x) => '<li>' + esc(x) + '</li>').join('') +
              '</ol><h3>Scoring</h3><p>' +
              esc(g.scoring) +
              '</p><h3>Winning</h3><p>' +
              esc(g.winning) +
              '</p><p><strong>Example:</strong> ' +
              esc(g.example) +
              '</p>' +
              (g.caveat ? '<p class="note">' + esc(g.caveat) + '</p>' : '') +
              '</details>',
            'gamecard',
          ),
        )
        .join('')
    : '<p>No matching games.</p>';
}
function render() {
  navRender();
  let out;
  if (readError) out = '<p class="note">' + esc(readError) + '</p>';
  else out = '';
  switch (screen) {
    case 'setup':
      out += setupPage();
      break;
    case 'score':
      out += state.active ? score() : home();
      break;
    case 'results':
      out += state.active ? results() : home();
      break;
    case 'round':
      out += state.active ? roundPage() : home();
      break;
    case 'finish':
      out += finishCheck();
      break;
    case 'history':
      out += history();
      break;
    case 'stats':
      out += stats();
      break;
    case 'detail': {
      const r = state.history.find((r) => r.id === detail);
      out += r
        ? btn('tab', '‹ History', 'smallbutton', 'data-tab="history"') +
          results(r) +
          (!state.active
            ? '<div style="margin-top:12px">' +
              btn(
                'reopen',
                'Reopen to correct',
                'full secondary',
                'data-round="' + esc(r.id) + '"',
              ) +
              '</div>'
            : '')
        : history();
      break;
    }
    case 'library':
      out += library();
      break;
    default:
      out += home();
  }
  app.innerHTML = out;
  connection();
}
function connection() {
  document.querySelector('#connection').textContent = navigator.onLine
    ? '● Local scoring'
    : '● Offline';
}
function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 2000);
}
function setupFields() {
  setup.course = document.querySelector('#course').value;
  setup.names = document.querySelector('#names').value;
  const count = document.querySelector('#count').value;
  if (setup.format === 'scramble') {
    setup.countOverride = count === '' ? '' : Number(count);
    setup.size = Number(document.querySelector('#size').value);
  } else {
    setup.count = Number(count);
    setup.games = [
      'stroke',
      ...Array.from(document.querySelectorAll('.game:checked'), (e) => e.value),
    ];
  }
  setup.pars = Array.from(document.querySelectorAll('.par'), (e) => Number(e.value));
}
function arrange() {
  setupFields();
  const names = setup.names
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const scramble = setup.format === 'scramble';
  if (
    names.length < (scramble ? 2 : 1) ||
    names.length > (scramble ? 100 : 40) ||
    new Set(names.map((n) => n.toLowerCase())).size !== names.length ||
    names.some((n) => n.length > 60)
  )
    throw Error(
      scramble ? 'Enter 2–100 distinct golfer names.' : 'Enter 1–40 distinct golfer names.',
    );
  if (scramble) {
    setup.count =
      setup.countOverride === ''
        ? scrambleTeamCount(names.length, setup.size)
        : setup.countOverride;
    if (
      !Number.isInteger(setup.count) ||
      setup.count < 1 ||
      setup.count > 20 ||
      names.length < setup.count * 2 ||
      names.length > setup.count * 5
    )
      throw Error('Choose 1–20 teams, each with 2–5 golfers.');
  } else if (!Number.isInteger(setup.count) || setup.count < 1 || setup.count > names.length)
    throw Error('Choose a team count no larger than the player count.');
  setup.players = assignTeams(names, setup.count);
}
function updateHole(h) {
  const r = state.active;
  if (h >= 0 && h < r.pars.length && saveRound({ ...r, hole: h })) {
    extra = null;
    render();
    window.scrollTo(0, 0);
  }
}
function doScore(id, val) {
  const r = state.active;
  const previous = r.scores[id][r.hole];
  if (previous === val) {
    extra = null;
    render();
    return;
  }
  if (saveRound(updateScore(r, id, r.hole, val))) {
    undo = { round: r.id, id, hole: r.hole, score: previous };
    extra = null;
    render();
    notify(val === null ? 'Score cleared' : 'Saved ' + val);
  }
}
app.addEventListener('input', (e) => {
  if (e.target.id === 'search') {
    const q = e.target.value.toLowerCase();
    document.querySelector('#guides').innerHTML = guideList(
      GAME_GUIDES.filter((g) => (g.title + ' ' + g.shortDescription).toLowerCase().includes(q)),
    );
  }
  if (screen === 'setup' && ['names', 'count', 'size'].includes(e.target.id)) {
    if (setup.players) {
      setup.players = null;
      document.querySelector('.teamlist')?.remove();
    }
  }
});
app.addEventListener('change', async (e) => {
  try {
    const el = e.target;
    if (el.id === 'format') {
      setupFields();
      setup.format = el.value;
      setup.players = null;
      setup.count = 2;
      setup.countOverride = '';
      render();
    }
    if (el.id === 'size') {
      setup.players = null;
      document.querySelector('.teamlist')?.remove();
    }
    if (el.id === 'filter') {
      filter = el.value;
      extra = null;
      render();
    }
    if (el.id === 'preset') {
      setupFields();
      if (el.value === 'surrey') {
        setup.course = 'Surrey Hills Golf Club';
        setup.pars = SURREY.slice(0, setup.pars.length);
      } else if (el.value === 'moore') {
        setup.course = MOORE_NAME;
        setup.pars = MOORE.slice(0, setup.pars.length);
      } else {
        setup.course = '';
        setup.pars = Array(setup.pars.length).fill(4);
      }
      render();
    }
    if (el.id === 'holes') {
      const n = Number(el.value);
      setupFields();
      setup.pars = Array.from(
        { length: n },
        (_, i) =>
          setup.pars[i] ??
          (setup.course === 'Surrey Hills Golf Club' ? SURREY[i] : setup.course === MOORE_NAME ? MOORE[i] : 4),
      );
      render();
    }
    if (el.classList.contains('teamselect')) {
      setup.players[Number(el.dataset.i)].team = Number(el.value);
      const summary = document.querySelector('.teamlist > p');
      if (summary)
        summary.textContent =
          setup.players.length +
          ' golfers · ' +
          setup.count +
          ' teams: ' +
          Array.from(
            { length: setup.count },
            (_, i) =>
              'T' + (i + 1) + ' (' + setup.players.filter((p) => p.team === i + 1).length + ')',
          ).join(' · ');
    }
    if (el.id === 'restore' && el.files?.[0]) {
      if (el.files[0].size > 5e6) throw Error('Backup too large.');
      const data = validateState(JSON.parse(await el.files[0].text()));
      if (confirm('Replace all local beta scores with this backup?')) {
        if (persist(data)) {
          screen = state.active ? 'score' : 'home';
          filter = 'all';
          undo = null;
          render();
          notify('Backup restored');
        }
      }
    }
  } catch (err) {
    notify(err.message);
  }
});
function route(tab) {
  if (tab === 'home' && state.active) tab = 'score';
  screen = tab;
  extra = null;
  render();
  window.scrollTo(0, 0);
}
function actions(e) {
  const el = e.target.closest('button[data-action]');
  if (!el) return;
  const d = el.dataset,
    r = state.active;
  try {
    switch (d.action) {
      case 'tab':
        route(d.tab);
        break;
      case 'new':
      case 'scramble':
      case 'repeat':
        if (readError) {
          notify(readError);
          break;
        }
        beginSetup(d.action === 'repeat', d.action === 'scramble' ? 'scramble' : 'individual');
        window.scrollTo(0, 0);
        break;
      case 'assign':
        arrange();
        render();
        break;
      case 'start':
        setupFields();
        if (!setup.players) arrange();
        if (setup.format === 'scramble') {
          validateScrambleTeams(setup.players);
          if (new Set(setup.players.map((p) => p.team)).size !== setup.count)
            throw Error('Every selected team must have 2–5 golfers.');
        }
        const nr = createRound(setup);
        if (saveRound(nr)) {
          screen = 'score';
          filter = 'all';
          undo = null;
          extra = null;
          render();
          window.scrollTo(0, 0);
        }
        break;
      case 'prev':
        updateHole(r.hole - 1);
        break;
      case 'next':
        updateHole(r.hole + 1);
        break;
      case 'hole':
        updateHole(Number(d.hole));
        break;
      case 'score':
        doScore(d.id, Number(d.score));
        break;
      case 'extra':
        extra = extra === d.id ? null : d.id;
        render();
        document.querySelector('#other')?.focus();
        break;
      case 'saveextra': {
        const v = document.querySelector('#other').value;
        if (!v) throw Error('Enter 1 to 30 strokes.');
        doScore(d.id, Number(v));
        break;
      }
      case 'clear':
        doScore(d.id, null);
        break;
      case 'undo':
        if (undo?.round === r.id) {
          if (saveRound({ ...updateScore(r, undo.id, undo.hole, undo.score), hole: undo.hole })) {
            undo = null;
            filter = 'all';
            render();
            notify('Last score restored');
          }
        }
        break;
      case 'finishcheck':
        route('finish');
        break;
      case 'missing': {
        const item = missing(r)[0];
        if (item) {
          filter = 'all';
          screen = 'score';
          updateHole(item.hole);
        }
        break;
      }
      case 'finish': {
        const done = finish(r);
        if (persist({ ...state, active: null, history: [done, ...state.history] })) {
          detail = done.id;
          screen = 'detail';
          undo = null;
          render();
          window.scrollTo(0, 0);
        }
        break;
      }
      case 'view':
        detail = d.round;
        route('detail');
        break;
      case 'reopen': {
        const saved = state.history.find((x) => x.id === d.round);
        if (!state.active && saved && confirm('Reopen this round to correct scores?')) {
          if (
            persist({
              ...state,
              active: { ...saved, finishedAt: null },
              history: state.history.filter((x) => x.id !== saved.id),
            })
          ) {
            filter = 'all';
            undo = null;
            route('score');
          }
        }
        break;
      }
      case 'csv': {
        const rr = r?.id === d.round ? r : state.history.find((x) => x.id === d.round);
        if (rr)
          download(
            'fairway-scorecard-' + rr.startedAt.slice(0, 10) + '.csv',
            scoreCsv(rr),
            'text/csv;charset=utf-8',
          );
        break;
      }
      case 'backup':
        download('fairway-faction-backup.json', JSON.stringify(state, null, 2), 'application/json');
        break;
      case 'discard':
        if (confirm('Discard this active round? This cannot be undone without a backup.')) {
          if (persist({ ...state, active: null })) {
            screen = 'home';
            undo = null;
            render();
          }
        }
        break;
    }
  } catch (err) {
    if (screen === 'setup') {
      document.querySelector('#setup-error').textContent = err.message;
    } else notify(err.message);
  }
}
app.addEventListener('click', actions);
nav.addEventListener('click', actions);
window.addEventListener('online', connection);
window.addEventListener('offline', connection);
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY && e.newValue) {
    try {
      state = validateState(JSON.parse(e.newValue));
      undo = null;
      filter = 'all';
      screen = state.active ? 'score' : 'home';
      render();
      notify('Updated from another tab.');
    } catch {
      notify('Another tab changed local data. Reload before scoring.');
    }
  }
});
render();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('./sw.js')
    .catch(() => console.warn('Offline launch not available; keep tab open.'));
}
