import test from "node:test";
import assert from "node:assert/strict";
import {
  lastAtOrBefore, priceBefore, priceAfter, usualMove, reaction, around, assetsFor, baseRate, summarize, overlaps,
} from "../server/marketstats.js";

const H = 3_600_000;
const T0 = Date.parse("2026-11-01T00:00:00Z");
/** 40 days of hourly candles: price wiggles up to ±0.5% around 100, then a 5% drop at the news hour. */
function series(dropAt) {
  const out = [];
  for (let i = 0; i < 40 * 24; i++) {
    const t = T0 + i * H;
    let c = 100 * (1 + 0.005 * Math.sin(i * 1.7));
    if (t >= dropAt) c *= 0.95;
    out.push({ t, c });
  }
  return out;
}
const NEWS = T0 + 35 * 24 * H + 20 * 60_000; // day 35, 00:20
const NOW = T0 + 41 * 24 * H;
const C = series(T0 + 35 * 24 * H); // the drop shows in the hour that contains the news

test("prices around the news: last full hour before, the hour containing t+h after", () => {
  assert.equal(lastAtOrBefore(C, T0 - 1), -1);
  assert.equal(C[lastAtOrBefore(C, NEWS)].t, T0 + 35 * 24 * H);
  assert.equal(priceBefore(C, NEWS), C[35 * 24 - 1].c);
  assert.equal(priceAfter(C, NEWS + H), C[35 * 24 + 1].c);
  assert.equal(priceAfter(C, T0 + 50 * 24 * H), null, "beyond the data");
  assert.equal(priceAfter(C, NEWS, NEWS + 10 * 60_000), null, "hour still running");
});

test("reaction: a 5% drop against ±0.5% wiggles is far beyond the usual move", () => {
  const r = reaction(C, NEWS, NOW);
  assert.ok(r);
  const [h1, h4, h24] = r.moves;
  assert.deepEqual([h1.h, h4.h, h24.h], [1, 4, 24]);
  assert.ok(h4.ret < -4 && h4.ret > -7, `4h move ${h4.ret}`);
  assert.ok(h4.sigma > 0 && h4.sigma < 1.5, `usual 4h ${h4.sigma}`);
  assert.ok(h4.z <= -4, `z ${h4.z}`);
  assert.ok(Math.abs(usualMove(C, NEWS, 4) - h4.sigma) < 0.01);
});

test("reaction: no usual move (flat price) gives no z instead of dividing by zero", () => {
  const flat = Array.from({ length: 40 * 24 }, (_, i) => ({ t: T0 + i * H, c: 100 }));
  const r = reaction(flat, NEWS, NOW);
  assert.equal(r.moves[1].z, null);
});

test("reaction: pending horizons and missing history", () => {
  const r = reaction(C, NEWS, NEWS + 2 * H);
  assert.equal(r.moves[0].pending, false);
  assert.equal(r.moves[1].pending, true);
  assert.equal(r.moves[1].ret, null);
  assert.equal(reaction(C, T0 - 5 * H, NOW), null, "no price before the news");
  assert.equal(usualMove(C, T0 + 24 * H, 4), null, "not enough history for a baseline");
});

test("around: the small chart window", () => {
  const pts = around(C, NEWS, 2, 3);
  assert.equal(pts[0][0], T0 + 35 * 24 * H - 2 * H);
  assert.equal(pts.at(-1)[0], T0 + 35 * 24 * H + 3 * H);
});

test("coins a news event is about", () => {
  const ev = (title, entities = [], stack_tags = []) => ({ title, entities, stack_tags });
  assert.deepEqual(assetsFor(ev("Bitcoin falls after exchange hack")), ["BTC"]);
  assert.deepEqual(assetsFor(ev("Flaw found in SHA-256 implementation")), ["BTC"]);
  assert.deepEqual(assetsFor(ev("Ethereum Pectra upgrade ships")).sort(), ["ETH"]);
  assert.deepEqual(assetsFor(ev("Coinbase outage", ["Coinbase"])).sort(), ["BTC", "ETH"]);
  assert.deepEqual(assetsFor(ev("ETH Zurich researchers publish attack on GPUs", ["ETH Zurich"])), []);
  assert.deepEqual(assetsFor(ev("Ethernet switch firmware update", [], ["networking"])), []);
  assert.deepEqual(assetsFor(ev("React 20 released", ["React"])), []);
  assert.deepEqual(assetsFor(ev("Sony camera BootROM backdoor", ["Sony"], ["firmware", "crypto"])), [], "crypto tag = cryptography");
  assert.deepEqual(assetsFor(ev("OpenSSL fixes crypto bug", ["OpenSSL"])), []);
  assert.deepEqual(assetsFor(ev("Fyre Festival returns", ["LimeWire"], ["nfts"])), []);
  assert.deepEqual(assetsFor(ev("Hackers drain $40M from crypto exchange")).sort(), ["BTC", "ETH"]);
  assert.deepEqual(assetsFor(ev("Ledger warns users to move funds", ["Ledger"], ["bitcoin", "security"])), ["BTC"]);
});

test("insights: base rate, groups by type, biggest movers first", () => {
  const flat = Array.from({ length: 200 }, (_, i) => ({ t: T0 + i * H, c: 100 + (i % 3) }));
  const br = baseRate(flat, 4);
  assert.ok(br >= 0 && br <= 1);
  const row = (id, type, ret, z) => ({ event: { id, event_type: type }, move: { ret, z } });
  const s = summarize([
    row("a", "SECURITY", -3, -2.5), row("b", "SECURITY", -1, -0.8), row("c", "RELEASE", 0.5, 0.4),
    row("d", "RELEASE", 2.4, 2.1), { event: { id: "p", event_type: "RELEASE" }, move: { ret: null, z: null, pending: true } },
  ]);
  assert.equal(s.n, 4);
  assert.equal(s.bigShare, 0.5);
  assert.deepEqual(s.top, ["a", "d", "b", "c"]);
  const sec = s.byType.find((g) => g.type === "SECURITY");
  assert.deepEqual([sec.n, sec.median, sec.bigShare], [2, -2, 0.5]);
});

test("overlaps: other events within four hours", () => {
  const e = (id, iso) => ({ id, first_seen: iso });
  const list = [e("a", "2026-12-01T10:00:00Z"), e("b", "2026-12-01T12:30:00Z"), e("c", "2026-12-01T20:00:00Z")];
  assert.equal(overlaps(list, list[0]), 1);
  assert.equal(overlaps(list, list[2]), 0);
});
