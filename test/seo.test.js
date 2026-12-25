import test from "node:test";
import assert from "node:assert/strict";
import { withMeta } from "../server/meta.js";
import {
  eventPath, eventBody, companyBody, editionBody, homeBody, directoryBody, marketsBody, textBody,
  jsonLdScript, breadcrumbs, newsArticle, itemList, robotsTxt, llmsTxt, isIndexable, eventBodyIn, homeBodyIn, hasLang, isHomeReady, rssFeed, eventFeedItem,
} from "../server/seo.js";

const SITE = "https://defrag.ink";
const TEMPLATE = "<html><head><title>DEFRAG</title></head><body><div id=\"root\"></div></body></html>";

const event = {
  id: "e9167e7b-7a5d-4001-963c-2f5c5c09706e",
  title: "Meta <misses> 2.1 GW goal",
  title_uk: "Meta пропускає ціль",
  summary: "• Meta set a goal.\n• It may miss it by 40%.",
  summary_uk: "• Meta встановила ціль.",
  event_type: "RELEASE",
  max_impact: 85,
  article_count: 2,
  first_seen: "2026-12-16T11:45:00Z",
  last_seen: "2026-12-16T12:45:00Z",
  entities: ["Meta", "C++"],
  cve_ids: [],
  articles: [
    { title: "Meta misses", source_name: "The Verge", url: "https://example.com/a?x=1&y=2", published_at: "2026-12-16T11:45:00Z" },
    { title: "No link", source_name: "Wired", url: null },
  ],
};

test("seo: the page text goes inside #root, with head tags, image and JSON-LD", () => {
  const html = withMeta(TEMPLATE, {
    title: "T", description: "D", url: `${SITE}/x`, image: `${SITE}/og.png`, robots: "noindex",
    jsonLd: jsonLdScript(SITE, []), body: eventBody(event),
  });
  assert.ok(html.includes('<meta property="og:image" content="https://defrag.ink/og.png" />'));
  assert.ok(html.includes('<meta name="twitter:card" content="summary_large_image" />'));
  assert.ok(html.includes('<meta name="robots" content="noindex" />'));
  assert.ok(html.includes('<script type="application/ld+json">'));
  assert.match(html, /<div id="root"><div class="ssr">.*<h1>Meta &lt;misses&gt; 2.1 GW goal<\/h1>/s);
  // no body: the root stays empty and there is no inline style
  const bare = withMeta(TEMPLATE, { title: "T", description: "D", url: `${SITE}/x` });
  assert.ok(bare.includes('<div id="root"></div>') && !bare.includes("<style>"));
  assert.ok(bare.includes('content="summary"'));
});

test("seo: event text has the facts, Ukrainian part, sources, entity links and related events", () => {
  const related = [{ ...event, id: "11111111-2222-3333-4444-555555555555", title: "Related one" }];
  const body = eventBody(event, related);
  assert.ok(body.includes("<li>It may miss it by 40%.</li>"));
  assert.ok(body.includes('<section lang="uk">') && body.includes("Meta пропускає ціль"));
  assert.ok(body.includes('<a href="https://example.com/a?x=1&amp;y=2" rel="nofollow noopener">Meta misses</a>'));
  assert.ok(!body.includes("No link"), "articles without a URL are left out");
  assert.ok(body.includes('<a href="/company/c-plus-plus">C++</a>'));
  assert.ok(body.includes(`href="/event/11111111-2222-3333-4444-555555555555/related-one"`));
  assert.ok(body.includes('<time datetime="2026-12-16T11:45:00.000Z">'));
  assert.equal(eventPath(event), "/event/e9167e7b-7a5d-4001-963c-2f5c5c09706e/meta-misses-2-1-gw-goal");
  // only names that have a company page are links
  const some = eventBody(event, [], new Set(["meta"]));
  assert.ok(some.includes('<a href="/company/meta">Meta</a>'));
  assert.ok(some.includes("<li>C++</li>") && !some.includes('href="/company/c-plus-plus"'));
});

test("seo: list pages link to their items", () => {
  assert.ok(homeBody([event], ["2026-12-16"]).includes('href="/coffeed/2026-12-16"'));
  assert.ok(directoryBody([{ slug: "openai", name: "OpenAI", type: "COMPANY", count: 3 }]).includes('<a href="/company/openai">OpenAI</a> <small>(company, 3 events)</small>'));
  const company = companyBody({ name: "Meta", count: 1, days: 30, types: [{ type: "RELEASE", count: 1 }], events: [event], related: [{ slug: "openai", name: "OpenAI" }] });
  assert.ok(company.includes("1 event in the last 30 days: release 1.") && company.includes(eventPath(event)));
  const edition = editionBody({ lead: event, top: [], quick: [], stats: { events: 5, sources: 3 }, readMinutes: 2, prev: "2026-12-15", next: null }, "Coffeed No. 16");
  assert.ok(edition.includes('href="/coffeed/2026-12-15"') && !edition.includes("Next edition"));
  const markets = marketsBody({ BTC: { name: "Bitcoin", kind: "crypto" }, NVDA: { name: "Nvidia", kind: "stock" }, QQQ: { name: "Nasdaq-100", kind: "index" } });
  assert.ok(markets.includes("Bitcoin (BTC)") && markets.includes("Nvidia (NVDA)") && markets.includes("not investment advice"));
  assert.ok(textBody("Page not found", ["x"]).includes("<h1>Page not found</h1>"));
});

