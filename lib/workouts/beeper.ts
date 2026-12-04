// lib/workouts/beeper.ts
// Beeps, vibration and keeping the screen awake for the workout timers.
// Browser only. Browsers start sound only after a tap, so a timer's Start
// button calls unlockSound() first. Safari on iPhone does not let web pages
// vibrate; there the timers beep only.

type AudioContextClass = typeof AudioContext;

let context: AudioContext | null = null;

function audioContextClass(): AudioContextClass | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** Call from a tap (Start): makes later beeps possible. */
export function unlockSound(): void {
  const Ctx = audioContextClass();
  if (!Ctx) return;
  try {
    if (!context) context = new Ctx();
    if (context.state === 'suspended') void context.resume();
  } catch {
    context = null;
  }
}

/** One beep: a short tick for a countdown, a longer higher one for a switch. */
export function beep(kind: 'tick' | 'switch' | 'done' = 'tick'): void {
  if (!context) return;
  try {
    const tone = kind === 'tick' ? { freq: 660, ms: 120 } : kind === 'switch' ? { freq: 990, ms: 350 } : { freq: 880, ms: 700 };
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = 'sine';
    osc.frequency.value = tone.freq;
    const start = context.currentTime;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.35, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + tone.ms / 1000);
    osc.connect(gain).connect(context.destination);
    osc.start(start);
    osc.stop(start + tone.ms / 1000 + 0.02);
  } catch {
    // Sound is a nicety; the screen still shows the time.
  }
}

export function vibrate(pattern: number | number[]): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & { vibrate?: (p: number | number[]) => boolean };
  try {
    nav.vibrate?.(pattern);
  } catch {
    // not supported
  }
}

interface WakeLockSentinelLike {
  release(): Promise<void>;
}

/** Keeps the screen on while a timer runs, where the browser allows it. Returns a release function. */
export async function keepScreenOn(): Promise<() => void> {
  if (typeof navigator === 'undefined') return () => {};
  const nav = navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } };
  if (!nav.wakeLock) return () => {};
  try {
    const sentinel = await nav.wakeLock.request('screen');
    return () => {
      void sentinel.release().catch(() => {});
    };
  } catch {
    return () => {};
  }
}

const SOUND_KEY = 'centos.workouts.timerSound';
const ADVANCE_KEY = 'centos.workouts.autoAdvance';

function readFlag(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const value = window.localStorage.getItem(key);
    return value == null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // private mode: the choice lasts for this visit only
  }
}

/** Timer sound on or off, kept on this device. On unless turned off. */
export const timerSoundOn = (): boolean => readFlag(SOUND_KEY, true);
export const setTimerSound = (on: boolean): void => writeFlag(SOUND_KEY, on);

/** After Done, go to the next exercise on its own. Kept on this device; on unless turned off. */
export const autoAdvanceOn = (): boolean => readFlag(ADVANCE_KEY, true);
export const setAutoAdvance = (on: boolean): void => writeFlag(ADVANCE_KEY, on);
