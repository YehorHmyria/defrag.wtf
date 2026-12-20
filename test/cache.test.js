import test from "node:test";
import assert from "node:assert/strict";
import { createCache } from "../server/cache.js";

const tick = () => new Promise((r) => setImmediate(r));

test("cache: requests that arrive during a load share it", async () => {
  const { cached } = createCache();
  let calls = 0;
  let release;
  const fn = () => { calls++; return new Promise((r) => { release = r; }); };
  const a = cached("k", 1000, fn)();
  const b = cached("k", 1000, fn)();
  await tick();
  release("v");
  assert.deepEqual(await Promise.all([a, b]), ["v", "v"]);
  assert.equal(calls, 1);
});

test("cache: an expired value is served at once and refreshed in the background", async () => {
  let t = 0;
  const { cached } = createCache({ now: () => t, staleFactor: 10 });
  let n = 0;
  const fn = async () => ++n;
  assert.equal(await cached("k", 100, fn)(), 1);
  t = 150; // expired, still within 10 x TTL
  assert.equal(await cached("k", 100, fn)(), 1, "stale value, no wait");
  await tick(); await tick();
  assert.equal(await cached("k", 100, fn)(), 2, "the background refresh landed");
  t = 10_000; // far too old: wait for a fresh value
  assert.equal(await cached("k", 100, fn)(), 3);
});

test("cache: a failed load is not cached; a failed refresh keeps the old value", async () => {
  let t = 0;
  const errors = [];
  const { cached } = createCache({ now: () => t, onError: (k) => errors.push(k) });
  await assert.rejects(cached("k", 100, async () => { throw new Error("down"); })(), /down/);
  assert.equal(await cached("k", 100, async () => "ok")(), "ok");
  t = 150;
  assert.equal(await cached("k", 100, async () => { throw new Error("down"); })(), "ok");
  await tick(); await tick();
  assert.deepEqual(errors, ["k"]);
  assert.equal(await cached("k", 100, async () => "never")(), "ok", "still the old value while stale");
});

test("cache: keeps at most `max` keys, oldest out", async () => {
  const { cached, size } = createCache({ max: 2 });
  for (const k of ["a", "b", "c"]) await cached(k, 1000, async () => k)();
  assert.equal(size(), 2);
  let reloaded = false;
  await cached("a", 1000, async () => { reloaded = true; return "a"; })();
  assert.ok(reloaded, "the oldest key was dropped");
});
