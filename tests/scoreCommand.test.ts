import { parseScoreCommand, type ScoreCommandRound } from '@/domains/voice/scoreCommand';

const round: ScoreCommandRound = {
  players: ['JP', 'Paul', 'Leah', 'Enrique', 'Sam Hill', 'Sam Diaz'].map((name) => ({
    id: name,
    name,
  })),
  groupPlayerIds: ['JP', 'Paul', 'Leah', 'Enrique'],
  myId: 'JP',
  teams: [
    { number: 1, playerIds: ['JP', 'Paul'] },
    { number: 2, playerIds: ['Leah', 'Enrique'] },
  ],
  holes: Array.from({ length: 18 }, (_, i) => i + 1),
  currentHole: 3,
  awards: [
    { kind: 'FIRST_ON_GREEN', name: 'Bingo' },
    { kind: 'CLOSEST_TO_PIN', name: 'Bango' },
    { kind: 'FIRST_IN_HOLE', name: 'Bongo' },
  ],
};

/** "JP@3 4 p2", "JP@3 par+1", "JP@3 clear", "Bingo@3 Paul". */
function heard(text: string) {
  const { entries, awards, problems } = parseScoreCommand(text, round);
  if (problems.length > 0) return problems;
  const awardName = { FIRST_ON_GREEN: 'Bingo', CLOSEST_TO_PIN: 'Bango', FIRST_IN_HOLE: 'Bongo' };
  return [
    ...entries.map(({ playerId, hole, gross, putts }) => {
      const score =
        gross === undefined
          ? ''
          : gross === null
            ? ' clear'
            : 'strokes' in gross
              ? ` ${gross.strokes}`
              : ` par${gross.toPar < 0 ? '' : '+'}${gross.toPar}`;
      return `${playerId}@${hole}${score}${putts === undefined ? '' : ` p${putts}`}`;
    }),
    ...awards.map((a) => `${awardName[a.kind]}@${a.hole} ${a.playerId ?? 'nobody'}`),
  ];
}

const understood: [string, string[]][] = [
  // Several players in one go
  ['JP 4, Paul 5', ['JP@3 4', 'Paul@3 5']],
  ["J.P. made a four, Paul's got a five and Leah had six", ['JP@3 4', 'Paul@3 5', 'Leah@3 6']],
  ['Hey Bogey, JP four Paul five', ['JP@3 4', 'Paul@3 5']],
  ['Bogey, JP four', ['JP@3 4']],
  ['4 for JP, 5 for Paul', ['JP@3 4', 'Paul@3 5']],
  ['put JP down for 4', ['JP@3 4']],
  ['I had a 5', ['JP@3 5']],
  ['Sam Hill 4 Sam D 5', ['Which one is "sam": Sam Hill or Sam Diaz?']],
  ['Sam Hill 4, Diaz 5', ['Sam Hill@3 4', 'Sam Diaz@3 5']],
  // Golf words
  ['JP birdie, Paul double bogey, Leah triple', ['JP@3 par-1', 'Paul@3 par+2', 'Leah@3 par+3']],
  ['bogey for Paul', ['Paul@3 par+1']],
  ['Paul bogey', ['Paul@3 par+1']],
  ['Leah one under, Paul 2 over par', ['Leah@3 par-1', 'Paul@3 par+2']],
  ['JP hole in one', ['JP@3 1']],
  // Several people at once
  ['JP and Paul both made par', ['JP@3 par+0', 'Paul@3 par+0']],
  ['birdie for JP and Paul', ['JP@3 par-1', 'Paul@3 par-1']],
  [
    'JP birdie, everyone else par',
    ['JP@3 par-1', 'Paul@3 par+0', 'Leah@3 par+0', 'Enrique@3 par+0'],
  ],
  ['everyone par except Leah 5', ['Leah@3 5', 'JP@3 par+0', 'Paul@3 par+0', 'Enrique@3 par+0']],
  ['team two all par', ['Leah@3 par+0', 'Enrique@3 par+0']],
  ['team 1 JP 4 Paul 5 team 2 Leah 4 Enrique 6', ['JP@3 4', 'Paul@3 5', 'Leah@3 4', 'Enrique@3 6']],
  ['JP 4, Paul 5, hole 7', ['JP@7 4', 'Paul@7 5']],
  // Holes
  ['hole 7 JP 4 Paul 5', ['JP@7 4', 'Paul@7 5']],
  ['on the seventh JP 4 Paul 5', ['JP@7 4', 'Paul@7 5']],
  ['JP 4 and Paul 5 on hole seven', ['JP@7 4', 'Paul@7 5']],
  ['JP 4 on 7 and 5 on 8', ['JP@7 4', 'JP@8 5']],
  ['hole 7 JP 4 hole 8 JP 5', ['JP@7 4', 'JP@8 5']],
  ['JP on 7 got a 5', ['JP@7 5']],
  ['last hole Paul 6', ['Paul@2 6']],
  // Putts
  ['JP 5 with 2 putts, Paul four three putts', ['JP@3 5 p2', 'Paul@3 4 p3']],
  ['Leah two putted', ['Leah@3 p2']],
  ['putts JP 2 Paul 1', ['JP@3 p2', 'Paul@3 p1']],
  ['JP 4 no putts', ['JP@3 4 p0']],
  // What dictation does to numbers and names
  ['JP for Paul 5', ['JP@3 4', 'Paul@3 5']],
  ['JP to Paul 5', ['JP@3 2', 'Paul@3 5']],
  ['Paul for two putts', ['Paul@3 4 p2']],
  ['JP 52 putts', ['JP@3 5 p2']],
  ['jp4 paul5', ['JP@3 4', 'Paul@3 5']],
  ['Lia 5, Enrike 6', ['Leah@3 5', 'Enrique@3 6']],
  // Corrections
  ['JP 4, no, 5', ['JP@3 5']],
  ['JP 4 Paul 5 actually JP 3', ['JP@3 3', 'Paul@3 5']],
  ['JP 4 make that a birdie', ['JP@3 par-1']],
  ['JP 5 two putts, I mean three', ['JP@3 5 p3']],
  ['JP 5 not 4', ['JP@3 5']],
  ['JP 4 scratch that JP 6', ['JP@3 6']],
  ['JP 4 on hole 7, no, 8', ['JP@8 4']],
  ['change JP to 6', ['JP@3 6']],
  ['JP no Paul 4', ['Paul@3 4']],
  ["clear Paul's score on 7", ['Paul@7 clear']],
  ["remove Leah's putts", ['Leah@3 pnull']],
  // Points
  ['bingo JP bango Paul bongo nobody', ['Bingo@3 JP', 'Bango@3 Paul', 'Bongo@3 nobody']],
  ['JP got bingo and bongo, Paul got bango', ['Bingo@3 JP', 'Bongo@3 JP', 'Bango@3 Paul']],
  ['JP 4 and bingo, Paul 5', ['JP@3 4', 'Paul@3 5', 'Bingo@3 JP']],
  ['Leah first on the green, JP closest to the pin', ['Bingo@3 Leah', 'Bango@3 JP']],
  ['bingo JP and bango Paul', ['Bingo@3 JP', 'Bango@3 Paul']],
  ['JP 4 Paul 5 bingo to JP bongo to Paul', ['JP@3 4', 'Paul@3 5', 'Bingo@3 JP', 'Bongo@3 Paul']],
  ['no bongo', ['Bongo@3 nobody']],
  ['nobody got bango', ['Bango@3 nobody']],
  ['mango to Paul', ['Bango@3 Paul']],
  ['hole 7 JP 4 Paul 5 bingo Paul', ['JP@7 4', 'Paul@7 5', 'Bingo@7 Paul']],
];

