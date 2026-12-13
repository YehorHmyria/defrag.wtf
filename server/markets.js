/**
 * Hourly crypto prices from Coinbase Exchange (free, no key), kept in memory: the first request loads
 * the last KEEP_DAYS, later ones only fetch the hours since the last candle. Nothing is stored in the
 * database; the history can always be fetched again.
 */
const HOUR = 3_600_000;
const KEEP_DAYS = 125; // 90 days on screen + 30 days of history for the usual-move baseline + slack
const REFRESH_MS = 10 * 60_000;
const PER_REQUEST = 300; // Coinbase limit per call

export const SYMBOLS = {
  BTC: { name: "Bitcoin", product: "BTC-USD" },
  ETH: { name: "Ethereum", product: "ETH-USD" },
};

async function coinbase(product, startMs, endMs) {
  const url = `https://api.exchange.coinbase.com/products/${product}/candles?granularity=3600` +
    `&start=${new Date(startMs).toISOString()}&end=${new Date(endMs).toISOString()}`;
  const r = await fetch(url, { headers: { "User-Agent": "defrag.wtf market data", Accept: "application/json" } });
  if (!r.ok) throw new Error(`Coinbase ${product}: HTTP ${r.status}`);
  const rows = await r.json();
  // [time (s), low, high, open, close, volume], newest first
  return rows.map(([t, , , , c]) => ({ t: t * 1000, c: Number(c) })).filter((x) => Number.isFinite(x.c) && x.c > 0);
}

async function fetchRange(product, fromMs, toMs) {
  const out = [];
  for (let start = fromMs; start < toMs; start += PER_REQUEST * HOUR) {
    const end = Math.min(toMs, start + PER_REQUEST * HOUR);
    out.push(...(await coinbase(product, start, end)));
  }
  return out;
}

const store = new Map(); // symbol -> { candles, at, loading }

/** Hourly candles [{ t, c }] for the last KEEP_DAYS, oldest first. */
export async function getCandles(symbol) {
  const def = SYMBOLS[symbol];
  if (!def) throw new Error(`Unknown symbol ${symbol}`);
  const s = store.get(symbol);
  if (s?.loading) return s.loading;
  if (s && Date.now() - s.at < REFRESH_MS) return s.candles;

  const loading = (async () => {
    const now = Date.now();
    const keepFrom = Math.floor((now - KEEP_DAYS * 24 * HOUR) / HOUR) * HOUR;
    const have = s?.candles || [];
    const from = have.length ? have[have.length - 1].t : keepFrom; // refetch the last hour: it was still open
    const fresh = await fetchRange(def.product, from, now);
    const byT = new Map(have.map((x) => [x.t, x]));
    fresh.forEach((x) => byT.set(x.t, x));
    const candles = [...byT.values()].filter((x) => x.t >= keepFrom).sort((a, b) => a.t - b.t);
    store.set(symbol, { candles, at: Date.now(), loading: null });
    return candles;
  })();
  store.set(symbol, { candles: s?.candles || [], at: s?.at || 0, loading });
  try {
    return await loading;
  } catch (err) {
    // keep serving what we had; try again on the next request
    store.set(symbol, { candles: s?.candles || [], at: 0, loading: null });
    if (s?.candles?.length) return s.candles;
    throw err;
  }
}
