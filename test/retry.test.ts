import { describe, it, expect, vi } from "vitest";

import { withRetry, HttpError, backoffDelay, isRetryable } from "../src/lib/retry";

const noSleep = async () => {};

describe("withRetry", () => {
  it("retries a 429 then resolves", async () => {
    let calls = 0;
    const out = await withRetry(
      async () => {
        calls++;
        if (calls < 3) throw new HttpError(429, "rate limited");
        return "ok";
      },
      { sleep: noSleep, random: () => 0 },
    );
    expect(out).toBe("ok");
    expect(calls).toBe(3);
  });

  it("honors a server Retry-After for the delay", async () => {
    const sleep = vi.fn(async () => {});
    let calls = 0;
    await withRetry(
      async () => {
        calls++;
        if (calls < 2) throw new HttpError(429, "slow down", 1234);
        return 1;
      },
      { sleep, random: () => 0 },
    );
    expect(sleep).toHaveBeenCalledWith(1234);
  });

  it("does not retry a 400", async () => {
    let calls = 0;
    await expect(
      withRetry(async () => {
        calls++;
        throw new HttpError(400, "bad request");
      }, { sleep: noSleep }),
    ).rejects.toThrow("bad request");
    expect(calls).toBe(1);
  });

  it("gives up after maxAttempts and throws the last error", async () => {
    let calls = 0;
    await expect(
      withRetry(async () => {
        calls++;
        throw new HttpError(503, "service down");
      }, { maxAttempts: 4, sleep: noSleep, random: () => 0 }),
    ).rejects.toThrow("service down");
    expect(calls).toBe(4);
  });

  it("treats raw network errors (TypeError) as retryable", () => {
    expect(isRetryable(new TypeError("fetch failed"))).toBe(true);
    expect(isRetryable(new HttpError(404, "nope"))).toBe(false);
  });
});

describe("backoffDelay", () => {
  it("grows exponentially and is capped", () => {
    const o = { baseDelayMs: 100, maxDelayMs: 1000, jitter: 0 };
    expect(backoffDelay(1, o, () => 0)).toBe(100);
    expect(backoffDelay(2, o, () => 0)).toBe(200);
    expect(backoffDelay(3, o, () => 0)).toBe(400);
    expect(backoffDelay(10, o, () => 0)).toBe(1000);
  });

  it("adds jitter as a fraction of the delay", () => {
    const o = { baseDelayMs: 100, maxDelayMs: 10_000, jitter: 0.5 };
    expect(backoffDelay(1, o, () => 1)).toBe(150); // 100 + 100*0.5*1
  });
});
