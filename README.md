# FairwayFaction

_Golf with your crew. Without the chaos._ A mobile app (Expo / React Native / TypeScript) for organizing and playing group golf:
persistent groups ("Factions"), recurring rounds, fast offline-first score entry, pluggable games, and settlement.

**Status: Milestone 1 (foundation), plus Start Round, offline Live Score entry and scoring engines.** Navigation shell, auth foundation,
local SQLite + migrations, Supabase schema + RLS, domain models, permissions, game-module architecture, sync queue, and tests. Games you can
play: Stroke Play, Modified Stableford and Team Best Ball (gross only). Finishing a round, statistics, more games,
GPS, payments and cloud sync are later milestones.

```bash
npm install
npx expo start      # i = iOS, a = Android, or scan with Expo Go
npm run check       # typecheck + lint + tests
```

- Product & architecture source of truth: [docs/UX_SPEC.md](docs/UX_SPEC.md), [docs/SCREEN_CONTRACTS.md](docs/SCREEN_CONTRACTS.md), [docs/DOMAIN_MAP.md](docs/DOMAIN_MAP.md)
- How it is built: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- How to work on it: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- Why it is built that way: [docs/DECISIONS.md](docs/DECISIONS.md)
