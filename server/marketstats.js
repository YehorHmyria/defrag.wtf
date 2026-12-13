/**
 * Event study: how a price moved after a news event, compared with its usual moves.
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

// ---- which news can move which coin -----------------------------------------
const RULES = {
  BTC: /\b(bitcoin|btc|satoshi nakamoto|lightning network|sha-?256|secp256k1|taproot|microstrategy)\b/,
  ETH: /\b(ethereum|ether|eth(?! zurich)|solidity|vitalik buterin|erc-?20)\b/,
  // "crypto" alone often means cryptography (and is a common stack tag for it), so it needs a market word
  ANY: /\b(cryptocurrenc\w*|crypto (exchanges?|markets?|wallets?|firms?|platforms?|tokens?|prices?|trading|traders|investors|assets|industry|heist|theft|scams?)|blockchains?|defi|stablecoins?|coinbase|binance|bybit|okx|web3|solana|tether|usdc|seed phrases?)\b/,
};

/**
 * Coins a news event is about (rule-based). Coin names count anywhere (title, companies, stack tags);
 * general crypto words only in the title and companies, because stack tags use "crypto" for cryptography.
 */
export function assetsFor(event) {
  const named = ` ${[event.title, ...(event.entities || [])].join(" | ").toLowerCase()} `;
  const tagged = ` ${(event.stack_tags || []).join(" | ").toLowerCase()} `;
  const out = new Set();
  if (RULES.BTC.test(named) || /\bbitcoin\b/.test(tagged)) out.add("BTC");
  if (RULES.ETH.test(named) || /\bethereum\b/.test(tagged)) out.add("ETH");
  if (RULES.ANY.test(named)) { out.add("BTC"); out.add("ETH"); }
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
 * rows: [{ event, move }] where move is the 4h entry of reaction(). Pending/missing moves are left out.
 * Returns overall numbers, per event type, and the biggest movers.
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

/** Other events about the same coin within ±hours: the reaction may belong to them too. */
export function overlaps(events, event, hours = 4) {
  const t = Date.parse(event.first_seen);
  return events.filter((e) => e.id !== event.id && Math.abs(Date.parse(e.first_seen) - t) <= hours * HOUR).length;
}

/**
 * Data for the /markets page: the price over the last `days` and the news about this coin in that time,
 * each with its moves. `events` are grouped events (any coin); `candles` cover at least days + 30.
 */
export function marketView({ symbol, name, days, candles, events, now = Date.now() }) {
  const from = now - days * 24 * HOUR;
  const about = events.filter((e) => assetsFor(e).includes(symbol));
  const list = about
    .filter((e) => Date.parse(e.first_seen) >= from)
    .sort((a, b) => Date.parse(a.first_seen) - Date.parse(b.first_seen))
    .map((e) => ({
      id: e.id, title: e.title, title_uk: e.title_uk, first_seen: e.first_seen, max_impact: e.max_impact,
      event_type: e.event_type, article_count: e.article_count, entities: (e.entities || []).slice(0, 4),
      moves: reaction(candles, Date.parse(e.first_seen), now)?.moves || null,
      overlaps: overlaps(about, e),
    }));
  const shown = candles.filter((c) => c.t >= from);
  return {
    symbol,
    name,
    days,
    source: "Coinbase Exchange, hourly closes (USD)",
    prices: shown.map((c) => [c.t, c.c]),
    events: list,
    insights: { ...summarize(list.map((e) => ({ event: e, move: e.moves?.find((m) => m.h === 4) }))), baseRate: baseRate(shown, 4) },
  };
}

/** The "market after the news" block of one event: one entry per coin it is about. */
export function eventMarket(event, candlesBySymbol, names, now = Date.now()) {
  const t = Date.parse(event.first_seen);
  const out = [];
  for (const symbol of assetsFor(event)) {
    const candles = candlesBySymbol[symbol];
    if (!candles?.length || t < candles[0].t + 31 * 24 * HOUR) continue; // too old for a baseline
    const r = reaction(candles, t, now);
    if (r) out.push({ symbol, name: names[symbol], ...r, series: around(candles, t, 24, 24) });
  }
  return out;
}