const refused: [string, RegExp][] = [
  ['Mike 4', /don't know who "mike" is/],
  ['JP 4, Mike 5', /don't know who "mike" is/],
  ['bingo Mike, JP 4', /don't know who "mike" is/],
  ['JP, Paul 5', /didn't catch a score for JP/],
  ['JP 4, Paul', /didn't catch a score for Paul/],
  ['JP 4, JP 5', /two different scores for JP/],
  ['everyone par, JP 5', /two different scores for JP/],
  ['JP 4 on 7, Paul 5', /Which hole is it for Paul/],
  ['hole 19 JP 4', /no hole 19/],
  ['hole 7 JP 4, hole 8', /heard hole 8, but no score/],
  ['Sam 4', /Which one is "sam": Sam Hill or Sam Diaz/],
  ['team 2 four', /each player's own score/],
  ['team 3 all par', /no team 3/],
  ['4', /not whose it is/],
  ['JP 4, no, Paul 4', /not sure what to change for Paul/],
  ['bingo JP and bingo Paul', /two winners for Bingo/],
  ['JP and Paul bingo', /Only one player can win Bingo/],
  ['JP 4 bingo Paul 5', /Who won Bingo/],
  ['bingo', /Who won Bingo/],
  ['what a lovely day', /didn't hear a score/],
];

describe('reading a spoken score', () => {
  it.each(understood)('%s', (text, expected) => {
    expect(heard(text)).toEqual(expected);
  });

  it.each(refused)('asks about: %s', (text, message) => {
    expect(parseScoreCommand(text, round).problems.join(' ')).toMatch(message);
  });

  it('says which name it guessed, and which words it skipped', () => {
    expect(parseScoreCommand('Lia 5', round).notes).toEqual(['Heard "lia" as Leah.']);
    expect(parseScoreCommand('JP chipped 4', round).notes).toEqual(['Skipped "chipped".']);
  });

  it('is empty, without complaint, before anything is said', () => {
    expect(parseScoreCommand('  ', round)).toEqual({
      entries: [],
      awards: [],
      problems: [],
      notes: [],
    });
  });

  it('does not take "I" for someone who is not playing', () => {
    expect(parseScoreCommand('I had 4', { ...round, myId: null }).problems[0]).toMatch(
      /aren't playing/,
    );
  });
});
