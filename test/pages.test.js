import test from "node:test";
import assert from "node:assert/strict";
import { slugify } from "../server/slug.js";
import { slugify as clientSlugify } from "../client/src/lib/slug.js";
import { indexEntities, rankEntities, entityPage, relatedEvents } from "../server/entities.js";
import { withMeta, describe } from "../server/meta.js";

const NAMES = ["OpenAI", "C++", "C#", ".NET", "Node.js", "Google Cloud", "Café Labs", "Київстар", "  GitHub  "];

test("slug: readable, keeps C++ and C# apart, same on server and client", () => {
  assert.equal(slugify("OpenAI"), "openai");
  assert.equal(slugify("C++"), "c-plus-plus");
  assert.equal(slugify("C#"), "c-sharp");
  assert.equal(slugify("Node.js"), "node-js");
  assert.equal(slugify("Café Labs"), "cafe-labs");
  assert.ok(slugify("Київстар").length > 0);
  for (const n of NAMES) assert.equal(clientSlugify(n), slugify(n), n);
});

const art = (id, event_id, impact, published_at, entities, event_type = "RELEASE") => ({ id, event_id, impact_score: impact, published_at, entities, event_type });
const ev = (id, entities, max_impact, first_seen, last_seen = first_seen, event_type = "RELEASE") => ({ id, entities, max_impact, first_seen, last_seen, event_type });

const NOW = Date.parse("2026-12-12T12:00:00Z");
const articles = [
  art("a1", "e1", 90, "2026-12-12T08:00:00Z", [{ name: "OpenAI", type: "COMPANY" }, { name: "GPT-6", type: "PRODUCT" }], "SECURITY"),
  art("a2", "e1", 80, "2026-12-12T09:00:00Z", [{ name: "openai", type: "COMPANY" }]),
  art("a3", "e2", 60, "2026-12-11T10:00:00Z", [{ name: "OpenAI", type: "COMPANY" }, { name: "Microsoft", type: "COMPANY" }]),
  art("a4", "e3", 70, "2026-12-10T10:00:00Z", [{ name: "Microsoft", type: "COMPANY" }]),
];
const events = [
  ev("e1", ["OpenAI", "GPT-6"], 90, "2026-12-12T08:00:00Z", "2026-12-12T09:00:00Z", "SECURITY"),
  ev("e2", ["OpenAI", "Microsoft"], 60, "2026-12-11T10:00:00Z"),
  ev("e3", ["Microsoft"], 70, "2026-12-10T10:00:00Z"),
];

test("entities: spellings merge by slug, counted per event, ranked", () => {
  const openai = indexEntities(articles).find((e) => e.slug === "openai");
  assert.equal(openai.name, "OpenAI");
  assert.equal(openai.count, 2);
  assert.equal(openai.impact, 90);
  const ranked = rankEntities(articles, { limit: 2 });
  // equal counts: the higher peak impact (OpenAI 90 vs Microsoft 70) goes first
  assert.deepEqual(ranked.map((e) => [e.rank, e.slug, e.count]), [[1, "openai", 2], [2, "microsoft", 2]]);
  assert.deepEqual(rankEntities(articles, { type: "PRODUCT" }).map((e) => e.slug), ["gpt-6"]);
});

test("entity page: activity per day, focus areas, related entities, newest events first", () => {
  const page = entityPage(articles, events, "openai", { days: 3, now: NOW });
  assert.equal(page.name, "OpenAI");
  assert.deepEqual(page.activity, [{ day: "2026-12-10", count: 0 }, { day: "2026-12-11", count: 1 }, { day: "2026-12-12", count: 1 }]);
  assert.deepEqual(page.types, [{ type: "SECURITY", count: 1 }, { type: "RELEASE", count: 1 }]);
  assert.deepEqual(page.related.map((r) => r.slug).sort(), ["gpt-6", "microsoft"]);
  assert.deepEqual(page.events.map((e) => e.id), ["e1", "e2"]);
  assert.equal(page.first_seen, "2026-12-11T10:00:00Z");
  assert.equal(entityPage(articles, events, "nobody", { days: 3, now: NOW }), null);
});

test("related events share entities, most shared first", () => {
  assert.deepEqual(relatedEvents(events, events[1]).map((e) => e.id), ["e1", "e3"]);
  assert.deepEqual(relatedEvents(events, ev("x", ["Nobody"], 10, "2026-12-12T00:00:00Z")), []);
});

