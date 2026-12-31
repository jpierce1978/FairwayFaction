import {
  emptySetup,
  guestPlayer,
  memberPlayer,
  teamsOf,
  togglePlayer,
  type RoundSetup,
} from '@/domains/rounds/setup';
import { planSetupCommand } from '@/domains/voice/setupCommand';
import { createDevelopmentRegistry } from '@/games';
import { BEST_BALL_KEY } from '@/games/best-ball';
import { USER } from './helpers/fixtures';

const registry = createDevelopmentRegistry();
const jp = memberPlayer(USER, 'JP', null);
const people = [jp, ...['Paul', 'Leah', 'Enrique', 'Sam'].map((n) => guestPlayer(n, n))];
const four: RoundSetup = people.slice(1, 4).reduce(togglePlayer, {
  ...emptySetup(jp),
  games: [{ key: BEST_BALL_KEY, optionId: 'x' }],
});
const plan = (text: string, setup = four) => planSetupCommand(text, setup, people, USER, registry);
const show = (text: string, setup = four) => {
  const { lines, problems } = plan(text, setup);
  return problems.length > 0 ? problems : lines.map((l) => `${l.title}: ${l.detail}`);
};

describe('setting up a round by voice', () => {
  it.each<[string, string[]]>([
    [
      'Team one is JP and Leah, team two is Paul and Enrique',
      ['Team 1: JP, Leah', 'Team 2: Paul, Enrique'],
    ],
    [
      'JP and Leah on team 1, Paul and Enrique on team 2',
      ['Team 1: JP, Leah', 'Team 2: Paul, Enrique'],
    ],
    ['me and Leah versus Paul and Enrique', ['Team 1: JP, Leah', 'Team 2: Paul, Enrique']],
    ['put Paul on team to', ['Team 1: JP', 'Team 2: Leah, Enrique, Paul']],
    ['swap Paul and Leah', ['Team 1: JP, Leah', 'Team 2: Paul, Enrique']],
    ['put Leah on the first team', ['Team 1: JP, Paul, Leah', 'Team 2: Enrique']],
    ['Paul on team 2, no, team 1', ["That's how it is already."]],
    [
      'group 1 JP and Paul group 2 Leah and Enrique',
      ['Group 1: JP, Paul', 'Group 2: Leah, Enrique'],
    ],
    ['add Sam', ['Players: JP, Paul, Leah, Enrique, Sam']],
    ['drop Lia', ['Players: JP, Paul, Enrique']],
  ])('%s', (text, expected) => {
    expect(show(text)).toEqual(expected);
  });

  it('adds players and their teams in one command', () => {
    expect(
      show('Hey Bogey, team 1 is me and Paul, team 2 is Leah and Sam', emptySetup(jp)),
    ).toEqual(['Players: JP, Paul, Leah, Sam', 'Team 1: JP, Paul', 'Team 2: Leah, Sam']);
  });

  it.each<[string, RegExp]>([
    ['add Mike', /don't know "mike"/],
    ['team 1 JP, team 2 JP', /JP on two teams/],
    ['team 1', /nobody for it/],
    ['team 1 JP, no, Leah', /not sure what to change for Leah/],
    ['swap Paul', /both players/],
    ['swap Paul and Sam', /both have to be playing/],
    ['JP is not playing', /not sure what "not" means/],
    ['hello there', /don't know/],
  ])('asks about: %s', (text, message) => {
    const { problems, canSave } = plan(text);
    expect(problems.join(' ')).toMatch(message);
    expect(canSave).toBe(false);
  });

  it('lets a new team follow the last one, but never leaves a gap', () => {
    expect(show('team 3 is Paul')).toEqual(['Team 1: JP', 'Team 2: Leah, Enrique', 'Team 3: Paul']);
    expect(show('team 5 is Paul')).toEqual(['Teams have to be numbered in order, starting at 1.']);
    expect(show('team 99 is Paul')).toEqual(['Teams have to be numbered in order, starting at 1.']);
  });

  it('changes nothing itself, and says when teams are not in use', () => {
    const before = JSON.stringify(four);
    const { setup } = plan('swap Paul and Leah');
    expect(JSON.stringify(four)).toBe(before);
    expect(teamsOf(setup)[0]).toEqual([USER, 'Leah']);
    expect(plan('swap Paul and Leah').notes).toEqual([]);
    expect(plan('team 1 is Leah', { ...four, games: [] }).notes[0]).toMatch(/pick a team game/);
  });
});
