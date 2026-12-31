import type { LocationFix } from '@/domains/courses/gps';

export interface LocationAccess {
  /** 'ask' until the golfer has answered; 'denied' can only be changed in the phone's settings. */
  status: 'granted' | 'ask' | 'denied';
  /** False when the phone shares only a rough area, which is useless for golf. */
  precise: boolean;
}

/** The phone's position, only while the app is open. Nothing above this layer imports expo-location. */
export interface LocationService {
  /** False when location is switched off for the whole phone. */
  isSwitchedOn(): Promise<boolean>;
  access(): Promise<LocationAccess>;
  /** Shows the phone's own permission question. */
  requestAccess(): Promise<LocationAccess>;
  /** Reports the position about once a second until the returned function is called. */
  watch(onFix: (fix: LocationFix) => void, onError: () => void): Promise<() => void>;
}
