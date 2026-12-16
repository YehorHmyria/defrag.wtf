/**
 * Hourly prices kept in memory, nothing in the database (the history can always be fetched again):
 *   crypto  Coinbase Exchange candles (free, no key), around the clock
 *   stocks  Yahoo Finance chart data (free, no key), regular US trading hours only
 * The first request for a symbol loads the last KEEP_DAYS; later ones only fetch what is new.
 */
const HOUR = 3_600_000;
const KEEP_DAYS = 125; // 90 days on screen + 30 days of history for the usual-move baseline + slack
const REFRESH_MS = 10 * 60_000;
const PER_REQUEST = 300; // Coinbase limit per call

/** kind: crypto (24/7), stock (US trading hours), index (an ETF that tracks the index, used as the market baseline). */
export const SYMBOLS = {
  BTC: { name: "Bitcoin", kind: "crypto", product: "BTC-USD" },
  ETH: { name: "Ethereum", kind: "crypto", product: "ETH-USD" },
  SOL: { name: "Solana", kind: "crypto", product: "SOL-USD" },
  XRP: { name: "XRP", kind: "crypto", product: "XRP-USD" },
  DOGE: { name: "Dogecoin", kind: "crypto", product: "DOGE-USD" },
  ADA: { name: "Cardano", kind: "crypto", product: "ADA-USD" },
  LINK: { name: "Chainlink", kind: "crypto", product: "LINK-USD" },
  LTC: { name: "Litecoin", kind: "crypto", product: "LTC-USD" },

  NVDA: { name: "Nvidia", kind: "stock" },
  AAPL: { name: "Apple", kind: "stock" },
  MSFT: { name: "Microsoft", kind: "stock" },
  GOOGL: { name: "Alphabet", kind: "stock" },
  AMZN: { name: "Amazon", kind: "stock" },
  META: { name: "Meta", kind: "stock" },
  TSLA: { name: "Tesla", kind: "stock" },
  AMD: { name: "AMD", kind: "stock" },
  INTC: { name: "Intel", kind: "stock" },
  TSM: { name: "TSMC", kind: "stock" },
  AVGO: { name: "Broadcom", kind: "stock" },
  ORCL: { name: "Oracle", kind: "stock" },
  CRM: { name: "Salesforce", kind: "stock" },
  ADBE: { name: "Adobe", kind: "stock" },
  NFLX: { name: "Netflix", kind: "stock" },
  IBM: { name: "IBM", kind: "stock" },
  PLTR: { name: "Palantir", kind: "stock" },
  CRWD: { name: "CrowdStrike", kind: "stock" },
  PANW: { name: "Palo Alto Networks", kind: "stock" },
  COIN: { name: "Coinbase", kind: "stock" },

  QQQ: { name: "Nasdaq-100", kind: "index", note: "QQQ, an ETF that tracks the Nasdaq-100" },
  SPY: { name: "S&P 500", kind: "index", note: "SPY, an ETF that tracks the S&P 500" },
};

/** The market baseline shown next to every stock move. */
export const MARKET_INDEX = "QQQ";

export const PRICE_SOURCES = {
  crypto: "Coinbase Exchange, hourly closes (USD)",
  stock: "Yahoo Finance, hourly closes in regular US trading hours (USD)",
  index: "Yahoo Finance, hourly closes in regular US trading hours (USD)",
};

const UA = "defrag.ink market data";

// ---- crypto -------------------------------------------------------------------
async function coinbase(product, startMs, endMs) {
  const url = `https://api.exchange.coinbase.com/products/${product}/candles?granularity=3600` +
    `&start=${new Date(startMs).toISOString()}&end=${new Date(endMs).toISOString()}`;
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!r.ok) throw new Error(`Coinbase ${product}: HTTP ${r.status}`);
  const rows = await r.json();
  // [time (s), low, high, open, close, volume], newest first
  return rows.map(([t, , , , c]) => ({ t: t * 1000, c: Number(c) })).filter((x) => Number.isFinite(x.c) && x.c > 0);
}

async function cryptoRange(product, fromMs, toMs) {
  const out = [];
  for (let start = fromMs; start < toMs; start += PER_REQUEST * HOUR) {
    const end = Math.min(toMs, start + PER_REQUEST * HOUR);
    out.push(...(await coinbase(product, start, end)));
  }
  return out;
}

// ---- stocks -------------------------------------------------------------------
/**
 * Yahoo's chart JSON -> bars { t, c, e } inside the regular sessions. e is when the bar ends: the last
 * bar of a day is cut at the close (16:00, or 13:00 on half days). Yahoo also sends a final point at the
 * close itself; it starts at the session end and is dropped.
 */
export function parseYahoo(json) {
  const r = json?.chart?.result?.[0];
  if (!r?.timestamp) return [];
  const closes = r.indicators?.quote?.[0]?.close || [];
  const sessions = (r.meta?.tradingPeriods || []).flat().map((p) => [p.start * 1000, p.end * 1000]);
  const today = r.meta?.currentTradingPeriod?.regular;
  if (today) sessions.push([today.start * 1000, today.end * 1000]);
  const out = [];
  r.timestamp.forEach((s, i) => {
    if (closes[i] === null || closes[i] === undefined) return;
    const t = s * 1000;
    const c = Number(closes[i]);
    if (!Number.isFinite(c) || c <= 0) return;
    const sess = sessions.find(([a, b]) => t >= a && t < b);
    if (!sess) return;
    out.push({ t, c, e: Math.min(t + HOUR, sess[1]) });
  });
  return out;
}

async function yahoo(symbol, range) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=60m&range=${range}`;
  const r = await fetch(url, { headers: { "User-Agent": `Mozilla/5.0 (compatible; ${UA})`, Accept: "application/json" } });
  if (!r.ok) throw new Error(`Yahoo ${symbol}: HTTP ${r.status}`);
  return parseYahoo(await r.json());
}

// ---- store --------------------------------------------------------------------
const store = new Map(); // symbol -> { candles, at, loading }

/** Hourly candles [{ t, c, e? }] for the last KEEP_DAYS, oldest first (e: bar end, stocks only). */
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
    let fresh;
    if (def.kind === "crypto") {
      const from = have.length ? have[have.length - 1].t : keepFrom; // refetch the last hour: it was still open
      fresh = await cryptoRange(def.product, from, now);
    } else {
      fresh = await yahoo(symbol, have.length ? "5d" : "6mo");
    }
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
