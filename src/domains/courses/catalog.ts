/**
 * Courses that come with the app, so nobody types in their pars. Only pars that were checked
 * against the named source are here: no tees, ratings, handicaps or positions. The keys are shared
 * with the green positions used by GPS and must not change.
 */
export interface CatalogCourse {
  key: string;
  name: string;
  /** Par by hole, starting with hole 1. */
  pars: readonly number[];
  source: {
    /** Finishes the sentence "Pars from ...". */
    name: string;
    url: string;
    /** The club's own numbers. Anything else has to be checked against the printed scorecard. */
    official: boolean;
  };
}

export const COURSE_CATALOG: readonly CatalogCourse[] = [
  {
    key: 'moore',
    name: 'Moore Golf & Athletic Club',
    pars: [5, 3, 4, 3, 4, 4, 4, 5, 4, 5, 4, 3, 4, 3, 4, 5, 4, 4],
    source: { name: "the club's website", url: 'https://www.mooregolfac.com/golf', official: true },
  },
  {
    key: 'surrey-hills',
    name: 'Surrey Hills',
    pars: [4, 3, 5, 4, 5, 3, 4, 4, 4, 4, 4, 4, 3, 4, 4, 3, 4, 5],
    source: {
      name: 'TheGrint',
      url: 'https://thegrint.com/golf-courses/us/oklahoma/the-golf-club-at-surrey-hills/surrey-hills',
      official: false,
    },
  },
];

/** "Pars from TheGrint. Check them against the scorecard." Null for a course a golfer entered. */
export function describeSource(catalogKey: string | undefined): string | null {
  const source = COURSE_CATALOG.find((c) => c.key === catalogKey)?.source;
  if (!source) return null;
  return `Pars from ${source.name}.${source.official ? '' : ' Check them against the scorecard.'}`;
}
