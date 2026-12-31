/**
 * Turns dictated text into words, numbers and people. Deterministic and offline: the same words
 * always mean the same thing, and anything unsure is reported instead of guessed.
 */

export interface Person {
  id: string;
  name: string;
}

const NUMBER_WORDS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' ',
  );
const ORDINAL_WORDS =
  'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth'.split(
    ' ',
  );
/** What dictation writes when it hears a number next to a name: "JP for", "team to". */
const SOUNDS_LIKE_NUMBER: Record<string, number> = { to: 2, too: 2, for: 4, fore: 4, ate: 8 };

/** Lower-case words without accents, punctuation or possessives: "J.P.'s 4, Paul-5" → jp 4 paul 5. */
export function toWords(text: string): string[] {
  const plain = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\b([a-z])\.(?=[a-z]\b)/g, '$1')
    .replace(/([a-z])\.?'s\b/g, '$1')
    .replace(/'/g, '');
  return plain.match(/\d+(?:st|nd|rd|th)\b|\d+|\p{L}+/gu) ?? [];
}

export function toNumber(word: string | undefined): number | null {
  if (word === undefined) return null;
  if (/^\d+$/.test(word)) return Number(word);
  const n = NUMBER_WORDS.indexOf(word);
  return n === -1 ? null : n;
}

export function toOrdinal(word: string | undefined): number | null {
  const digits = word?.match(/^(\d+)(?:st|nd|rd|th)$/)?.[1];
  if (digits) return Number(digits);
  const n = word === undefined ? -1 : ORDINAL_WORDS.indexOf(word);
  return n === -1 ? null : n + 1;
}

export const soundsLikeNumber = (word: string | undefined): number | null =>
  (word !== undefined && SOUNDS_LIKE_NUMBER[word]) || null;

export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + Number(a[i - 1] !== b[j - 1]),
      );
    }
    row = next;
  }
  return row[b.length]!;
}

/** Rough sound of a name, so "Lia" can stand for "Leah" and "Enrike" for "Enrique". */
function soundOf(word: string): string {
  const s = word
    .replace(/ph/g, 'f')
    .replace(/qu|q|ck|c/g, 'k')
    .replace(/z/g, 's')
    .replace(/(.)\1+/g, '$1');
  return s.slice(0, 1) + s.slice(1).replace(/[aeiouyhw]/g, '');
}

function soundsAlike(heard: string, name: string): boolean {
  if (heard.length < 3 || name.length < 3) return false;
  const distance = editDistance(heard, name);
  const longest = Math.max(heard.length, name.length);
  if (soundOf(heard) === soundOf(name) && longest >= 4) return distance <= 2;
  return distance === 1 && longest >= 5;
}

export interface FoundName {
  /** More than one when the words fit several people. */
  ids: string[];
  /** How many words the name took. */
  length: number;
  /** The word that was heard, when it only sounds like the name. */
  heard: string | null;
}

export type NameFinder = (words: readonly string[], at: number) => FoundName | null;

/**
 * Finds people by full name, first name, last name or initials. A full name beats a part of
 * someone else's. `reserved` words are golf talk, so they are never taken for a misheard name.
 */
export function nameFinder(
  people: readonly Person[],
  reserved: (word: string) => boolean,
): NameFinder {
  const full = new Map<string, Set<string>>();
  const partial = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, alias: string, id: string) =>
    map.set(alias, (map.get(alias) ?? new Set()).add(id));
  let longest = 1;
  for (const { id, name } of people) {
    const words = toWords(name);
    if (words.length === 0) continue;
    longest = Math.max(longest, words.length, 3);
    add(full, words.join(' '), id);
    if (/^[A-Z]{2,3}$/.test(name.trim())) add(full, [...words[0]!].join(' '), id);
    if (words.length > 1) {
      const initials = words.map((w) => w[0]).join('');
      for (const part of [words[0]!, words.at(-1)!, initials])
        if (part.length > 1 && !reserved(part)) add(partial, part, id);
    }
  }
  const single = [...full, ...partial].filter(([alias]) => !alias.includes(' '));

  return (words, at) => {
    for (let length = Math.min(longest, words.length - at); length > 0; length--) {
      const said = words.slice(at, at + length).join(' ');
      const ids = full.get(said) ?? partial.get(said);
      if (ids) return { ids: [...ids], length, heard: null };
    }
    const heard = words[at];
    if (heard === undefined || reserved(heard) || /\d/.test(heard)) return null;
    const ids = new Set(single.filter(([a]) => soundsAlike(heard, a)).flatMap(([, s]) => [...s]));
    return ids.size > 0 ? { ids: [...ids], length: 1, heard } : null;
  };
}

/** "JP", "JP and Paul", "JP, Paul and Leah". */
export function listNames(names: readonly string[], joiner = 'and'): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} ${joiner} ${names.at(-1)}`;
}
