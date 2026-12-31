import * as Network from 'expo-network';
import { createProductionRegistry, type GameRegistry } from '@/games';
import { createDevAuthService } from '@/infrastructure/auth/devAuthService';
import type { AuthService } from '@/infrastructure/auth/authService';
import { createSupabaseAuthService } from '@/infrastructure/auth/supabaseAuthService';
import { readConfig, isSupabaseConfigured } from '@/infrastructure/config';
import { openExpoDatabase } from '@/infrastructure/database/sqlite/expoAdapter';
import {
  devSessionMemory,
  getOrCreateDeviceId,
  getOrCreateDevUserId,
} from '@/infrastructure/database/sqlite/deviceId';
import { MIGRATIONS, runMigrations } from '@/infrastructure/database/sqlite';
import type { SqlDatabase } from '@/infrastructure/database/sqlite/types';
import { AwardRepository } from '@/infrastructure/database/sqlite/repositories/awardRepository';
import { CoursePointRepository } from '@/infrastructure/database/sqlite/repositories/coursePointRepository';
import { CourseRepository } from '@/infrastructure/database/sqlite/repositories/courseRepository';
import { FactionRepository } from '@/infrastructure/database/sqlite/repositories/factionRepository';
import { ProfileRepository } from '@/infrastructure/database/sqlite/repositories/profileRepository';
import { RoundRepository } from '@/infrastructure/database/sqlite/repositories/roundRepository';
import { ScoreRepository } from '@/infrastructure/database/sqlite/repositories/scoreRepository';
import { ShotRepository } from '@/infrastructure/database/sqlite/repositories/shotRepository';
import { StatisticsRepository } from '@/infrastructure/database/sqlite/repositories/statisticsRepository';
import { createSupabaseClient } from '@/infrastructure/database/supabase/client';
import {
  freeEntitlementService,
  type EntitlementService,
} from '@/infrastructure/entitlements/entitlements';
import { expoLocationService } from '@/infrastructure/location/expoLocationService';
import type { LocationService } from '@/infrastructure/location/locationService';
import { MutationQueue } from '@/infrastructure/sync/mutationQueue';
import { SyncService } from '@/infrastructure/sync/syncService';
import { unconfiguredTransport } from '@/infrastructure/sync/offlineTransport';
import type { ConnectivityMonitor } from '@/infrastructure/sync/types';
import type { DeviceId } from '@/types/ids';
import { generateId } from '@/utils/ids';

/** The app's composed infrastructure. Screens receive these through context, never construct them. */
export interface AppServices {
  db: SqlDatabase;
  deviceId: DeviceId;
  auth: AuthService;
  registry: GameRegistry;
  entitlements: EntitlementService;
  mutationQueue: MutationQueue;
  syncService: SyncService;
  profiles: ProfileRepository;
  courses: CourseRepository;
  factions: FactionRepository;
  coursePoints: CoursePointRepository;
  shots: ShotRepository;
  location: LocationService;
  rounds: RoundRepository;
  scores: ScoreRepository;
  awards: AwardRepository;
  statistics: StatisticsRepository;
}

const connectivity: ConnectivityMonitor = {
  async isOnline() {
    const state = await Network.getNetworkStateAsync();
    return state.isConnected === true && state.isInternetReachable !== false;
  },
};

export async function createAppServices(): Promise<AppServices> {
  const db = await openExpoDatabase();
  await runMigrations(db, MIGRATIONS);
  const deviceId = await getOrCreateDeviceId(db, generateId);

  const config = readConfig();
  const auth = isSupabaseConfigured(config)
    ? createSupabaseAuthService(createSupabaseClient(config))
    : createDevAuthService(
        (email) => getOrCreateDevUserId(db, email, generateId),
        undefined,
        devSessionMemory(db),
      );

  const registry = createProductionRegistry();
  const mutationQueue = new MutationQueue({ deviceId, generateId });
  const syncService = new SyncService({
    db,
    queue: mutationQueue,
    transport: unconfiguredTransport,
    connectivity,
  });

  return {
    db,
    deviceId,
    auth,
    registry,
    entitlements: freeEntitlementService,
    mutationQueue,
    syncService,
    profiles: new ProfileRepository(db, mutationQueue),
    courses: new CourseRepository(db, mutationQueue, generateId),
    factions: new FactionRepository(db, mutationQueue, generateId),
    coursePoints: new CoursePointRepository(db, generateId),
    shots: new ShotRepository(db, generateId),
    location: expoLocationService,
    rounds: new RoundRepository(db, mutationQueue, registry, generateId),
    scores: new ScoreRepository(db, mutationQueue, deviceId, generateId),
    awards: new AwardRepository(db, mutationQueue, deviceId, generateId),
    statistics: new StatisticsRepository(db),
  };
}
