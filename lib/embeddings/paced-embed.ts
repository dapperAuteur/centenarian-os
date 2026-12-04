// lib/embeddings/paced-embed.ts
// One pacing and retry step for Gemini embedding calls, shared by the help-article sync
// (lib/help/sync-help-articles.ts) and the lesson-embedding sync (lib/academy/lesson-embeddings.ts).
// syncAllKnowledge (lib/admin/syncKnowledge.ts) makes ONE pacer and hands it to both, and runs them
// one after the other, so their Gemini calls never overlap and the gap between any two call starts
// holds across both.
//
// Rules (unchanged from the help sync, plan of centenarian-os task 99):
//   - every call, retries included, waits for the previous call's start plus minIntervalMs;
//   - a 429 or 503 (EmbedError.retryable) is retried with exponential backoff and jitter, honoring
//     the wait the API asked for (Retry-After or Gemini's retryDelay), capped at maxDelayMs;
//   - a per-day quota 429 is created with retryable: false and is not retried;
//   - anything else is thrown at once.
//
// No '@/' imports, so it loads under `node --test --experimental-strip-types`.

/**
 * An embedding call that failed. `status` is the HTTP status, if any. `retryAfterMs` is how long the
 * API asked us to wait (a Retry-After header or Gemini's retryDelay). `retryable` defaults to true for
 * 429 and 503 only; set it to false for a 429 that will not clear soon (a daily quota).
 */
export class EmbedError extends Error {
  status?: number;
  retryAfterMs?: number;
  retryable: boolean;
  constructor(message: string, opts: { status?: number; retryAfterMs?: number; retryable?: boolean } = {}) {
    super(message);
    this.name = 'EmbedError';
    this.status = opts.status;
    this.retryAfterMs = opts.retryAfterMs;
    this.retryable = opts.retryable ?? (opts.status === 429 || opts.status === 503);
  }
}

/**
 * Pacing and retry. The defaults are deliberately slow, not a statement of Gemini's limit: the real
 * embedding limit is per Google Cloud project and tier, shown on the project's quota page (AI Studio
 * "Rate limit", or Google Cloud console > IAM & Admin > Quotas for the Generative Language API).
 */
export interface PaceOptions {
  /** Minimum gap between the starts of any two calls, retries included. Default 1000 (at most 60 a minute). */
  minIntervalMs?: number;
  /** Total tries per call, the first included. Default 5. */
  maxAttempts?: number;
  /** First backoff; doubles each retry, with jitter. Default 2000. */
  baseDelayMs?: number;
  /** Longest single wait, also the cap on a Retry-After. Default 30000. */
  maxDelayMs?: number;
  /** Test hooks. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
}

/** Runs one embedding call through the shared pace and retry rules. */
export type EmbedPacer = <T>(call: () => Promise<T>) => Promise<T>;

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createEmbedPacer(options: PaceOptions = {}): EmbedPacer {
  const minIntervalMs = Math.max(0, options.minIntervalMs ?? 1000);
  const maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? 5));
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 2000);
  const maxDelayMs = Math.max(0, options.maxDelayMs ?? 30_000);
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;

  // One gate for every caller: each call waits for the previous start plus minIntervalMs, measured
  // after the wait, so a late timer can never let two calls start back to back.
  let lastStart = -Infinity;
  let gate: Promise<void> = Promise.resolve();
  const pace = () => {
    gate = gate.then(async () => {
      const wait = lastStart + minIntervalMs - now();
      if (wait > 0) await sleep(wait);
      lastStart = now();
    });
    return gate;
  };

  return async <T>(call: () => Promise<T>): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      await pace();
      try {
        return await call();
      } catch (err) {
        const retryable = err instanceof EmbedError && err.retryable;
        if (!retryable || attempt >= maxAttempts) throw err;
        const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
        const jittered = backoff / 2 + (backoff / 2) * random();
        const asked = (err as EmbedError).retryAfterMs;
        await sleep(asked !== undefined ? Math.min(maxDelayMs, Math.max(asked, jittered)) : jittered);
      }
    }
  };
}
