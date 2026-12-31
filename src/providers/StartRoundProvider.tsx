import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { isPracticeData } from '@/dev/practiceRound';
import { COURSE_CATALOG, type CatalogCourse } from '@/domains/courses/catalog';
import {
  buildCourse,
  changeCourse,
  findCourses,
  noPars,
  type CourseMatches,
  type NewCourseInput,
  type Par,
  type SavedCourse,
} from '@/domains/courses/setup';
import {
  buildRound,
  emptySetup,
  guestPlayer,
  memberPlayer,
  resolveGuest,
  setupFromRound,
  splitNames,
  togglePlayer,
  validateSetup,
  type RoundSetup,
  type SetupPlayer,
} from '@/domains/rounds/setup';
import { playableGames, type PlayableGame } from '@/games/options';
import type { GameRegistry } from '@/games';
import {
  loadGameInstances,
  loadRoundContext,
} from '@/infrastructure/database/sqlite/repositories/roundContextLoader';
import type { RoundId } from '@/types/ids';
import type { ValidationIssue } from '@/types/validation';
import { systemClock } from '@/utils/clock';
import { generateId } from '@/utils/ids';
import { useAuth } from './AuthProvider';
import { useServices } from './ServicesProvider';

export interface StartRoundReady {
  status: 'ready';
  setup: RoundSetup;
  /** True when the setup came from the golfer's last round. */
  isRepeat: boolean;
  /** Favorites, recent and ready-made courses that match what was typed. */
  findCourses(typed: string): CourseMatches;
  /** Everyone who can be picked: the golfer, then their guests. */
  people: SetupPlayer[];
  games: PlayableGame[];
  registry: GameRegistry;
  /** What still stops the round from starting. */
  issues: ValidationIssue[];
  change(update: (setup: RoundSetup) => RoundSetup): void;
  /** One name, or several with commas. Returns why nobody was added, or null once all were. */
  addGuests(names: string): string | null;
  /** Picks a course nobody has entered: no pars, and without a name none is kept for later. */
  quickRound(numberOfHoles: 9 | 18, name: string): void;
  pickReadyMade(entry: CatalogCourse): void;
  setFavorite(course: SavedCourse, isFavorite: boolean): Promise<void>;
  /** Fills in the picked course's pars. Rejects, changing nothing, when they were not saved. */
  setPars(pars: readonly Par[], name?: string): Promise<void>;
  /** Saves the course on this phone and picks it. Rejects when it was not saved. */
  addCourse(input: NewCourseInput): Promise<void>;
  /** Saves the round. Rejects, changing nothing, when it was not saved. */
  start(): Promise<RoundId>;
}

export type StartRoundState =
  { status: 'loading' } | { status: 'error'; retry(): void } | StartRoundReady;

interface Loaded {
  setup: RoundSetup;
  isRepeat: boolean;
  courses: SavedCourse[];
  people: SetupPlayer[];
}

const StartRoundContext = createContext<StartRoundState | null>(null);

function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/**
 * Holds one round's setup while the golfer moves between the Start Round screens. Nothing is
 * a round until `start` commits it; leaving discards only the choices, never a saved course.
 */
