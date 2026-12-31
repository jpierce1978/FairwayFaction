import type { AwardKind } from '@/domains/scoring/awards';
import {
  editDistance,
  listNames,
  nameFinder,
  soundsLikeNumber,
  toNumber,
  toOrdinal,
  toWords,
  type Person,
} from './words';

/**
 * What a golfer said about scores, before anything is checked or saved. This only reads the
 * words; `scorePlan` decides what they would change.
 */

export interface ScoreCommandRound {
  /** Everyone still playing, in any group. */
  players: readonly Person[];
  /** "Everyone" means the group on screen. */
  groupPlayerIds: readonly string[];
  /** "I" and "me". Null for someone who is not playing. */
  myId: string | null;
  teams: readonly { number: number; playerIds: readonly string[] }[];
  /** Hole numbers in playing order. */
  holes: readonly number[];
  currentHole: number;
  /** Hole awards by what golfers call them. */
  awards: readonly { kind: AwardKind; name: string }[];
}

export type SpokenScore = { strokes: number } | { toPar: number };

export interface SpokenEntry {
  playerId: string;
  hole: number;
  /** Null clears it; left out when it was not mentioned. */
  gross?: SpokenScore | null;
  putts?: number | null;
}

export interface SpokenAward {
  kind: AwardKind;
  hole: number;
  /** Null means nobody. */
  playerId: string | null;
}

export interface ScoreCommand {
  entries: SpokenEntry[];
  awards: SpokenAward[];
  /** Anything here has to be settled before saving. */
  problems: string[];
  /** Worth a look, but not in the way. */
  notes: string[];
}

const TO_PAR: Record<string, number> = {
  albatross: -3,
  eagle: -2,
  eagled: -2,
  birdie: -1,
  birdies: -1,
  birdied: -1,
  par: 0,
  pars: 0,
  parred: 0,
  bogey: 1,
  bogeys: 1,
  bogeyed: 1,
  bogie: 1,
  bogies: 1,
  double: 2,
  doubled: 2,
  triple: 3,
  tripled: 3,
};
const BOGEYS = new Set(['bogey', 'bogeys', 'bogie', 'bogies']);
const PUTTS = new Set(['putt', 'putts', 'putted']);
const EVERYONE = new Set(['everyone', 'everybody']);
const NOBODY = new Set(['nobody', 'noone', 'none']);
const CORRECTIONS = new Set(
  'no wait actually sorry correction oops nope rather meant mean change make'.split(' '),
);
const DISCARDS = new Set(['scratch', 'cancel', 'nevermind']);
const CLEARS = new Set(['clear', 'erase', 'delete', 'remove']);
const EXCEPT = new Set(['except', 'but', 'besides']);
const FILLERS = new Set(
  `a an the and with got gets get had has have having made makes took takes shot shoots scored score
   scores scoring on in at of for to too fore is was were are be it that this its then so um uh er ok
   okay hey hi please put down give gave record enter save add set mark also just by both each all we
   he she they him her them us our his their won wins win did do does point points hole holes green pin cup flag
   over under strokes stroke shots number else same other from as well ate`.split(/\s+/),
);

const isReserved = (word: string) =>
  word in TO_PAR ||
  [PUTTS, EVERYONE, NOBODY, CORRECTIONS, DISCARDS, CLEARS, EXCEPT, FILLERS].some((s) =>
    s.has(word),
  ) ||
  ['i', 'me', 'my', 'myself', 'team', 'not', 'ace', 'one', 'next', 'last', 'previous'].includes(
    word,
  ) ||
  toNumber(word) !== null ||
  toOrdinal(word) !== null;

type Said = {
  who: string;
  hole: number | null;
  /** "Everyone else": anyone named wins. */ rest: boolean;
} & ({ what: 'gross'; value: SpokenScore | null } | { what: 'putts'; value: number | null });
type Value = { what: 'gross'; value: SpokenScore | null } | { what: 'putts'; value: number | null };
type SaidAward = { award: AwardKind; who: string | null; hole: number | null };