test("meta: tags replace the title and are escaped; descriptions are cut at a word", () => {
  const html = withMeta("<head><title>DEFRAG</title></head>", { title: 'A "quoted" <title>', description: "x & y", url: "https://defrag.wtf/e/1", type: "article" });
  assert.ok(html.includes("<title>A &quot;quoted&quot; &lt;title&gt;</title>"));
  assert.ok(html.includes('content="x &amp; y"'));
  assert.ok(html.includes('property="og:type" content="article"'));
  assert.ok(!html.includes("DEFRAG"));
  assert.equal(describe("• First fact.\n• Second fact."), "First fact. Second fact.");
  assert.equal(describe("• No full stop\n• Second fact"), "No full stop. Second fact.");
  const long = describe(`• ${"word ".repeat(80)}`, 200);
  assert.ok(long.length <= 201 && long.endsWith("…"));
});

test("ingest proxy: routes static files to the assets host and drops edge headers", async () => {
  const { targetUrl, forwardHeaders } = await import("../server/ingest.js");
  assert.equal(targetUrl("/ingest/e/?ip=1"), "https://eu.i.posthog.com/e/?ip=1");
  assert.equal(targetUrl("/ingest/static/recorder.js?v=1"), "https://eu-assets.i.posthog.com/static/recorder.js?v=1");
  const h = forwardHeaders({
    "user-agent": "UA", "content-type": "text/plain", host: "defrag.wtf", cookie: "a=b",
    "cf-ray": "x", "cf-connecting-ip": "1.1.1.1", "cdn-loop": "cloudflare", "x-forwarded-for": "9.9.9.9",
    "x-forwarded-host": "defrag.wtf", "x-railway-request-id": "r", via: "1.1 edge",
  }, "5.6.7.8");
  assert.deepEqual(h, { "user-agent": "UA", "content-type": "text/plain", "x-forwarded-for": "5.6.7.8" });
});

test("client router knows the page URLs", async () => {
  const { parseRoute } = await import("../client/src/lib/router.js");
  assert.deepEqual(parseRoute("/privacy"), { name: "privacy" });
  assert.deepEqual(parseRoute("/support"), { name: "support" });
  assert.deepEqual(parseRoute("/directory"), { name: "directory" });
  assert.deepEqual(parseRoute("/companies/"), { name: "directory" });
  assert.deepEqual(parseRoute("/company/c-plus-plus"), { name: "company", slug: "c-plus-plus" });
  assert.deepEqual(parseRoute("/event/0519E052-0D5D-4B52-BF11-0B88A5D119CE/any-title"), { name: "event", id: "0519e052-0d5d-4b52-bf11-0b88a5d119ce" });
  assert.deepEqual(parseRoute("/event/not-a-uuid"), { name: "home" });
  assert.deepEqual(parseRoute("/"), { name: "home" });
});

test("client router: Coffeed today and archive editions", async () => {
  const { parseRoute } = await import("../client/src/lib/router.js");
  assert.deepEqual(parseRoute("/coffeed"), { name: "coffeed", date: null });
  assert.deepEqual(parseRoute("/coffeed/2026-12-12"), { name: "coffeed", date: "2026-12-12" });
  assert.deepEqual(parseRoute("/coffeed/yesterday"), { name: "home" });
});

test("client router: markets page", async () => {
  const { parseRoute } = await import("../client/src/lib/router.js");
  assert.deepEqual(parseRoute("/markets"), { name: "markets" });
  assert.deepEqual(parseRoute("/markets/"), { name: "markets" });
});

test("client router: picks page", async () => {
  const { parseRoute } = await import("../client/src/lib/router.js");
  assert.deepEqual(parseRoute("/picks"), { name: "picks" });
});

test("client router: Ukrainian addresses open the same pages", async () => {
  const { parseRoute, langOfPath } = await import("../client/src/lib/router.js");
  const id = "e9167e7b-7a5d-4001-963c-2f5c5c09706e";
  assert.deepEqual(parseRoute(`/uk/event/${id}/x`), { name: "event", id });
  assert.deepEqual(parseRoute("/uk"), { name: "home" });
  assert.deepEqual(["/uk", `/uk/event/${id}`, "/", "/ukraine"].map(langOfPath), ["uk", "uk", null, null]);
});

test("New Year decorations: season dates and the greeted year", async () => {
  const { isFestiveSeason, greetedYear } = await import("../client/src/lib/festive.js");
  const on = (y, m, d) => isFestiveSeason(new Date(y, m - 1, d));
  assert.deepEqual([on(2026, 12, 14), on(2026, 12, 15), on(2027, 1, 10), on(2027, 1, 11), on(2027, 7, 1)], [false, true, true, false, false]);
  assert.equal(greetedYear(new Date(2026, 11, 25)), 2027);
  assert.equal(greetedYear(new Date(2027, 0, 5)), 2027);
});