export function StartRoundProvider({ children }: { children: ReactNode }) {
  const { db, courses, rounds, registry } = useServices();
  const { session, profile } = useAuth();
  const userId = session?.user.id ?? null;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const starting = useRef<Promise<RoundId> | null>(null);

  const me = useMemo(
    () =>
      userId && profile ? memberPlayer(userId, profile.displayName, profile.handicapIndex) : null,
    [profile, userId],
  );

  useEffect(() => {
    if (!me?.userId) return;
    const myId = me.userId;
    let active = true;
    const load = async (): Promise<Loaded> => {
      const real = <T,>(items: T[], id: (item: T) => string) =>
        items.filter((item) => !isPracticeData(id(item)));
      const savedCourses = real(await courses.list(), (c) => c.course.id);
      const guests = real(await rounds.listGuests(myId), (g) => g.id);
      const [last] = real(await rounds.listStartedBy(myId), (id) => id);
      const people = [me, ...guests.map((g) => guestPlayer(g.id, g.displayName))];
      const context = last ? await loadRoundContext(db, last) : null;
      const setup =
        last && context
          ? setupFromRound(context, await loadGameInstances(db, last), me, registry)
          : emptySetup(me);
      return { setup, isRepeat: context !== null, courses: savedCourses, people };
    };
    load().then(
      (next) => active && setLoaded(next),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [attempt, courses, db, me, registry, rounds]);

  const change = useCallback((update: (setup: RoundSetup) => RoundSetup) => {
    setLoaded((current) => current && { ...current, setup: update(current.setup) });
  }, []);

  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  const state = useMemo((): StartRoundState => {
    if (failed) return { status: 'error', retry };
    if (!loaded || !userId) return { status: 'loading' };
    const { setup, people } = loaded;
    const validation = validateSetup(setup, registry);
    const make = (input: NewCourseInput & { catalogKey?: string }) =>
      buildCourse(input, { generateId, timezone: deviceTimezone() });
    return {
      status: 'ready',
      setup,
      people,
      isRepeat: loaded.isRepeat,
      findCourses: (typed) => findCourses(loaded.courses, COURSE_CATALOG, typed),
      games: playableGames(registry),
      registry,
      issues: validation.valid ? [] : validation.issues,
      change,
      addGuests(names) {
        let next = { setup, people };
        for (const name of splitNames(names)) {
          const guest = resolveGuest(next.setup, next.people, name, generateId);
          if (!guest.ok) return guest.message;
          const { player } = guest;
          next = {
            setup: togglePlayer(next.setup, player),
            people: next.people.includes(player) ? next.people : [...next.people, player],
          };
        }
        setLoaded({ ...loaded, ...next });
        return null;
      },
      // Neither is saved until the round starts, so changing your mind leaves nothing behind.
      quickRound: (numberOfHoles, name) =>
        change((s) => ({
          ...s,
          course: make({ name, numberOfHoles, pars: noPars(numberOfHoles) }),
        })),
      pickReadyMade: ({ key, name, pars }) =>
        change((s) => ({
          ...s,
          course: make({ name, pars, catalogKey: key, numberOfHoles: pars.length === 9 ? 9 : 18 }),
        })),
      async setFavorite({ course }, isFavorite) {
        await courses.setFavorite(course.id, isFavorite);
        setLoaded(
          (current) =>
            current && {
              ...current,
              courses: current.courses.map((c) =>
                c.course.id === course.id ? { ...c, isFavorite } : c,
              ),
            },
        );
      },
      async setPars(pars, name) {
        const { course } = setup;
        if (!course) return;
        const saved = loaded.courses.some((c) => c.course.id === course.course.id);
        const next = saved
          ? await courses.change(course.course.id, { pars, name, changedBy: userId })
          : changeCourse(course, pars, name);
        setLoaded(
          (current) =>
            current && {
              ...current,
              setup: { ...current.setup, course: next },
              courses: current.courses.map((c) =>
                c.course.id === next.course.id ? { ...c, ...next } : c,
              ),
            },
        );
      },
      async addCourse(input) {
        const saved = await courses.create({
          ...input,
          timezone: deviceTimezone(),
          createdBy: userId,
        });
        setLoaded(
          (current) =>
            current && {
              ...current,
              courses: [...current.courses, saved],
              setup: {
                ...current.setup,
                course: { course: saved.course, holes: saved.holes },
              },
            },
        );
      },
      start() {
        const { course } = setup;
        if (!course) return Promise.reject(new Error('Choose a course.'));
        // A second tap while the first is saving joins it instead of starting another round.
        starting.current ??= rounds
          .startRound(
            buildRound({ ...setup, course }, { registry, userId, generateId, now: systemClock() }),
          )
          .catch((e: unknown) => {
            starting.current = null;
            throw e;
          });
        return starting.current;
      },
    };
  }, [change, courses, failed, loaded, registry, retry, rounds, userId]);

  return <StartRoundContext.Provider value={state}>{children}</StartRoundContext.Provider>;
}

export function useStartRound(): StartRoundState {
  const state = useContext(StartRoundContext);
  if (!state) throw new Error('useStartRound must be used inside <StartRoundProvider>');
  return state;
}
