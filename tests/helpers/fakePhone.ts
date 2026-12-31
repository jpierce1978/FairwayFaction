import { act, waitFor } from 'expo-router/testing-library';
import type { GpsPoint, LocationFix } from '@/domains/courses/gps';
import type { LocationAccess } from '@/infrastructure/location/locationService';

/** A phone whose position the test moves by hand. */
export class FakePhone {
  switchedOn = true;
  granted: LocationAccess = { status: 'granted', precise: true };
  answer: LocationAccess = this.granted;
  asked = 0;
  listeners = new Set<{ onFix: (fix: LocationFix) => void; onError: () => void }>();
  isSwitchedOn = async () => this.switchedOn;
  access = async () => this.granted;
  requestAccess = async () => {
    this.asked += 1;
    this.granted = this.answer;
    return this.answer;
  };
  watch = async (onFix: (fix: LocationFix) => void, onError: () => void) => {
    const listener = { onFix, onError };
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  async standAt(point: GpsPoint, horizontalAccuracyMeters: number | null = 4, ageMs = 0) {
    await waitFor(() => expect(this.listeners.size).toBe(1));
    await act(async () =>
      this.listeners.forEach((l) =>
        l.onFix({ point, horizontalAccuracyMeters, measuredAtMs: Date.now() - ageMs }),
      ),
    );
  }
}
