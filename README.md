# FairwayFaction

_Golf with your crew. Without the chaos._ A mobile app (Expo / React Native / TypeScript) for organizing and playing group golf:
persistent groups ("Factions"), recurring rounds, fast offline-first score entry, pluggable games, and settlement.

**Status: Milestone 1 (foundation), plus Start Round, offline Live Score entry, scoring engines, Finish Round and statistics.** Navigation shell, auth foundation,
local SQLite + migrations, Supabase schema + RLS, domain models, permissions, game-module architecture, sync queue, and tests. Games you can
play, alone or together in one round: Stroke Play, Modified Stableford, Team Best Ball (gross only) and Bingo Bango Bongo. Putts are optional. The GPS tab
shows distances to the green, using open map data or points the golfer marks, and tracks shots for typical club distances in Me → My Bag. More games, payments and cloud sync are later milestones.

```bash
npm install
npx expo start      # i = iOS, a = Android, or scan with Expo Go
npm run check       # typecheck + lint + tests
```

- Product & architecture source of truth: [docs/UX_SPEC.md](docs/UX_SPEC.md), [docs/SCREEN_CONTRACTS.md](docs/SCREEN_CONTRACTS.md), [docs/DOMAIN_MAP.md](docs/DOMAIN_MAP.md)
- How it is built: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- How to work on it: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- Why it is built that way: [docs/DECISIONS.md](docs/DECISIONS.md)
