import * as Location from 'expo-location';
import { validGpsPoint, type LocationFix } from '@/domains/courses/gps';
import type { LocationAccess, LocationService } from './locationService';

function toAccess(response: Location.LocationPermissionResponse): LocationAccess {
  return {
    status: response.granted ? 'granted' : response.canAskAgain ? 'ask' : 'denied',
    precise: response.ios?.accuracy !== 'reduced' && response.android?.accuracy !== 'coarse',
  };
}

/** Null for a reading the phone itself marks as invalid. */
export function toFix({ coords, timestamp }: Location.LocationObject): LocationFix | null {
  const point = { latitude: coords.latitude, longitude: coords.longitude };
  if (!validGpsPoint(point) || !Number.isFinite(timestamp)) return null;
  const { accuracy } = coords;
  const known = accuracy !== null && Number.isFinite(accuracy) && accuracy >= 0;
  return { point, measuredAtMs: timestamp, horizontalAccuracyMeters: known ? accuracy : null };
}

export const expoLocationService: LocationService = {
  isSwitchedOn: () => Location.hasServicesEnabledAsync(),
  access: async () => toAccess(await Location.getForegroundPermissionsAsync()),
  requestAccess: async () => toAccess(await Location.requestForegroundPermissionsAsync()),
  async watch(onFix, onError) {
    const subscription = await Location.watchPositionAsync(
      // No minimum distance: a golfer standing over the ball must keep getting fresh positions.
      { accuracy: Location.Accuracy.Highest, timeInterval: 1000, distanceInterval: 0 },
      (location) => {
        const fix = toFix(location);
        if (fix) onFix(fix);
      },
      onError,
    );
    return () => subscription.remove();
  },
};
