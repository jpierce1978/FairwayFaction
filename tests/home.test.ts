import {
  STALE_AFTER_MS,
  buildHomeViewModel,
  formatWhen,
  greetingFor,
  type HomeData,
} from '@/domains/rounds/home';
import { asId } from '@/types/ids';

const NOW = new Date(2026, 9, 10, 9, 0, 0); // local time, Sat Oct 10 2026 9:00

const ACTIVE = asId<'RoundId'>('r1');
const homeData = (over: Partial<HomeData> = {}): HomeData => ({
  currentUser: { displayName: 'JP' },
  activeRound: null,
  nextRound: {
    scheduledRoundId: asId<'ScheduledRoundId'>('s1'),
    factionName: 'Saturday Golf',
    scheduledAt: new Date(2026, 9, 10, 13).toISOString(),
    courseName: 'Surrey Hills',
    playerCount: 13,
  },
  factions: [],
  recentRounds: [],
  lastUpdated: NOW.toISOString(),
  ...over,
});

describe('Home view model', () => {
  it('prioritizes an active round over the upcoming round', () => {
    const vm = buildHomeViewModel(
      homeData({
        activeRound: {
          roundId: ACTIVE,
          factionName: 'Saturday Golf',
          courseName: 'X',
          currentHole: 7,
        },
      }),
      NOW,
    );
    expect(vm.hero).toMatchObject({
      kind: 'ACTIVE_ROUND',
      roundId: ACTIVE,
      subtitle: 'Hole 7',
      title: 'Saturday Golf',
    });
  });
  it('shows the next round when nothing is active', () => {
    const vm = buildHomeViewModel(homeData(), NOW);
    expect(vm.hero).toMatchObject({
      kind: 'UPCOMING_ROUND',
      title: 'Saturday Golf',
      courseName: 'Surrey Hills',
      playerCount: 13,
    });
    expect(vm.hero.kind === 'UPCOMING_ROUND' && vm.hero.whenLabel).toBe('Today • 1:00 PM');
  });
  it('has an empty hero (empty state) with no rounds at all', () => {
    const data: HomeData = {
      ...homeData(),
      nextRound: null,
      activeRound: null,
      factions: [],
      recentRounds: [],
    };
    expect(buildHomeViewModel(data, NOW)).toMatchObject({
      hero: { kind: 'NONE' },
      factions: [],
      recentRounds: [],
    });
  });
  it('greets by display name and time of day', () => {
    expect(buildHomeViewModel(homeData(), NOW).greeting).toBe('Good morning, JP');
    expect(greetingFor(new Date(2026, 0, 1, 12))).toBe('Good afternoon');
    expect(greetingFor(new Date(2026, 0, 1, 18))).toBe('Good evening');
  });
  it('reports staleness only after the threshold (offline "Last updated" banner)', () => {
    const fresh = homeData();
    expect(buildHomeViewModel(fresh, NOW).staleSince).toBeNull();
    const old = {
      ...fresh,
      lastUpdated: new Date(NOW.getTime() - STALE_AFTER_MS - 1000).toISOString(),
    };
    expect(buildHomeViewModel(old, NOW).staleSince).toBe(old.lastUpdated);
  });
  it('labels non-today rounds with the weekday', () => {
    const tomorrow = new Date(2026, 9, 11, 13, 0);
    expect(formatWhen(tomorrow.toISOString(), NOW)).toBe('Sunday • 1:00 PM');
  });
});
