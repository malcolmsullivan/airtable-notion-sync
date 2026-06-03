import { describe, it, expect, vi } from "vitest";

import { idempotencyKey, MemoryIdempotencyStore, once } from "../src/lib/idempotency";

describe("idempotencyKey", () => {
  it("is stable and order-sensitive", () => {
    expect(idempotencyKey(["contact", 42])).toBe(idempotencyKey(["contact", 42]));
    expect(idempotencyKey(["contact", 42])).not.toBe(idempotencyKey([42, "contact"]));
  });

  it("does not collide when a part contains the separator", () => {
    expect(idempotencyKey(["a", "b"])).not.toBe(idempotencyKey(["a b"]));
  });
});

describe("once / MemoryIdempotencyStore", () => {
  it("runs fn the first time and dedupes the second", async () => {
    const store = new MemoryIdempotencyStore();
    const fn = vi.fn(async () => "done");
    const first = await once(store, "k1", fn);
    const second = await once(store, "k1", fn);
    expect(first).toEqual({ deduped: false, result: "done" });
    expect(second.deduped).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("expires keys after the TTL", async () => {
    let clock = 1000;
    const store = new MemoryIdempotencyStore(() => clock, 500);
    await store.add("k");
    expect(await store.has("k")).toBe(true);
    clock += 600;
    expect(await store.has("k")).toBe(false);
  });
});
