/**
 * Retry with exponential backoff + jitter, and explicit 429 (Retry-After) handling.
 *
 * This is the reliability spine of every outbound call: Airtable and Notion both rate-limit
 * (429) and have transient 5xx blips. We honour a server-provided `Retry-After` when present
 * and otherwise back off exponentially with jitter. `sleep` and `random` are injectable so the
 * behaviour is unit-testable without real timers.
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Server-requested wait before retrying, in ms (e.g. from a 429 Retry-After header). */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export interface RetryOptions {
  /** Total attempts, including the first try. Default 5. */
  maxAttempts?: number;
  /** Backoff for the first retry, in ms. Default 250. */
  baseDelayMs?: number;
  /** Upper bound on any single backoff, in ms. Default 20_000. */
  maxDelayMs?: number;
  /** Jitter as a fraction (0..1) of the computed delay. Default 0.25. */
  jitter?: number;
  /** Injectable sleep (for tests). */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable RNG (for tests). */
  random?: () => number;
  /** Override which errors are retryable. */
  retryable?: (err: unknown) => boolean;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 429 and 5xx are retryable; raw network failures (fetch throws TypeError) are too. */
export function isRetryable(err: unknown): boolean {
  if (err instanceof HttpError) {
    return err.status === 429 || (err.status >= 500 && err.status <= 599);
  }
  return err instanceof TypeError;
}

export function backoffDelay(
  attempt: number,
  opts: { baseDelayMs: number; maxDelayMs: number; jitter: number },
  random: () => number,
): number {
  const exponential = Math.min(opts.maxDelayMs, opts.baseDelayMs * 2 ** (attempt - 1));
  return Math.round(exponential + exponential * opts.jitter * random());
}

export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  opts: RetryOptions = {},
): Promise<T> {
  const maxAttempts = opts.maxAttempts ?? 5;
  const baseDelayMs = opts.baseDelayMs ?? 250;
  const maxDelayMs = opts.maxDelayMs ?? 20_000;
  const jitter = opts.jitter ?? 0.25;
  const sleep = opts.sleep ?? defaultSleep;
  const random = opts.random ?? Math.random;
  const retryable = opts.retryable ?? isRetryable;

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt >= maxAttempts || !retryable(err)) throw err;
      const serverWait = err instanceof HttpError ? err.retryAfterMs : undefined;
      const delay = serverWait ?? backoffDelay(attempt, { baseDelayMs, maxDelayMs, jitter }, random);
      await sleep(delay);
    }
  }
  throw lastError;
}
