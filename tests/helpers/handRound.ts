import type { HoleAwards } from './handScorer';
import { PARS } from './scoring';

/** One foursome's round. Par 36 out, 36 in. Its totals were added up on paper, not by any code. */
export const HAND_CARDS = {
  JP: [5, 4, 3, 6, 4, 5, 3, 5, 4, 4, 5, 3, 5, 4, 6, 2, 5, 4], // 39 + 38 = 77
  Paul: [4, 5, 4, 5, 5, 4, 3, 6, 5, 5, 4, 4, 6, 4, 4, 3, 5, 5], // 41 + 40 = 81
  Ann: [4, 4, 2, 5, 4, 4, 4, 5, 5, 4, 4, 3, 4, 5, 4, 3, 6, 4], // 37 + 37 = 74
  Leah: [6, 4, 3, 7, 4, 4, 5, 5, 4, 3, 8, 3, 5, 4, 4, 3, 5, 5], // 42 + 40 = 82
};
// Bingo: JP on odd holes, Ann on even. Bango: Paul on the front, Leah on 10 to 17, nobody on 18.
// Bongo: Ann on every hole but the last, which is JP's. JP 10, Paul 9, Ann 26, Leah 8.
export const HAND_AWARDS = PARS.map((_, i): HoleAwards => ({
  FIRST_ON_GREEN: i % 2 === 0 ? 'JP' : 'Ann',
  CLOSEST_TO_PIN: i < 9 ? 'Paul' : i < 17 ? 'Leah' : null,
  FIRST_IN_HOLE: i < 17 ? 'Ann' : 'JP',
}));
