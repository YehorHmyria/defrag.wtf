/**
 * Small in-memory cache that protects Supabase from refresh storms:
 * - one load per key at a time: requests that arrive while it runs wait for the same promise;
 * - stale-while-revalidate: an expired value (up to `staleFactor` x its TTL old) is returned at
 *   once while a fresh one loads in the background, so crawlers never wait for a cold reload;
 * - at most `max` keys (oldest written first out), so crawling thousands of pages cannot grow it forever.
 */
export function createCache({ max = 3000, staleFactor = 10, now = () => Date.now(), onError = (key, err) => console.error(`❌ cache ${key}:`, err.message) } = {}) {
  const store = new Map(); // key -> { value, exp, staleUntil }
  const inflight = new Map(); // key -> Promise

  const put = (key, value, ttlMs) => {
    store.delete(key);
    store.set(key, { value, exp: now() + ttlMs, staleUntil: now() + ttlMs * staleFactor });
    while (store.size > max) store.delete(store.keys().next().value);
  };

  const load = (key, ttlMs, fn) => {
    let p = inflight.get(key);
    if (!p) {
      p = Promise.resolve()
        .then(fn)
        .then((value) => { put(key, value, ttlMs); return value; })
        .finally(() => inflight.delete(key));
      inflight.set(key, p);
    }
    return p;
  };

  /** Same shape as before: cached(key, ttl, fn) returns a function that gives the value. */
  const cached = (key, ttlMs, fn) => async () => {
    const hit = store.get(key);
    const t = now();
    if (hit && hit.exp > t) return hit.value;
    if (hit && hit.staleUntil > t) {
      load(key, ttlMs, fn).catch((err) => onError(key, err));
      return hit.value;
    }
    return load(key, ttlMs, fn);
  };

  return { cached, size: () => store.size };
}
