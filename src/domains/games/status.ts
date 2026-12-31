import { calculateGames } from '@/games/core/engine';
import type { GameRegistry } from '@/games/core/registry';
import type { RoundContext } from '@/games/core/types';
import type { AwardPrompt } from '@/domains/scoring/awards';
import type { GameInstance } from './types';

/** One game's extra questions for every hole, beside the strokes. */
export interface GameAwards {
  game: string;
  prompts: readonly AwardPrompt[];
}

/** What the round's games need picked on each hole. An award two games share is asked for once. */
export function awardsNeeded(
  registry: GameRegistry,
  instances: readonly GameInstance[],
): GameAwards[] {
  const asked = new Set<string>();
  return instances.flatMap(({ gameDefinitionKey: key, gameDefinitionVersion: version }) => {
    if (!registry.has(key, version)) return [];
    const module = registry.get(key, version);
    const prompts = (module.awards ?? []).filter((p) => !asked.has(p.kind));
    prompts.forEach((p) => asked.add(p.kind));
    return prompts.length > 0 ? [{ game: module.name, prompts }] : [];
  });
}

/** One line of the game status strip (UX_SPEC §25). */
export interface GameStatusLine {
  id: string;
  name: string;
  status: string;
}

/**
 * Condensed standings, in the modules' own words. Games are derived from scores, so a game
 * that cannot be calculated reports itself here and never gets in the way of scoring.
 */
export function buildGameStatus(
  registry: GameRegistry,
  context: RoundContext,
  instances: readonly GameInstance[],
): GameStatusLine[] {
  return instances.map((instance) => {
    const { gameDefinitionKey: key, gameDefinitionVersion: version } = instance;
    const name = registry.has(key, version) ? registry.get(key, version).name : 'Game';
    const line = (status: string): GameStatusLine => ({ id: instance.id, name, status });
    try {
      const [outcome] = calculateGames(registry, context, [instance]);
      if (outcome?.status === 'UNAVAILABLE') return line('Needs a newer version of the app');
      if (outcome?.status === 'INVALID') return line('Needs its setup checked');
      return line(outcome?.summary?.headline ?? 'No standings yet');
    } catch {
      return line("Couldn't calculate. Scores are not affected.");
    }
  });
}