export function parseScoreCommand(text: string, round: ScoreCommandRound): ScoreCommand {
  const words = toWords(text);
  const problems: string[] = [];
  const notes: string[] = [];
  const problem = (message: string) => {
    if (!problems.includes(message)) problems.push(message);
  };
  const nameOf = (id: string) => round.players.find((p) => p.id === id)?.name ?? 'Player';
  const awardNames = round.awards.map((a) => a.name.toLowerCase());
  const awardName = (kind: AwardKind) =>
    round.awards.find((a) => a.kind === kind)?.name ?? 'That point';
  const findName = nameFinder(
    round.players,
    (w) => isReserved(w) || awardNames.includes(w) || awardAt(words.indexOf(w)) !== null,
  );

  const said: Said[] = [];
  const saidAwards: SaidAward[] = [];
  /** People named who still need a score. */
  let pending: string[] = [];
  /** "JP and Paul 5" gives both a 5; "JP, Paul 5" leaves JP without one. */
  let shared = false;
  let pendingRest = false;
  /** Who the last value or point went to. */
  let recent: string[] = [];
  /** A value said before its player: "birdie for JP". */
  let loose: Value | null = null;
  /** That same value, in case more names follow: "birdie for JP and Paul". */
  let carried: Value | null = null;
  let openAwards: AwardKind[] = [];
  /** "Bingo JP" rather than "JP bingo", which decides who "and bango" belongs to. */
  let winnerSaidLast = false;
  let correcting = false;
  let skipValue = false;
  let puttsNext: 'no' | 'once' | 'list' = 'no';
  /** "Hole 7: JP 4…" covers what follows. "JP 4 on 7" covers what came before. */
  let holeAhead: number | null = null;
  let holeBehind = false;
  let lastHole: number | null = null;
  let lastWasHole = false;
  let stranger: string | null = null;

  function awardAt(at: number): { kind: AwardKind; length: number } | null {
    const word = words[at];
    if (word === undefined) return null;
    const exact = round.awards.find((a) => a.name.toLowerCase() === word);
    if (exact) return { kind: exact.kind, length: 1 };
    const phrase = (kind: AwardKind, length: number, tail: string[]) => {
      let end = at + length;
      while (words[end] !== undefined && tail.includes(words[end]!)) end += 1;
      return { kind, length: end - at };
    };
    if (word === 'first' && words[at + 1] === 'on')
      return phrase('FIRST_ON_GREEN', 2, ['the', 'green']);
    if (word === 'first' && words[at + 1] === 'in')
      return phrase('FIRST_IN_HOLE', 2, ['the', 'hole', 'cup']);
    if (word === 'closest')
      return phrase('CLOSEST_TO_PIN', 1, ['to', 'the', 'pin', 'hole', 'flag']);
    if (word.length < 5 || isReserved(word)) return null;
    const near = round.awards.filter((a) => editDistance(a.name.toLowerCase(), word) === 1);
    return near.length === 1 ? { kind: near[0]!.kind, length: 1 } : null;
  }

  const missing = (ids: readonly string[]) => {
    if (ids.length > 0) problem(`I didn't catch a score for ${listNames(ids.map(nameOf))}.`);
  };

  const store = (ids: readonly string[], value: Value, rest = false) => {
    for (const who of ids) {
      const old = correcting
        ? said.findLast((s) => s.who === who && s.what === value.what)
        : undefined;
      if (old) Object.assign(old, value, { rest: false });
      else said.push({ who, hole: holeAhead, rest, ...value });
    }
    recent = [...ids];
    pending = [];
    shared = false;
    pendingRest = false;
    correcting = false;
    lastWasHole = false;
    holeBehind = false;
  };

  const leavePending = () => {
    if (pending.length > 0 && carried) store(pending, carried);
    else missing(pending);
    pending = [];
    shared = false;
    carried = null;
  };

  const hear = (value: Value) => {
    if (skipValue) {
      skipValue = false;
      return;
    }
    if (pending.length > 0) {
      if (!shared && pending.length > 1) {
        missing(pending.slice(0, -1));
        pending = pending.slice(-1);
      }
      carried = null;
      store(pending, value, pendingRest);
    } else if (stranger) {
      problem(`I don't know who "${stranger}" is. Use a name from this round.`);
      stranger = null;
    } else if (correcting && recent.length > 0) {
      const last = said.at(-1);
      // "Two putts, no, three" corrects the putts, not the score.
      const fixesPutts = last?.what === 'putts' && value.what === 'gross';
      if (fixesPutts && value.value && 'strokes' in value.value)
        store(recent, { what: 'putts', value: value.value.strokes });
      else store(recent, value);
    } else if (value.what === 'putts' && recent.length > 0) {
      store(recent, value);
    } else if (holeBehind && recent.length > 0) {
      store(recent, value); // "JP 4 on 7 and 5 on 8"
    } else {
      if (loose) problem('I heard a score, but not whose it is.');
      loose = value;
    }
  };

  const hearHole = (hole: number) => {
    if (!round.holes.includes(hole)) {
      problem(`There is no hole ${hole} on this course.`);
      return;
    }
    const all = [...said, ...saidAwards];
    if (correcting && lastHole !== null) {
      for (const s of all) if (s.hole === lastHole) s.hole = hole;
      if (holeAhead !== null) holeAhead = hole;
      correcting = false;
    } else {
      const open = all.filter((s) => s.hole === null);
      if (holeAhead === null && open.length > 0) {
        for (const s of open) s.hole = hole;
        holeBehind = true;
      } else {
        checkHoleUsed();
        holeAhead = hole;
      }
    }
    lastHole = hole;
    lastWasHole = true;
  };

  const checkHoleUsed = () => {
    if (holeAhead !== null && ![...said, ...saidAwards].some((s) => s.hole === holeAhead))
      problem(`I heard hole ${holeAhead}, but no score for it.`);
  };

  const giveAwards = (kinds: readonly AwardKind[], who: string | null) => {
    for (const award of kinds) {
      const old = correcting ? saidAwards.findLast((s) => s.award === award) : undefined;
      if (old) old.who = who;
      else saidAwards.push({ award, who, hole: holeAhead });
    }
    correcting = false;
    recent = who === null ? [] : [who];
    lastWasHole = false;
    holeBehind = false;
  };

  const hearPeople = (ids: readonly string[], at: number) => {
    if (openAwards.length > 0) {
      if (stranger) problem(`I don't know who "${stranger}" is. Use a name from this round.`);
      if (ids.length > 1) problem(`Only one player can win ${awardName(openAwards[0]!)}.`);
      giveAwards(openAwards, ids[0]!);
      winnerSaidLast = true;
      openAwards = [];
      stranger = null;
      return;
    }
    stranger = null;
    if (loose) {
      const value = loose;
      loose = null;
      store(ids, value);
      carried = value;
      return;
    }
    if (correcting && said.length > 0 && !ids.every((id) => said.some((s) => s.who === id))) {
      problem(
        `I'm not sure what to change for ${listNames(ids.map(nameOf))}. Please say just the right scores.`,
      );
    }
    if (carried && words[at - 1] !== 'and') carried = null;
    if (pending.length > 0 && words[at - 1] === 'and') shared = true;
    pending = [...pending, ...ids.filter((id) => !pending.includes(id))];
    if (ids.length > 1) shared = true;
  };

  /** The person at a word, or null. Reports a name that fits several people. */
  const personAt = (at: number): { id: string | null; length: number } | null => {
    const word = words[at];
    if (word === 'i' || word === 'me' || word === 'my' || word === 'myself') {
      if (!round.myId) problem("You aren't playing in this round, so please use a name.");
      return { id: round.myId, length: 1 };
    }
    const found = findName(words, at);
    if (!found) return null;
    if (found.ids.length > 1) {
      problem(
        `Which one is "${words.slice(at, at + found.length).join(' ')}": ${listNames(found.ids.map(nameOf), 'or')}?`,
      );
      return { id: null, length: found.length };
    }
    const id = found.ids[0]!;
    if (found.heard) notes.push(`Heard "${found.heard}" as ${nameOf(id)}.`);
    return { id, length: found.length };
  };

  const startsValue = (at: number) => {
    const word = words[at];
    return word !== undefined && (toNumber(word) !== null || word in TO_PAR || word === 'ace');
  };
  const isPutts = (at: number) => PUTTS.has(words[at] ?? '');

  let i = 0;
  // "Bogey" first is the assistant being called, unless it is "bogey for JP".
  while (['hey', 'ok', 'okay', 'hi'].includes(words[i] ?? '')) i += 1;
  if (words[i] === 'bogey' && words[i + 1] !== 'for') i += 1;

  while (i < words.length) {
    const word = words[i]!;
    const next = words[i + 1];

    const award = awardAt(i);
    if (award) {
      const { kind } = award;
      const length = award.length + Number(words[i + award.length] === 'to');
      const before = words[i - 1] ?? '';
      const earned = ['with', 'got', 'gets', 'won', 'wins', 'had', 'took'].includes(before);
      const after = personAtQuietly(i + length);
      if (words[i - 1] === 'no') {
        correcting = false;
        giveAwards([kind], null);
      } else if (pending.length > 0) {
        if (pending.length > 1) problem(`Only one player can win ${awardName(kind)}.`);
        giveAwards([kind], pending[0]!);
        winnerSaidLast = false;
        pending = [];
        shared = false;
      } else if (nobodyBefore(i)) {
        giveAwards([kind], null);
      } else if (stranger) {
        problem(`I don't know who "${stranger}" is. Use a name from this round.`);
        stranger = null;
      } else if (openAwards.length > 0 || correcting || recent.length !== 1) {
        openAwards.push(kind);
      } else if (NOBODY.has(words[i + length] ?? '')) {
        openAwards.push(kind);
      } else if (!after || earned || (before === 'and' && !winnerSaidLast)) {
        // "JP 4 and bingo", "JP got bingo and bongo".
        giveAwards([kind], recent[0]!);
      } else if (
        before !== 'and' &&
        said.at(-1)?.who === recent[0] &&
        valueFollowsPerson(i + length)
      ) {
        problem(
          `Who won ${awardName(kind)}? Say it like "${awardName(kind)} to ${nameOf(recent[0]!)}".`,
        );
      } else {
        openAwards.push(kind);
      }
      i += length;
      continue;
    }

    if (NOBODY.has(word) || (word === 'no' && next === 'one')) {
      const length = word === 'no' ? 2 : 1;
      if (openAwards.length > 0) {
        giveAwards(openAwards, null);
        openAwards = [];
      }
      i += length;
      continue;
    }

    if (word === 'no' && (isPutts(i + 1) || awardAt(i + 1))) {
      if (isPutts(i + 1)) {
        hear({ what: 'putts', value: 0 });
        i += 1;
      }
      i += 1;
      continue;
    }

    if (DISCARDS.has(word) || (word === 'never' && next === 'mind')) {
      said.pop();
      pending = [];
      recent = [];
      i += word === 'never' || next === 'that' ? 2 : 1;
      continue;
    }

    if (CLEARS.has(word)) {
      i = clearAt(i + 1);
      continue;
    }

    if (CORRECTIONS.has(word)) {
      if (said.length > 0 || saidAwards.length > 0) {
        correcting = true;
        pending = [];
      } else if (pending.length > 0 && word !== 'make' && word !== 'mean') {
        pending = [];
      }
      i += 1;
      continue;
    }

    if (word === 'not') {
      skipValue = true;
      i += 1;
      continue;
    }

    if (EXCEPT.has(word)) {
      for (const s of said) if (recent.length > 1 && recent.includes(s.who)) s.rest = true;
      i += 1;
      continue;
    }

    if (word === 'team') {
      const number = toNumber(next) ?? soundsLikeNumber(next);
      const team = round.teams.find((t) => t.number === number);
      i += number === null ? 1 : 2;
      if (!team) {
        problem(number === null ? 'Which team?' : `There is no team ${number} in this round.`);
        continue;
      }
      let to = i;
      while (['all', 'both', 'each', 'everyone', 'everybody'].includes(words[to] ?? '')) to += 1;
      if (to > i) {
        hearPeople(team.playerIds, i);
        shared = true;
        i = to;
      } else if (!personAtQuietly(i)) {
        problem(
          `Games here use each player's own score. Say each score for team ${number}, or "team ${number} all par".`,
        );
        skipValue = true;
      }
      continue;
    }

    if (EVERYONE.has(word) || (word === 'all' && pending.length === 0 && startsValue(i + 1))) {
      hearPeople(round.groupPlayerIds, i);
      pendingRest = next === 'else';
      i += pendingRest ? 2 : 1;
      continue;
    }

    if (word === 'both' || word === 'all' || word === 'each') {
      if (pending.length > 1) shared = true;
      i += 1;
      continue;
    }

    if ((word === 'hole' && next === 'in' && words[i + 2] === 'one') || word === 'ace') {
      hear({ what: 'gross', value: { strokes: 1 } });
      i += word === 'ace' ? 1 : 3;
      continue;
    }

    const hole = holeAt(i);
    if (hole) {
      hearHole(hole.hole);
      i += hole.length;
      continue;
    }

    if (isPutts(i)) {
      // "Putts: JP 2, Paul 1" or "JP putts 2".
      if (personAtQuietly(i + 1)) puttsNext = 'list';
      else if (toNumber(next) !== null) puttsNext = 'once';
      i += 1;
      continue;
    }

    if (word in TO_PAR) {
      const joined = (word === 'double' || word === 'triple') && BOGEYS.has(next ?? '');
      hear({ what: 'gross', value: { toPar: TO_PAR[word]! } });
      i += joined ? 2 : 1;
      continue;
    }

    const spoken = numberAt(i);
    if (spoken !== null) {
      if (isPutts(i + 1)) {
        // Dictation runs "five, two putts" together as "52 putts".
        if (spoken > 9 && spoken < 100 && /^\d+$/.test(word) && pending.length > 0) {
          hear({ what: 'gross', value: { strokes: Math.floor(spoken / 10) } });
          hear({ what: 'putts', value: spoken % 10 });
        } else hear({ what: 'putts', value: spoken });
        i += 2;
      } else if (next === 'over' || next === 'under') {
        hear({ what: 'gross', value: { toPar: next === 'over' ? spoken : -spoken } });
        i += words[i + 2] === 'par' ? 3 : 2;
      } else if (correcting && lastWasHole) {
        hearHole(spoken); // "on 7, no, 8"
        i += 1;
      } else {
        hear(
          puttsNext === 'no'
            ? { what: 'gross', value: { strokes: spoken } }
            : { what: 'putts', value: spoken },
        );
        if (puttsNext === 'once') puttsNext = 'no';
        i += 1;
      }
      continue;
    }

    const person = personAt(i);
    if (person) {
      if (person.id) hearPeople([person.id], i);
      else skipValue = true;
      i += person.length;
      continue;
    }

    if (!FILLERS.has(word) && word !== 'one') {
      if (pending.length > 0) notes.push(`Skipped "${word}".`);
      else stranger = word;
    }
    i += 1;
  }

  function numberAt(at: number): number | null {
    const word = words[at];
    const number = toNumber(word);
    if (number !== null) return number;
    const guess = soundsLikeNumber(word);
    if (guess === null) return null;
    if (isPutts(at + 1)) return guess; // "five to putts"
    if (pending.length === 0 || !personAtQuietly(at - 1)) return null;
    if (word === 'for' && toNumber(words[at + 1]) !== null && isPutts(at + 2)) return guess;
    // "JP for a birdie" and "JP to 5" are not numbers; "JP for, Paul 5" is.
    return startsValue(at + 1) || ['a', 'an', 'the'].includes(words[at + 1] ?? '') ? null : guess;
  }

  function personAtQuietly(at: number): boolean {
    const word = words[at];
    if (word === undefined) return false;
    return (
      ['i', 'me', 'myself'].includes(word) || findName(words, at) !== null || EVERYONE.has(word)
    );
  }

  /** "JP 4, bingo Paul 5": the point could belong to either. */
  function valueFollowsPerson(at: number): boolean {
    return startsValue(at + (findName(words, at)?.length ?? 1));
  }

  function nobodyBefore(at: number): boolean {
    let back = at - 1;
    while (['got', 'gets', 'won', 'wins', 'had', 'the', 'and'].includes(words[back] ?? ''))
      back -= 1;
    return (
      NOBODY.has(words[back] ?? '') ||
      (words[back] === 'one' && words[back - 1] === 'no') ||
      (words[at - 1] === 'and' && saidAwards.at(-1)?.who === null)
    );
  }

  function holeAt(at: number): { hole: number; length: number } | null {
    const word = words[at]!;
    if (words[at + 1] === 'hole' && ['this', 'next', 'last', 'previous'].includes(word)) {
      const { holes, currentHole } = round;
      const step = word === 'this' ? 0 : word === 'next' ? 1 : -1;
      const index = holes.indexOf(currentHole) + step + holes.length;
      return { hole: holes[index % holes.length]!, length: 2 };
    }
    let to = at;
    if (word === 'on' || word === 'at') to += 1;
    if (words[to] === 'the') to += 1;
    const named = words[to] === 'hole';
    if (named) to += 1;
    if (named && words[to] === 'number') to += 1;
    const ordinal = named ? null : toOrdinal(words[to]);
    if (ordinal !== null) {
      const length = to + 1 - at + Number(words[to + 1] === 'hole');
      return { hole: ordinal, length };
    }
    const number = toNumber(words[to]) ?? (named ? soundsLikeNumber(words[to]) : null);
    if (number === null) return null;
    const follows = words[to + 1] ?? '';
    if (!named && (word !== 'on' || PUTTS.has(follows) || ['over', 'under'].includes(follows)))
      return null;
    return { hole: number, length: to + 1 - at };
  }

  /** "Clear JP's score on 7", "remove Paul's putts". Returns where to read on. */
  function clearAt(from: number): number {
    const ids: string[] = [];
    let at = from;
    let what: 'gross' | 'putts' = 'gross';
    while (at < words.length) {
      const person = personAt(at);
      if (person) {
        if (person.id) ids.push(person.id);
        at += person.length;
      } else if (EVERYONE.has(words[at]!)) {
        ids.push(...round.groupPlayerIds);
        at += 1;
      } else if (PUTTS.has(words[at]!)) {
        what = 'putts';
        at += 1;
      } else if (['the', 'and', 'score', 'scores', 'for'].includes(words[at]!)) at += 1;
      else break;
    }
    if (ids.length === 0) problem('Whose score should be cleared?');
    else store(ids, { what, value: null });
    return at;
  }

  leavePending();
  if (loose) problem('I heard a score, but not whose it is.');
  if (openAwards.length > 0) problem(`Who won ${listNames(openAwards.map(awardName))}?`);
  if (stranger) notes.push(`Skipped "${stranger}".`);
  checkHoleUsed();

  const { entries, conflicts } = combine(said);
  for (const id of conflicts) problem(`I heard two different scores for ${nameOf(id)}.`);
  const awards = saidAwards.map((s): SpokenAward => ({
    kind: s.award,
    playerId: s.who,
    hole: s.hole ?? round.currentHole,
  }));
  for (const a of awards)
    if (awards.some((b) => b.kind === a.kind && b.hole === a.hole && b.playerId !== a.playerId))
      problem(`I heard two winners for ${awardName(a.kind)}.`);

  // Once some scores name a hole after them, the rest must too: "JP 4 on 7, Paul 5".
  const unplaced = [...said, ...saidAwards].filter((s) => s.hole === null);
  if (unplaced.length > 0 && lastHole !== null) {
    const names = [...new Set(unplaced.map((s) => (s.who === null ? 'nobody' : nameOf(s.who))))];
    problem(`Which hole is it for ${listNames(names)}?`);
  }
  if (words.length > 0 && entries.length === 0 && awards.length === 0 && problems.length === 0)
    problem('I didn\'t hear a score. Try "JP 4, Paul 5".');

  return { entries, awards: dedupe(awards), problems, notes: [...new Set(notes)] };

  function combine(all: readonly Said[]) {
    const byKey = new Map<string, SpokenEntry>();
    const conflicts = new Set<string>();
    // Named people first, so "everyone else" fills in only who is left.
    for (const s of [...all.filter((x) => !x.rest), ...all.filter((x) => x.rest)]) {
      const hole = s.hole ?? round.currentHole;
      const key = `${s.who}:${hole}`;
      const entry = byKey.get(key) ?? { playerId: s.who, hole };
      const old = entry[s.what];
      if (old === undefined) {
        if (s.what === 'gross') entry.gross = s.value;
        else entry.putts = s.value;
      } else if (!s.rest && JSON.stringify(old) !== JSON.stringify(s.value)) conflicts.add(s.who);
      byKey.set(key, entry);
    }
    return { entries: [...byKey.values()], conflicts };
  }
}

function dedupe(awards: SpokenAward[]): SpokenAward[] {
  return awards.filter(
    (a, i) => awards.findIndex((b) => b.kind === a.kind && b.hole === a.hole) === i,
  );
}
