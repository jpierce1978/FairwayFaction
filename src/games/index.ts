import { createGameRegistry, type GameRegistry } from './core/registry';
import { bestBallModule } from './best-ball';
import { bingoBangoBongoModule } from './bingo-bango-bongo';
import { modifiedStablefordModule } from './modified-stableford';
import { strokePlayModule } from './stroke-play';
import { lowTotalModule } from './sample/lowTotal';

export * from './core/registry';
export * from './core/engine';
export * from './core/types';
export { COMPLETE, incomplete } from './core/completion';

/**
 * Production registry. Module keys match the Games Library guide ids. Never edit
 * the rules of a released version: register the new version beside it.
 */
const PRODUCTION_MODULES = [
  strokePlayModule,
  modifiedStablefordModule,
  bestBallModule,
  bingoBangoBongoModule,
];

/** Whether a Games Library guide can be added to a round. */
export const isPlayable = (guideId: string): boolean =>
  PRODUCTION_MODULES.some((m) => m.key === guideId);

export function createProductionRegistry(): GameRegistry {
  return createGameRegistry(PRODUCTION_MODULES);
}

/** Development/test registry: production games plus the architecture-proving sample. */
export function createDevelopmentRegistry(): GameRegistry {
  return createGameRegistry([...PRODUCTION_MODULES, lowTotalModule]);
}
