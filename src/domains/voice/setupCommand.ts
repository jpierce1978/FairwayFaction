import {
  groupsOf,
  needsTeams,
  teamsOf,
  type Buckets,
  type RoundSetup,
  type SetupPlayer,
} from '@/domains/rounds/setup';
import type { GameRegistry } from '@/games/core/registry';
import type { CommandPreview, PreviewLine } from './preview';
import { listNames, nameFinder, soundsLikeNumber, toNumber, toOrdinal, toWords } from './words';

/** Who plays, on which team and in which group, read from speech. Nothing changes until it is saved. */
export interface SetupPlan extends CommandPreview {
  setup: RoundSetup;
}

type Kind = 'teams' | 'groups';
const LABEL: Record<Kind, string> = { teams: 'Team', groups: 'Group' };
const BUCKET_WORDS: Record<string, Kind> = {
  team: 'teams',
  teams: 'teams',
  group: 'groups',
  groups: 'groups',
};
const VERSUS = new Set(['versus', 'vs', 'against', 'v']);
const REMOVES = new Set(['remove', 'drop', 'delete', 'without']);
const CORRECTIONS = new Set(['no', 'wait', 'actually', 'sorry', 'oops', 'correction']);
const FILLERS = new Set(
  `a an the and with is are be was on in to too for of at put move add playing play plays today both
   hey hi ok okay bogey please then number we have has got will also just um uh er join joins goes
   go players player it its that this make as one's`.split(/\s+/),
);
const isReserved = (word: string) =>
  FILLERS.has(word) ||
  word in BUCKET_WORDS ||
  [VERSUS, REMOVES, CORRECTIONS].some((s) => s.has(word)) ||
  ['i', 'me', 'myself', 'swap', 'everyone', 'everybody', 'out', 'not'].includes(word) ||
  toNumber(word) !== null ||
  toOrdinal(word) !== null;

