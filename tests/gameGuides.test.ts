import { GAME_GUIDES, findGameGuide, searchGameGuides } from '../src/games/catalog/gameGuides';

describe('offline golf game discovery catalog', () => {
  it('has stable, unique guide IDs and complete rule/help fields', () => {
    expect(GAME_GUIDES).toHaveLength(11);
    expect(new Set(GAME_GUIDES.map((game) => game.id)).size).toBe(GAME_GUIDES.length);
    for (const game of GAME_GUIDES) {
      expect(game.guideVersion).toBe(1);
      expect(game.title.length).toBeGreaterThan(2);
      expect(game.summary.length).toBeGreaterThan(12);
      expect(game.setup.length).toBeGreaterThan(0);
      expect(game.howToPlay.length).toBeGreaterThan(0);
      expect(game.scoring.length).toBeGreaterThan(15);
      expect(game.winning.length).toBeGreaterThan(12);
      expect(game.example.length).toBeGreaterThan(10);
      expect(game.requiredInputs.length).toBeGreaterThan(0);
    }
  });

  it('returns a guide by stable ID and no guide for unknown IDs', () => {
    expect(findGameGuide('skins')?.title).toBe('Skins');
    expect(findGameGuide('unknown')).toBeUndefined();
  });

  it('supports category and case-insensitive text search', () => {
    expect(searchGameGuides('sTaBlEfOrD').map((game) => game.id)).toEqual(['modified-stableford']);
    expect(searchGameGuides('', 'team').map((game) => game.id)).toEqual([
      'four-ball',
      'best-ball',
      'scramble',
      'vegas',
    ]);
    expect(searchGameGuides('not-a-golf-game')).toEqual([]);
  });

  it('never advertises event-driven games as calculated from strokes alone', () => {
    for (const id of ['wolf', 'bingo-bango-bongo']) {
      const game = findGameGuide(id);
      expect(game?.calculationMode).toBe('needs-extra-input');
      expect(game?.requiredInputs).toContain(id === 'wolf' ? 'partner-choices' : 'hole-events');
    }
  });

  it('distinguishes scramble team strokes from individual own-ball formats', () => {
    expect(findGameGuide('scramble')?.caveat).toMatch(/team scorecard/i);
    expect(findGameGuide('best-ball')?.summary).toMatch(/own ball/i);
  });

  it('separates official Four-Ball from the configurable team variant, and finds both', () => {
    for (const query of ['Four-Ball', 'four ball']) {
      expect(searchGameGuides(query).map((game) => game.id)).toEqual(['four-ball', 'best-ball']);
    }
    expect(findGameGuide('four-ball')?.suggestedPlayers).toBe('2 per side');
    expect(findGameGuide('best-ball')?.title).toBe('Team Best Ball / Two Low Balls');
  });

  it('treats a blank query as everything and a punctuation-only query as no match', () => {
    expect(searchGameGuides('  ')).toHaveLength(GAME_GUIDES.length);
    expect(searchGameGuides('???')).toEqual([]);
  });
});
