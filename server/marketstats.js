/**
 * Event study: how a price moved after a news event, compared with its usual moves.
 * Crypto trades around the clock and is measured in hours; stocks (further down) in trading-hour bars.
 * Pure functions over hourly candles [{ t: ms of hour start, c: close }], sorted by t.
 *
 *   ret(h)   = P(t+h) / P(before t) − 1, as a percent (what is shown)
 *   sigma(h) = standard deviation of all h-hour log moves in the 30 days before t, as a percent
 *   z        = ln(P(t+h) / P(before t)) / sigma: 2 or more means "about twice the usual move or bigger"
 *
 * Resolution is one hour: "before t" is the close of the last full hour before the news, P(t+h) the
 * close of the hour that contains t+h.
 */
const HOUR = 3_600_000;
export const HORIZONS = [1, 4, 24];
export const BIG_Z = 2;
const LOOKBACK_DAYS = 30;

/** Index of the last candle with c.t <= t, or -1. */
export function lastAtOrBefore(candles, t) {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** Close of the last hour that ended at or before t. */
export function priceBefore(candles, t) {
  const i = lastAtOrBefore(candles, t - HOUR);
  return i >= 0 ? candles[i].c : null;
}

/** Close of the hour containing t, or null when that hour is not complete yet (or missing). */
export function priceAfter(candles, t, now = Date.now()) {
  const i = lastAtOrBefore(candles, t);
  if (i < 0 || candles[i].t + HOUR <= t) return null; // gap in the data
  if (candles[i].t + HOUR > now) return null; // still running
  return candles[i].c;
}

/** Standard deviation of h-hour log moves over the lookback before t (percent). */
export function usualMove(candles, t, h, lookbackDays = LOOKBACK_DAYS) {
  const byT = new Map(candles.map((x) => [x.t, x.c]));
  const from = t - lookbackDays * 24 * HOUR;
  const moves = [];
  for (let i = lastAtOrBefore(candles, from - 1) + 1; i < candles.length; i++) {
    const a = candles[i];
    if (a.t + (h + 1) * HOUR > t) break; // only moves that finished before the news
    const b = byT.get(a.t + h * HOUR);
    if (b) moves.push(Math.log(b / a.c));
  }
  if (moves.length < 48) return null;
  const mean = moves.reduce((s, x) => s + x, 0) / moves.length;
  const sd = Math.sqrt(moves.reduce((s, x) => s + (x - mean) ** 2, 0) / (moves.length - 1));
  return sd * 100;
}

const round = (x, d = 2) => (x === null || x === undefined ? null : Math.round(x * 10 ** d) / 10 ** d);

/** Moves after the news at each horizon; `pending` while the horizon has not passed yet. */
export function reaction(candles, t, now = Date.now()) {
  const base = priceBefore(candles, t);
  if (!base) return null;
  return {
    base,
    moves: HORIZONS.map((h) => {
      const p = priceAfter(candles, t + h * HOUR, now);
      if (!p) return { h, pending: t + h * HOUR > now, ret: null, sigma: null, z: null };
      const sigma = usualMove(candles, t, h);
      const z = sigma ? (Math.log(p / base) * 100) / sigma : null;
      return { h, pending: false, ret: round((p / base - 1) * 100), sigma: round(sigma), z: z === null ? null : round(z, 1) };
    }),
  };
}

/** Prices from `hoursBefore` to `hoursAfter` around t, for the small chart on an event page. */
export function around(candles, t, hoursBefore = 24, hoursAfter = 24) {
  const out = [];
  for (let i = Math.max(0, lastAtOrBefore(candles, t - hoursBefore * HOUR)); i < candles.length; i++) {
    if (candles[i].t > t + hoursAfter * HOUR) break;
    out.push([candles[i].t, candles[i].c]);
  }
  return out;
}

// ---- stocks: trading-hour bars ------------------------------------------------
/*
 * Stock bars only exist in trading hours (they carry e, the bar end; the last bar of a day is shorter).
 * Horizons count bars from the last bar that ended before the news: news after the close is measured
 * from that close, so its first move includes the overnight gap. 1 bar ≈ 1 trading hour, 7 bars = 1 day.
 */
export const HORIZON_SETS = {
  crypto: [{ h: 1, label: "1 h" }, { h: 4, label: "4 h" }, { h: 24, label: "24 h" }],
  stock: [{ h: 1, label: "1 h" }, { h: 7, label: "1 day" }, { h: 21, label: "3 days" }],
};
/** The horizon that colors the dots and feeds the insights, with its wording. */
export const MAIN = {
  crypto: { h: 4, label: "4 h", long: "4 hours" },
  stock: { h: 7, label: "1 day", long: "1 trading day" },
};

const endOf = (c) => c.e ?? c.t + HOUR;

/** Index of the last bar that ended at or before t, or -1. */
export function lastEndedBy(candles, t) {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (endOf(candles[mid]) <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** Standard deviation of h-bar log moves that finished by bar i0, over the lookback (percent). */
export function usualMoveBars(candles, i0, h, lookbackDays = LOOKBACK_DAYS) {
  const from = endOf(candles[i0]) - lookbackDays * 24 * HOUR;
  const moves = [];
  for (let i = i0 - h; i >= 0 && candles[i].t >= from; i--) moves.push(Math.log(candles[i + h].c / candles[i].c));
  if (moves.length < 48) return null;
  const mean = moves.reduce((s, x) => s + x, 0) / moves.length;
  const sd = Math.sqrt(moves.reduce((s, x) => s + (x - mean) ** 2, 0) / (moves.length - 1));
  return sd * 100;
}

/**
 * Moves h bars after the last close before the news. With `index` candles (the market baseline) each
 * move also carries `mkt`: the index's move over the same bars.
 */
export function reactionBars(candles, t, now = Date.now(), { horizons = HORIZON_SETS.stock, index = null } = {}) {
  const i0 = lastEndedBy(candles, t);
  if (i0 < 0) return null;
  const base = candles[i0].c;
  const k0 = index ? lastEndedBy(index, t) : -1;
  return {
    base,
    moves: horizons.map(({ h, label }) => {
      const j = i0 + h;
      if (j >= candles.length || endOf(candles[j]) > now) return { h, label, pending: true, ret: null, sigma: null, z: null };
      const p = candles[j].c;
      const sigma = usualMoveBars(candles, i0, h);
      const z = sigma ? (Math.log(p / base) * 100) / sigma : null;
      const out = { h, label, pending: false, ret: round((p / base - 1) * 100), sigma: round(sigma), z: z === null ? null : round(z, 1) };
      const k = k0 + h;
      if (k0 >= 0 && k < index.length && index[k].t === candles[j].t) out.mkt = round((index[k].c / index[k0].c - 1) * 100);
      return out;
    }),
  };
}

/** About one trading day of bars on each side of the news, for the small chart on an event page. */
export function aroundBars(candles, t, before = 7, after = 7) {
  const i0 = lastEndedBy(candles, t);
  if (i0 < 0) return [];
  return candles.slice(Math.max(0, i0 - before + 1), i0 + after + 1).map((c) => [c.t, c.c]);
}

/** Share of all h-bar windows with a move of BIG_Z times the usual one or more (see baseRate). */
export function baseRateBars(candles, h = 7) {
  const moves = [];
  for (let i = 0; i + h < candles.length; i++) moves.push(Math.log(candles[i + h].c / candles[i].c));
  if (moves.length < 48) return null;
  const mean = moves.reduce((s, x) => s + x, 0) / moves.length;
  const sd = Math.sqrt(moves.reduce((s, x) => s + (x - mean) ** 2, 0) / (moves.length - 1));
  return round(moves.filter((x) => Math.abs(x - mean) >= BIG_Z * sd).length / moves.length, 3);
}

/** Crypto: the hour-based reaction with horizon labels; stocks: the bar-based one. */
export function reactionFor(kind, candles, t, now = Date.now(), index = null) {
  if (kind === "stock") return reactionBars(candles, t, now, { index });
  const r = reaction(candles, t, now);
  if (!r) return null;
  const labels = Object.fromEntries(HORIZON_SETS.crypto.map((x) => [x.h, x.label]));
  return { ...r, moves: r.moves.map((m) => ({ ...m, label: labels[m.h] })) };
}

// ---- which news can move which asset ---------------------------------------------
/*
 * Rule-based. `any` is tested on the title and the companies of the event (lower case), `cs` on the
 * title as written (for names that are also common words: Intel, Oracle, Meta), `ent` on exact company
 * names, `tag` on stack tags. Names count; product names mostly do not, because product news rarely
 * moves a big company's stock and would drown the rest.
 */
const RULES = {
  BTC: { any: /\b(bitcoin|btc|satoshi nakamoto|lightning network|sha-?256|secp256k1|taproot|microstrategy)\b/, tag: /\bbitcoin\b/ },
  ETH: { any: /\b(ethereum|ether|eth(?! zurich)|solidity|vitalik buterin|erc-?20)\b/, tag: /\bethereum\b/ },
  SOL: { any: /\b(solana|phantom wallet)\b/ },
  XRP: { any: /\b(xrp|ripple labs|xrp ledger)\b/, ent: ["ripple"] },
  DOGE: { any: /\b(dogecoin)\b/ },
  ADA: { any: /\b(cardano)\b/ },
  LINK: { any: /\b(chainlink)\b/ },
  LTC: { any: /\b(litecoin)\b/ },

  NVDA: { any: /\b(nvidia|jensen huang|geforce)\b/ },
  AAPL: { any: /\b(apple|iphone|tim cook)\b/ },
  MSFT: { any: /\b(microsoft|satya nadella|azure)\b/ },
  GOOGL: { any: /\b(google|alphabet|sundar pichai|deepmind|waymo)\b/ },
  AMZN: { any: /\b(amazon|aws|andy jassy)\b/ },
  META: { any: /\b(meta platforms|facebook|instagram|whatsapp|zuckerberg)\b/, cs: /\bMeta\b(?!-)/, ent: ["meta"] },
  TSLA: { any: /\b(tesla)\b/ },
  AMD: { any: /\b(amd|lisa su)\b/ },
  INTC: { any: /\b(intel corp\w*|pat gelsinger|lip-bu tan)\b/, cs: /\bIntel\b/, ent: ["intel"] },
  TSM: { any: /\b(tsmc|taiwan semiconductor)\b/ },
  AVGO: { any: /\b(broadcom|vmware)\b/ },
  ORCL: { any: /\b(larry ellison)\b/, cs: /\bOracle\b/, ent: ["oracle"] },
  CRM: { any: /\b(salesforce|marc benioff)\b/ },
  ADBE: { any: /\b(adobe)\b/ },
  NFLX: { any: /\b(netflix)\b/ },
  IBM: { any: /\b(ibm|red hat)\b/ },
  PLTR: { any: /\b(palantir)\b/ },
  CRWD: { any: /\b(crowdstrike)\b/ },
  PANW: { any: /\b(palo alto networks)\b/ },
  COIN: { any: /\b(coinbase)\b/ },
};
// "crypto" alone often means cryptography (and is a common stack tag for it), so it needs a market word
const CRYPTO_MARKET = /\b(cryptocurrenc\w*|crypto (exchanges?|markets?|wallets?|firms?|platforms?|tokens?|prices?|trading|traders|investors|assets|industry|heist|theft|scams?)|blockchains?|defi|stablecoins?|coinbase|binance|bybit|okx|web3|tether|usdc|seed phrases?)\b/;

/**
 * Assets a news event is about. Names count in the title and companies; stack tags only for the coin
 * names, because they use "crypto" for cryptography. General crypto-market news counts for BTC and ETH.
 */
export function assetsFor(event) {
  const title = String(event.title || "");
  const ents = (event.entities || []).map((e) => String(e).toLowerCase());
  const named = ` ${[title, ...ents].join(" | ").toLowerCase()} `;
  const tagged = ` ${(event.stack_tags || []).join(" | ").toLowerCase()} `;
  const out = new Set();
  for (const [symbol, r] of Object.entries(RULES)) {
    if (r.any.test(named) || r.cs?.test(title) || r.ent?.some((n) => ents.includes(n)) || r.tag?.test(tagged)) out.add(symbol);
  }
  if (CRYPTO_MARKET.test(named)) { out.add("BTC"); out.add("ETH"); }
  return [...out];
}

// ---- insights ----------------------------------------------------------------
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Share of all h-hour windows in the candles whose move was BIG_Z times the usual one or more: the
 * base rate to compare news reactions with. Uses one sigma for the whole range (fine for a reference).
 */
export function baseRate(candles, h = 4) {
  const moves = [];
  for (let i = 0; i + h < candles.length; i++) {
    if (candles[i + h].t === candles[i].t + h * HOUR) moves.push(Math.log(candles[i + h].c / candles[i].c));
  }
  if (moves.length < 48) return null;
  const mean = moves.reduce((s, x) => s + x, 0) / moves.length;
  const sd = Math.sqrt(moves.reduce((s, x) => s + (x - mean) ** 2, 0) / (moves.length - 1));
  return round(moves.filter((x) => Math.abs(x - mean) >= BIG_Z * sd).length / moves.length, 3);
}

/**
 * rows: [{ event, move }] where move is the main-horizon entry of a reaction. Pending/missing moves are
 * left out. Returns overall numbers, per event type, and the biggest movers.
 */
export function summarize(rows) {
  const done = rows.filter((r) => r.move && r.move.z !== null && r.move.ret !== null);
  const big = (r) => Math.abs(r.move.z) >= BIG_Z;
  const groups = new Map();
  for (const r of done) {
    const k = r.event.event_type || "OTHER";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return {
    n: done.length,
    bigShare: done.length ? round(done.filter(big).length / done.length, 3) : null,
    medianAbs: round(median(done.map((r) => Math.abs(r.move.ret)))),
    byType: [...groups.entries()]
      .map(([type, rs]) => ({
        type,
        n: rs.length,
        median: round(median(rs.map((r) => r.move.ret))),
        medianAbs: round(median(rs.map((r) => Math.abs(r.move.ret)))),
        bigShare: round(rs.filter(big).length / rs.length, 3),
      }))
      .sort((a, b) => b.n - a.n || a.type.localeCompare(b.type)),
    top: [...done].sort((a, b) => Math.abs(b.move.z) - Math.abs(a.move.z)).slice(0, 8).map((r) => r.event.id),
  };
}

/** Other events about the same asset within ±hours: the reaction may belong to them too. */
export function overlaps(events, event, hours = 4) {
  const t = Date.parse(event.first_seen);
  return events.filter((e) => e.id !== event.id && Math.abs(Date.parse(e.first_seen) - t) <= hours * HOUR).length;
}

/** How many events in the list are about each symbol (for the asset picker). */
export function countBySymbol(events) {
  const out = {};
  for (const e of events) for (const s of assetsFor(e)) out[s] = (out[s] || 0) + 1;
  return out;
}

/**
 * Data for the /markets page: the price over the last `days` and the news about this asset in that
 * time, each with its moves. `events` are grouped events (any asset); `candles` cover at least days + 30.
 * kind "index" shows the price only: index moves are the baseline for stocks, not linked to single news.
 */
export function marketView({ symbol, name, kind = "crypto", days, candles, events, index = null, now = Date.now() }) {
  const from = now - days * 24 * HOUR;
  const mode = kind === "stock" ? "stock" : "crypto";
  const about = kind === "index" ? [] : events.filter((e) => assetsFor(e).includes(symbol));
  const overlapHours = mode === "stock" ? 24 : 4;
  const list = about
    .filter((e) => Date.parse(e.first_seen) >= from)
    .sort((a, b) => Date.parse(a.first_seen) - Date.parse(b.first_seen))
    .map((e) => ({
      id: e.id, title: e.title, title_uk: e.title_uk, title_es: e.title_es, first_seen: e.first_seen, max_impact: e.max_impact,
      event_type: e.event_type, article_count: e.article_count, entities: (e.entities || []).slice(0, 4),
      moves: reactionFor(mode, candles, Date.parse(e.first_seen), now, index)?.moves || null,
      overlaps: overlaps(about, e, overlapHours),
    }));
  const shown = candles.filter((c) => c.t >= from);
  const main = MAIN[mode];
  return {
    symbol,
    name,
    kind,
    days,
    horizons: HORIZON_SETS[mode],
    main,
    overlapHours,
    prices: shown.map((c) => [c.t, c.c]),
    events: list,
    insights: {
      ...summarize(list.map((e) => ({ event: e, move: e.moves?.find((m) => m.h === main.h) }))),
      baseRate: mode === "stock" ? baseRateBars(shown, main.h) : baseRate(shown, main.h),
    },
  };
}

/**
 * The "market after the news" block of one event: one entry per asset it is about.
 * assets: { SYMBOL: { name, kind } }; index: candles of the market baseline for stock moves.
 */
export function eventMarket(event, candlesBySymbol, assets, now = Date.now(), index = null) {
  const t = Date.parse(event.first_seen);
  const out = [];
  for (const symbol of assetsFor(event)) {
    const candles = candlesBySymbol[symbol];
    const kind = assets[symbol]?.kind === "stock" ? "stock" : "crypto";
    if (!candles?.length || t < candles[0].t + 31 * 24 * HOUR) continue; // too old for a baseline
    const r = reactionFor(kind, candles, t, now, index);
    if (!r) continue;
    out.push({
      symbol, name: assets[symbol]?.name || symbol, kind, ...r,
      series: kind === "stock" ? aroundBars(candles, t) : around(candles, t, 24, 24),
      window: kind === "stock" ? ["−1 trading day", "+1 trading day"] : ["−24 h", "+24 h"],
    });
  }
  return out;
}
