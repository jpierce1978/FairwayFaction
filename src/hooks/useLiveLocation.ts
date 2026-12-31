import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { LocationFix } from '@/domains/courses/gps';
import { useServices } from '@/providers/ServicesProvider';

export type LiveLocation =
  | { status: 'checking' | 'ask' | 'denied' | 'switchedOff' | 'failed' }
  | { status: 'on'; fix: LocationFix | null; precise: boolean };

/**
 * The golfer's position while the screen is showing. It stops when they leave the screen or the
 * app, so GPS uses no battery during the rest of the round, and it never asks for permission
 * until `turnOn` is called.
 */
export function useLiveLocation() {
  const { location } = useServices();
  const [state, setState] = useState<LiveLocation>({ status: 'checking' });
  const [now, setNow] = useState(() => Date.now());
  /** Changes whenever listening starts or stops, so late answers from before are ignored. */
  const turn = useRef(0);
  const stopWatching = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    turn.current += 1;
    stopWatching.current?.();
    stopWatching.current = null;
  }, []);

  const start = useCallback(
    async (ask: boolean) => {
      stop();
      const mine = turn.current;
      const isCurrent = () => mine === turn.current;
      const fail = () => {
        if (!isCurrent()) return;
        stop();
        setState({ status: 'failed' });
      };
      try {
        const switchedOn = await location.isSwitchedOn();
        if (!isCurrent()) return;
        if (!switchedOn) return setState({ status: 'switchedOff' });
        const access = await (ask ? location.requestAccess() : location.access());
        if (!isCurrent()) return;
        if (access.status !== 'granted') return setState({ status: access.status });
        setState({ status: 'on', fix: null, precise: access.precise });
        const stopThis = await location.watch((fix) => {
          if (!isCurrent()) return;
          setNow(Date.now());
          setState({ status: 'on', fix, precise: access.precise });
        }, fail);
        if (isCurrent()) stopWatching.current = stopThis;
        else stopThis();
      } catch {
        fail();
      }
    },
    [location, stop],
  );

  useFocusEffect(
    useCallback(() => {
      void start(false);
      const subscription = AppState.addEventListener('change', (next) => {
        if (next === 'background') stop();
        // Also how a golfer comes back from the phone's settings.
        else if (next === 'active' && !stopWatching.current) void start(false);
      });
      return () => {
        subscription.remove();
        stop();
      };
    }, [start, stop]),
  );

  // Lets a position go stale on screen even when no new one arrives.
  const isOn = state.status === 'on';
  useEffect(() => {
    if (!isOn) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isOn]);

  return {
    live: state,
    now,
    turnOn: useCallback(() => void start(true), [start]),
    retry: useCallback(() => void start(false), [start]),
  };
}
