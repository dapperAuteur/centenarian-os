'use client';

// The clock behind the workout timers. It runs from the time Start was
// pressed, not from a count of ticks, so it stays right when the phone locks
// or the tab is in the background. Pause banks the time so far.

import { useCallback, useEffect, useRef, useState } from 'react';
import { beep, keepScreenOn, unlockSound, vibrate } from '@/lib/workouts/beeper';
import type { TimerPosition } from '@/lib/workouts/blocks';

export function useStopwatch() {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [banked, setBanked] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt == null) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [startedAt]);

  const elapsed = banked + (startedAt == null ? 0 : Math.max(0, (now - startedAt) / 1000));
  const running = startedAt != null;

  const start = useCallback(() => {
    unlockSound();
    const t = Date.now();
    setNow(t);
    setStartedAt(t);
  }, []);
  const pause = useCallback(() => {
    setBanked((b) => b + (startedAt == null ? 0 : Math.max(0, (Date.now() - startedAt) / 1000)));
    setStartedAt(null);
  }, [startedAt]);
  const reset = useCallback(() => {
    setBanked(0);
    setStartedAt(null);
  }, []);

  return { elapsed, running, start, pause, reset };
}

/** Keeps the screen on while `active`, asking again when the page comes back into view. */
export function useScreenOn(active: boolean) {
  useEffect(() => {
    if (!active) return;
    let release: () => void = () => {};
    let cancelled = false;
    const request = () => {
      keepScreenOn().then((r) => {
        if (cancelled) r();
        else release = r;
      });
    };
    request();
    const onVisible = () => {
      if (document.visibilityState === 'visible') request();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      release();
    };
  }, [active]);
}

/**
 * Beeps at 3, 2 and 1 seconds left in a step, a longer beep (and a buzz) when
 * a step changes, and a long one when the timer ends. Each cue sounds once.
 */
export function useTimerCues(position: TimerPosition, running: boolean, soundOn: boolean) {
  const last = useRef<{ index: number; secondsLeft: number }>({ index: -1, secondsLeft: -1 });
  useEffect(() => {
    if (!running) {
      last.current = { index: position.index, secondsLeft: position.secondsLeft };
      return;
    }
    const prev = last.current;
    if (position.index !== prev.index) {
      if (position.done) {
        if (soundOn) beep('done');
        vibrate([200, 100, 200, 100, 400]);
      } else if (prev.index !== -1) {
        if (soundOn) beep('switch');
        vibrate(250);
      }
    } else if (position.secondsLeft !== prev.secondsLeft && position.secondsLeft <= 3 && position.secondsLeft >= 1) {
      if (soundOn) beep('tick');
    }
    last.current = { index: position.index, secondsLeft: position.secondsLeft };
  }, [position.index, position.secondsLeft, position.done, running, soundOn]);
}