test("seo: JSON-LD is one valid graph and cannot close its script tag", () => {
  const url = `${SITE}${eventPath(event)}`;
  const script = jsonLdScript(SITE, [
    newsArticle(SITE, { url, headline: "x".repeat(130), description: "</script><b>", published: event.first_seen, about: ["Meta"], sources: ["https://example.com/a"] }),
    breadcrumbs(SITE, [["Defrag", "/"], ["Event", eventPath(event)]]),
    itemList(SITE, [["One", "/one"]]),
  ]);
  assert.ok(!script.slice(0, -"</script>".length).includes("</script"));
  const json = JSON.parse(script.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, ""));
  const types = json["@graph"].map((n) => n["@type"]);
  assert.deepEqual(types, ["Organization", "WebSite", "NewsArticle", "BreadcrumbList", "ItemList"]);
  const article = json["@graph"][2];
  assert.equal(article.headline.length, 108);
  assert.equal(article.dateModified, event.first_seen);
  assert.deepEqual(article.about, [{ "@type": "Thing", name: "Meta" }]);
  assert.equal(article.publisher["@id"], `${SITE}/#org`);
  assert.equal(json["@graph"][3].itemListElement[1].item, url);
});

test("seo: robots.txt and llms.txt point at the site", () => {
  assert.equal(robotsTxt(SITE), "User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: https://defrag.ink/sitemap.xml\n");
  const txt = llmsTxt(SITE, {
    sources: ["TechCrunch", "Wired"],
    editions: ["2026-12-16"],
    entities: [{ slug: "openai", name: "OpenAI [AI]", count: 4 }],
    events: [event],
  });
  assert.ok(txt.startsWith("# Defrag\n\n> "));
  assert.ok(txt.includes("Sources: TechCrunch, Wired."));
  assert.ok(txt.includes(`- [Meta <misses> 2.1 GW goal](${SITE}${eventPath(event)}): Meta set a goal.`));
  assert.ok(txt.includes(`- [OpenAI AI](${SITE}/company/openai): 4 events`));
  assert.ok(txt.includes(`- [Coffeed, 2026-12-16](${SITE}/coffeed/2026-12-16)`));
  assert.ok(!/\n\n\n/.test(txt), "no double blank lines");
  assert.ok(!llmsTxt(SITE).includes("## Top events now"), "empty parts are left out");
});

test("indexing: two sources or high impact", () => {
  assert.ok(isIndexable({ article_count: 2, max_impact: 10 }));
  assert.ok(isIndexable({ article_count: 1, max_impact: 70 }));
  assert.ok(!isIndexable({ article_count: 1, max_impact: 69 }));
});

test("Ukrainian page: own text, language and alternates; plural forms", () => {
  const body = eventBodyIn("uk", { ...event, article_count: 5 }, [event, { ...event, title_uk: null }]);
  assert.ok(body.includes('lang="uk"') && body.includes("<h1>Meta пропускає ціль</h1>") && body.includes("5 джерел"));
  assert.equal(body.split("/uk/event/").length - 1, 1, "related events without a translation are left out");
  const html = withMeta('<html lang="en"><head><title>x</title></head></html>', { title: "T", lang: "uk", alternates: { en: `${SITE}/a`, uk: `${SITE}/uk/a` } });
  assert.ok(html.includes('<html lang="uk"') && html.includes('<link rel="alternate" hreflang="uk" href="https://defrag.ink/uk/a" />'));
});

test("RSS: escaped, stable guid, no characters XML forbids", () => {
  const xml = rssFeed(SITE, { title: "D & D", description: "d", path: "/", self: "/feed.xml", items: [eventFeedItem({ ...event, title: "A \u0001<b> & c" })] });
  assert.ok(xml.includes("<title>D &amp; D</title>") && xml.includes("<title>A &lt;b&gt; &amp; c</title>"));
  assert.ok(xml.includes(`<guid isPermaLink="false">event:${event.id}</guid>`) && !xml.includes("\u0001"));
  assert.ok(xml.includes("<pubDate>Wed, 16 Dec 2026 11:45:00 GMT</pubDate>"));
});

test("Spanish page: own text and links, only for events with a Spanish title and summary", () => {
  const es = { ...event, title_es: "Meta no alcanza su objetivo", summary_es: "• Meta fijó un objetivo." };
  assert.ok(hasLang(es, "es") && !hasLang(event, "es") && !hasLang({ ...es, summary_es: null }, "es"));
  const body = eventBodyIn("es", { ...es, article_count: 1 }, [es, event]);
  assert.ok(body.includes('lang="es"') && body.includes("<h1>Meta no alcanza su objetivo</h1>") && body.includes("Impacto 85/100 · 1 fuente ·"));
  assert.equal(body.split("/es/event/").length - 1, 1, "related events without Spanish are left out");
  assert.ok(homeBodyIn("es", [es]).includes("Noticias de tecnología en español"));
  assert.ok(eventBody(es).includes(`href="/es${eventPath(event)}"`) && !eventBody(event).includes("/es/event/"));
  const item = eventFeedItem(es, "es");
  assert.deepEqual([item.title, item.path, item.guid], [es.title_es, `/es${eventPath(event)}`, `es:event:${event.id}`]);
  assert.ok(!isHomeReady([es, es, es, es], "es") && isHomeReady([es, es, es, es, es], "es"));
});