export function planSetupCommand(
  text: string,
  setup: RoundSetup,
  /** Everyone who can be picked: the golfer, then the people they have played with. */
  people: readonly SetupPlayer[],
  myKey: string,
  registry: GameRegistry,
): SetupPlan {
  const words = toWords(text);
  const problems: string[] = [];
  const notes: string[] = [];
  const problem = (message: string) => {
    if (!problems.includes(message)) problems.push(message);
  };
  const known = [...people, ...setup.players.filter((p) => !people.some((q) => q.key === p.key))];
  const personOf = (key: string) => known.find((p) => p.key === key)!;
  const nameOf = (key: string) => personOf(key).name;
  const findName = nameFinder(
    known.map((p) => ({ id: p.key, name: p.name })),
    isReserved,
  );

  const adding = new Set<string>();
  const removing = new Set<string>();
  const swaps: [string, string][] = [];
  const places: Record<Kind, Map<string, number>> = { teams: new Map(), groups: new Map() };
  /** Named since the last team or group, and not placed yet. */
  let loose: string[] = [];
  /** "Team 1: JP and Paul" places what follows. "JP and Paul on team 1" places what came before. */
  let target: { kind: Kind; number: number; used: boolean } | null = null;
  /** Who the last team or group was for, in case it is corrected. */
  let lastPlaced: string[] = [];
  let correcting = false;
  let mode: 'add' | 'remove' | 'swap' = 'add';
  let swapping: string[] = [];
  let versus = false;

  const place = (key: string, kind: Kind, number: number) => {
    const old = places[kind].get(key);
    if (old !== undefined && old !== number && !correcting)
      problem(`I heard ${nameOf(key)} on two ${kind}.`);
    places[kind].set(key, number);
    adding.add(key);
  };
  const closeTarget = () => {
    if (target && !target.used)
      problem(`I heard ${LABEL[target.kind].toLowerCase()} ${target.number}, but nobody for it.`);
  };

  const hearPerson = (key: string) => {
    if (correcting && lastPlaced.length > 0 && !adding.has(key))
      problem(`I'm not sure what to change for ${nameOf(key)}. Please say just the right teams.`);
    if (mode === 'remove') {
      removing.add(key);
    } else if (mode === 'swap') {
      swapping.push(key);
      if (swapping.length === 2) {
        swaps.push([swapping[0]!, swapping[1]!]);
        swapping = [];
        mode = 'add';
      }
    } else if (target) {
      place(key, target.kind, target.number);
      target.used = true;
      lastPlaced.push(key);
    } else {
      adding.add(key);
      loose.push(key);
    }
  };

  let i = 0;
  while (i < words.length) {
    const word = words[i]!;
    const kind = BUCKET_WORDS[word] ?? BUCKET_WORDS[words[i + 1] ?? ''];
    // "Team 2" or "the second team".
    const before = BUCKET_WORDS[word] ? null : toOrdinal(word);
    const number = before ?? toNumber(words[i + 1]) ?? soundsLikeNumber(words[i + 1]);
    if (kind && (BUCKET_WORDS[word] || before !== null)) {
      if (number === null || number < 1) {
        if (word === 'team' || word === 'group') problem(`Which ${word}? Say its number.`);
        i += 1;
        continue;
      }
      mode = 'add';
      if (correcting && loose.length === 0 && lastPlaced.length > 0) {
        // "Paul on team 2, no, team 1".
        for (const key of lastPlaced) place(key, kind, number);
        if (target) target = { kind, number, used: true };
      } else if (loose.length > 0) {
        for (const key of loose) place(key, kind, number);
        lastPlaced = loose;
        loose = [];
      } else {
        closeTarget();
        target = { kind, number, used: false };
        lastPlaced = [];
      }
      correcting = false;
      i += 2;
      continue;
    }

    if (VERSUS.has(word)) {
      const side = versus ? Math.max(1, ...places.teams.values()) + 1 : 1;
      if (target || loose.length === 0)
        problem('Say both sides, like "JP and Paul versus Leah and Sam".');
      for (const key of loose) place(key, 'teams', side);
      versus = true;
      loose = [];
      i += 1;
      continue;
    }

    if (word === 'swap' || word === 'switch') {
      mode = 'swap';
      i += 1;
      continue;
    }
    if (REMOVES.has(word)) {
      mode = 'remove';
      i += 1;
      continue;
    }
    if (word === 'add') mode = 'add';
    if (CORRECTIONS.has(word)) {
      correcting = true;
      target = target?.used === false ? null : target;
      i += 1;
      continue;
    }

    if (word === 'everyone' || word === 'everybody') {
      setup.players.forEach((p) => hearPerson(p.key));
      i += 1;
      continue;
    }

    if (word === 'i' || word === 'me' || word === 'myself') {
      hearPerson(myKey);
      i += 1;
      continue;
    }

    const found = findName(words, i);
    if (found) {
      if (found.ids.length > 1) {
        const said = words.slice(i, i + found.length).join(' ');
        problem(`Which one is "${said}": ${listNames(found.ids.map(nameOf), 'or')}?`);
      } else {
        if (found.heard) notes.push(`Heard "${found.heard}" as ${nameOf(found.ids[0]!)}.`);
        hearPerson(found.ids[0]!);
      }
      i += found.length;
      continue;
    }

    // In a list of names, a word that is not a name is most likely someone new.
    if (!isReserved(word)) problem(`I don't know "${word}". Add new guests under Players first.`);
    else if (toNumber(word) !== null || word === 'out' || word === 'not')
      problem(`I'm not sure what "${word}" means here.`);
    i += 1;
  }
  closeTarget();
  if (versus) {
    const side = Math.max(0, ...places.teams.values()) + 1;
    for (const key of loose) place(key, 'teams', side);
  }
  if (swapping.length > 0) problem('Say both players to swap.');
  for (const key of removing) if (adding.has(key)) problem(`Should ${nameOf(key)} play or not?`);

  // --- What the setup becomes ---
  const joining = [...adding].filter((key) => !setup.players.some((p) => p.key === key));
  let next: RoundSetup = {
    ...setup,
    players: [...setup.players, ...joining.map(personOf)].filter((p) => !removing.has(p.key)),
  };
  for (const kind of ['teams', 'groups'] as const) {
    const read = kind === 'teams' ? teamsOf : groupsOf;
    const switched =
      kind === 'teams' || next.groups !== null
        ? swaps
        : swaps.filter(([a, b]) => bucketOf(groupsOf(next), a) !== bucketOf(groupsOf(next), b));
    if (places[kind].size === 0 && switched.length === 0) continue;
    let buckets: Buckets = read(next).map((b) => [...b]);
    for (const [key, number] of places[kind]) {
      buckets = buckets.map((b) => b.filter((k) => k !== key));
      while (buckets.length < number && buckets.length < known.length) buckets.push([]);
      buckets[number - 1]?.push(key);
    }
    for (const [a, b] of switched) {
      if (![a, b].every((key) => next.players.some((p) => p.key === key))) {
        problem(`${listNames([a, b].map(nameOf))} both have to be playing to swap.`);
        continue;
      }
      buckets = buckets.map((bucket) => bucket.map((k) => (k === a ? b : k === b ? a : k)));
    }
    // An empty team would vanish and renumber the ones after it, which is not what was said.
    const filled = buckets.filter((b) => b.length > 0);
    const wanted = [...places[kind].values()];
    if (wanted.some((n) => buckets.slice(0, n).some((b) => b.length === 0) || n > buckets.length))
      problem(`${LABEL[kind]}s have to be numbered in order, starting at 1.`);
    next = { ...next, [kind]: filled };
  }

  const lines = describeChanges(setup, next, nameOf);
  if (places.teams.size > 0 && !needsTeams(next, registry))
    notes.push('Teams count once you pick a team game.');
  if (words.length > 0 && lines.length === 0 && problems.length === 0)
    problem(
      adding.size + swaps.length + places.teams.size + places.groups.size > 0
        ? "That's how it is already."
        : 'Try "Team 1 is JP and Paul", using the names of your players.',
    );
  return {
    setup: next,
    lines,
    problems,
    notes: [...new Set(notes)],
    canSave: problems.length === 0 && lines.length > 0,
  };
}

const bucketOf = (buckets: Buckets, key: string) => buckets.findIndex((b) => b.includes(key));

function describeChanges(
  before: RoundSetup,
  after: RoundSetup,
  nameOf: (key: string) => string,
): PreviewLine[] {
  const lines: PreviewLine[] = [];
  const names = (keys: readonly string[]) => keys.map(nameOf).join(', ');
  const keys = (setup: RoundSetup) => setup.players.map((p) => p.key);
  if (keys(before).join() !== keys(after).join())
    lines.push({
      key: 'players',
      title: 'Players',
      detail: names(keys(after)) || 'Nobody',
      was: null,
    });
  for (const kind of ['teams', 'groups'] as const) {
    if (after[kind] === before[kind]) continue;
    const read = kind === 'teams' ? teamsOf : groupsOf;
    const old = read(before);
    if (JSON.stringify(old) === JSON.stringify(read(after))) continue;
    read(after).forEach((bucket, n) =>
      lines.push({
        key: `${kind}:${n}`,
        title: `${LABEL[kind]} ${n + 1}`,
        detail: names(bucket),
        was: null,
      }),
    );
  }
  return lines;
}
