import test from "node:test";
import assert from "node:assert/strict";
import {
  currentEditionDate, editionWindow, resolveEditionDate, neighbours, issueNumber, briefingScore, buildEdition,
} from "../server/coffeed.js";

const at = (iso) => Date.parse(iso);

test("edition dates: the cutoff is 04:00 UTC, the window is the 24 hours before it", () => {
  assert.equal(currentEditionDate(at("2026-12-13T03:59:00Z")), "2026-12-12");
  assert.equal(currentEditionDate(at("2026-12-13T04:00:00Z")), "2026-12-13");
  assert.deepEqual(editionWindow("2026-12-13"), { from: "2026-12-12T04:00:00.000Z", to: "2026-12-13T04:00:00.000Z" });
  assert.equal(issueNumber("2026-12-01"), 1);
  assert.equal(issueNumber("2026-12-13"), 13);
});

test("edition dates: only the archive range is accepted", () => {
  const now = at("2026-12-13T10:00:00Z");
  assert.equal(resolveEditionDate(undefined, now), "2026-12-13");
  assert.equal(resolveEditionDate("2026-12-10", now), "2026-12-10");
  assert.equal(resolveEditionDate("2026-12-14", now), null); // not out yet
  assert.equal(resolveEditionDate("2026-11-30", now), null); // before issue No. 1
  assert.equal(resolveEditionDate("2026-02-30", now), null);
  assert.equal(resolveEditionDate("13.12.2026", now), null);
  assert.deepEqual(neighbours("2026-12-13", now), { prev: "2026-12-12", next: null });
  assert.deepEqual(neighbours("2026-12-01", now), { prev: null, next: "2026-12-02" });
});

let n = 0;
const ev = (impact, { sources = 1, type = "RELEASE", entity = `E${++n}`, matched = [], cred = 50 } = {}) => ({
  id: `id${++n}`, title: `Title ${n} about things`, summary: "• one fact here\n• another fact", max_impact: impact,
  article_count: sources, event_type: type, entities: [entity], matched, credibility: { score: cred },
  articles: Array.from({ length: sources }, (_, i) => ({ source_name: `S${i}` })),
});

test("briefing score: coverage and hot types lift, rumours and opinions sink", () => {
  assert.ok(briefingScore(ev(80, { sources: 8 })) > briefingScore(ev(80)));
  assert.ok(briefingScore(ev(80, { type: "SECURITY" })) > briefingScore(ev(80)));
  assert.ok(briefingScore(ev(85, { type: "RUMOR" })) < briefingScore(ev(80)));
});

test("edition: lead, then top items with at most two per main entity, quick hits from the rest", () => {
  const big = ev(95, { sources: 6, entity: "OpenAI" });
  const openai2 = ev(90, { entity: "OpenAI" });
  const openai3 = ev(89, { entity: "OpenAI" });
  const others = [ev(88), ev(85), ev(82), ev(78), ev(75), ev(72), ev(65)];
  const noise = ev(30);
  const e = buildEdition([noise, openai3, ...others, openai2, big], { date: "2026-12-13" });
  assert.equal(e.lead.id, big.id);
  assert.equal(e.top.length, 5);
  assert.ok(!e.top.some((x) => x.id === openai3.id), "a third OpenAI item waits for quick hits");
  assert.ok(e.quick.some((x) => x.id === openai3.id));
  assert.ok(![e.lead, ...e.top, ...e.quick].some((x) => x.id === noise.id), "noise never makes it");
  assert.equal(e.stats.events, 11);
  assert.equal(e.stats.articles, 16);
  assert.equal(e.stack.length, 0);
  assert.equal(e.issue, 13);
  assert.ok(e.readMinutes >= 1);
});

test("edition: the stack section takes matching events not already chosen, best match first", () => {
  const items = [ev(95), ev(90), ev(88), ev(86), ev(84), ev(82)];
  const react = ev(55, { matched: ["react"] });
  const both = ev(50, { matched: ["react", "node"] });
  const tooSmall = ev(20, { matched: ["react"] });
  const e = buildEdition([...items, react, both, tooSmall], { date: "2026-12-13", stackSet: true });
  assert.deepEqual(e.stack.map((x) => x.id), [both.id, react.id]);
});

test("edition: an empty day is still a valid edition", () => {
  const e = buildEdition([], { date: "2026-12-13" });
  assert.equal(e.lead, null);
  assert.deepEqual([e.top, e.stack, e.quick], [[], [], []]);
  assert.equal(e.stats.sources, 0);
});
