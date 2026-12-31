import type { JsonObject } from '@/types/common';
import { BEST_BALL_KEY, DEFAULT_BEST_BALL_CONFIG, TWO_LOW_BALLS_CONFIG } from './best-ball';
import { BINGO_BANGO_BONGO_KEY, DEFAULT_BINGO_BANGO_BONGO_CONFIG } from './bingo-bango-bongo';
import type { GameRegistry } from './core/registry';
import type { AnyGameModule } from './core/types';
import {
  DEFAULT_MODIFIED_STABLEFORD_CONFIG,
  MODIFIED_STABLEFORD_KEY,
  TRADITIONAL_POINTS,
} from './modified-stableford';
import { DEFAULT_STROKE_PLAY_CONFIG, STROKE_PLAY_KEY } from './stroke-play';

/** One ready-made way to play a game. The round stores the full configuration, never the id. */
export interface GameOption {
  id: string;
  label: string;
  detail: string;
  configuration: JsonObject;
}

const option = (id: string, label: string, detail: string, configuration: object): GameOption => ({
  id,
  label,
  detail,
  configuration: configuration as JsonObject,
});

/** The first option of each game is its default. */
const OPTIONS: Record<string, [GameOption, ...GameOption[]]> = {
  [STROKE_PLAY_KEY]: [
    option(
      'overall',
      'Whole round',
      'Lowest total for the round wins.',
      DEFAULT_STROKE_PLAY_CONFIG,
    ),
  ],
  [MODIFIED_STABLEFORD_KEY]: [
    option(
      'modified',
      'Modified points',
      'Eagle 6, birdie 4, par 2, bogey 0, double bogey −2, and −2 more per extra stroke.',
      DEFAULT_MODIFIED_STABLEFORD_CONFIG,
    ),
    option(
      'traditional',
      'Traditional points',
      'Eagle 4, birdie 3, par 2, bogey 1, double bogey or worse 0.',
      { ...DEFAULT_MODIFIED_STABLEFORD_CONFIG, points: TRADITIONAL_POINTS },
    ),
  ],
  [BEST_BALL_KEY]: [
    option(
      'one-ball',
      'One best ball',
      "Each team's lowest score on every hole counts, over the whole round.",
      DEFAULT_BEST_BALL_CONFIG,
    ),
    option(
      'two-balls',
      'Two best balls, added together',
      "Each team's two lowest scores on every hole count, over the whole round.",
      { ...DEFAULT_BEST_BALL_CONFIG, ballsCounted: 2 },
    ),
    option(
      'two-low-balls-by-nine',
      'Two low balls, front and back',
      'Lowest ball and second lowest ball are separate wins on each nine. Ties go to the last 6, 3, then 1 holes.',
      TWO_LOW_BALLS_CONFIG,
    ),
  ],
  [BINGO_BANGO_BONGO_KEY]: [
    option(
      'standard',
      'One point each',
      'Three points on every hole. Most points in your group wins.',
      DEFAULT_BINGO_BANGO_BONGO_CONFIG,
    ),
    option(
      'sweep-doubles',
      'Double for all three',
      'The same, but winning all three points on a hole earns 6 instead of 3.',
      { ...DEFAULT_BINGO_BANGO_BONGO_CONFIG, sweepDoubles: true },
    ),
  ],
};

export interface PlayableGame {
  module: AnyGameModule;
  options: [GameOption, ...GameOption[]];
}

/** Registered games that can be set up on a phone. Development samples have no options, so they are left out. */
export function playableGames(registry: GameRegistry): PlayableGame[] {
  return registry.list().flatMap((module) => {
    const options = OPTIONS[module.key];
    return options ? [{ module, options }] : [];
  });
}

/** The option a stored configuration came from, or undefined when no current option plays by exactly those rules. */
export function optionForConfiguration(
  options: readonly GameOption[],
  configuration: JsonObject,
): GameOption | undefined {
  const stored = JSON.stringify(configuration);
  return options.find((o) => JSON.stringify(o.configuration) === stored);
}
