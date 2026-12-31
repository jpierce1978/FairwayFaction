import * as Speech from 'expo-speech';

/** Speaks with the phone's own voice. `onEnd` runs once, whether it finished, was stopped or failed. */
export function sayAloud(text: string, onEnd: (result: 'done' | 'failed') => void): void {
  let ended = false;
  const end = (result: 'done' | 'failed') => () => {
    if (ended) return;
    ended = true;
    onEnd(result);
  };
  try {
    Speech.speak(text, {
      language: 'en-US',
      onDone: end('done'),
      onStopped: end('done'),
      onError: end('failed'),
    });
  } catch {
    end('failed')();
  }
}

export function stopTalking(): void {
  Speech.stop().catch(() => undefined);
}
