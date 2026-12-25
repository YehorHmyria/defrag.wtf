import express from "express";
import crypto from "crypto";
import { config } from "./config.js";
import { createCache } from "./cache.js";
import { clientKey, hopShape, createRateLimit } from "./security.js";
import { supabase } from "./db.js";
import { SOURCES, trustByName, kindByName } from "./sources.js";
import { computeCredibility } from "./scoring.js";
import { answerFromContext, describePicks } from "./ai.js";
import { getPicks, tipOfDay } from "./picks.js";
import { runDefragProcess, runState } from "./pipeline.js";
import { budgetSnapshot } from "./budget.js";
import { buildEventMap, nameFromTitles } from "./eventmap.js";
import { checkQuestion, isGrounded, createDailyQuota, REFUSAL, SERVICE_ANSWER } from "./askguard.js";
import { entityPage, indexEntities, rankEntities, relatedEvents } from "./entities.js";
import { isIndexable, LANGS, hasLang } from "./seo.js";
import { samples } from "./staging.js";
import { SYMBOLS, PRICE_SOURCES, MARKET_INDEX, getCandles } from "./markets.js";
import { assetsFor, countBySymbol, marketView, eventMarket } from "./marketstats.js";
import { buildEdition, resolveEditionDate, currentEditionDate, editionWindow, neighbours, ARCHIVE_DAYS } from "./coffeed.js";

export const router = express.Router();
// on staging picks keep their source text: descriptions would use up the production quota
const describe = config.staging ? undefined : describePicks;

const COLS =
  "id,title,summary,short_tag,impact_score,original_url,source_name,source_kind,published_at,created_at," +
  "title_uk,summary_uk,event_type,entities,stack_tags,cve_ids,score_breakdown,meta,event_id";

const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const clampInt = (v, def, lo, hi) => Math.max(lo, Math.min(hi, parseInt(v) || def));

// ---- cache (one load per key, stale-while-revalidate; see cache.js) ---------
const { cached } = createCache();

// ---- helpers ---------------------------------------------------------------
const parseStack = (s) =>
  String(s || "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 60);

/** Which items of the user's stack does this article touch? */
export function matchStack(article, stack) {
  if (!stack.length) return [];
  const names = new Set([
    ...(article.stack_tags || []),
    ...(article.entities || []).map((e) => String(e.name).toLowerCase()),
  ]);
  const title = ` ${String(article.title).toLowerCase()} `;
  return stack.filter((s) => names.has(s) || title.includes(` ${s} `));
}

function guard(handler) {
  return async (req, res) => {
    if (!config.isConfigured) return res.status(503).json({ error: "Service not configured", missingVariables: config.missing });
    try {
      await handler(req, res);
    } catch (err) {
      console.error(`❌ ${req.path}:`, err.message);
      res.status(500).json({ error: "Internal error" });
    }
  };
}

async function fetchWindow(hours, limit = 800) {
  const { data, error } = await supabase
    .from("defrag_articles")
    .select(COLS)
    .gte("published_at", hoursAgo(hours))
    .order("published_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data || [];
}

/** Every article of the last `hours`, read in pages (Supabase returns at most 1000 rows per request). */
async function fetchAll(hours, max = 6000) {
  const out = [];
  const since = hoursAgo(hours);
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await supabase
      .from("defrag_articles")
      .select(COLS)
      .gte("published_at", since)
      .order("published_at", { ascending: false })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

const LIGHT_COLS = "id,event_id,title,impact_score,published_at,entities,source_name,source_kind";

/**
 * Every article ever collected, in pages, with only the columns that grouping and counting need.
 * The second sort key keeps the pages stable when many articles share a publication time.
 */
async function fetchArchive(max = 100_000) {
  const page = async (from) => {
    const { data, error } = await supabase
      .from("defrag_articles")
      .select(LIGHT_COLS)
      .order("published_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    return data || [];
  };
  const out = [];
  for (let from = 0; from < max; from += 5000) {
    const pages = await Promise.all([0, 1, 2, 3, 4].map((i) => page(from + i * 1000)));
    out.push(...pages.flat());
    if (pages.at(-1).length < 1000) break;
  }
  return out;
}

/** All articles of the given events. An event without event_id is a single article and goes by its id. */
async function fetchByEvents(ids) {
  const out = new Map();
  for (let i = 0; i < ids.length; i += 60) {
    const list = ids.slice(i, i + 60).join(",");
    const { data, error } = await supabase.from("defrag_articles").select(COLS).or(`event_id.in.(${list}),id.in.(${list})`);
    if (error) throw new Error(error.message);
    for (const a of data || []) out.set(a.id, a);
  }
  return [...out.values()];
}

/** The map of the whole archive: hubs are counted over everything, full texts are read only for the dots shown. */
async function archiveMap(hubs) {
  const light = nameFromTitles(await fetchArchive());
  const events = groupEvents(light);
  const map = buildEventMap(events, light, { hubs, perHub: 16 });
  const full = new Map(groupEvents(await fetchByEvents(map.events.map((e) => e.id))).map((e) => [e.id, e]));
  return {
    ...map,
    events: map.events.filter((e) => full.has(e.id)).map((e) => ({ ...full.get(e.id), hubs: e.hubs })),
    total: events.length,
    since: light.at(-1)?.published_at || null,
  };
}

// slow to build (every article is read), so visitors get the kept copy for up to 10 h while a fresh one loads
const archiveMapCached = (hubs) => cached(`map:all:${hubs}`, 60 * 60_000, () => archiveMap(hubs))();
/** Called at start, so the first visitor does not wait. 30 = the number of hubs GraphView asks for. */
export const warmArchiveMap = () => archiveMapCached(30);

/** An article's meta for visitors: without the Spanish text, which the event carries itself. */
const publicMeta = ({ es: _es, ...meta } = {}) => meta;

export function groupEvents(articles, stack = []) {
  const groups = new Map();
  for (const a of articles) {
    const key = a.event_id || a.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(a);
  }
  return [...groups.entries()].map(([id, list]) => {
    const top = [...list].sort((a, b) => b.impact_score - a.impact_score)[0];
    const timeline = [...list].sort((a, b) => new Date(a.published_at) - new Date(b.published_at));
    const entityCount = new Map();
    list.forEach((a) => (a.entities || []).forEach((e) => entityCount.set(e.name, (entityCount.get(e.name) || 0) + 1)));
    const es = top.meta?.es || list.map((a) => samples.get(a.id)).find(Boolean);
    const matched = [...new Set(list.flatMap((a) => matchStack(a, stack)))];
    return {
      id,
      title: top.title,
      title_uk: top.title_uk,
      title_es: es?.title || null,
      summary: top.summary,
      summary_uk: top.summary_uk,
      summary_es: es?.summary || null,
      short_tag: top.short_tag,
      event_type: top.event_type,
      max_impact: top.impact_score,
      score_breakdown: top.score_breakdown,
      cve_ids: [...new Set(list.flatMap((a) => a.cve_ids || []))],
      stack_tags: [...new Set(list.flatMap((a) => a.stack_tags || []))],
      entities: [...entityCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([name]) => name),
      first_seen: timeline[0].published_at,
      last_seen: timeline[timeline.length - 1].published_at,
      article_count: list.length,
      credibility: computeCredibility(list, trustByName, kindByName),
      matched,
      relevance: matched.length,
      articles: timeline.map((a) => ({
        id: a.id,
        title: a.title,
        source_name: a.source_name,
        source_kind: a.source_kind,
        url: a.original_url,
        published_at: a.published_at,
        meta: publicMeta(a.meta || {}),
      })),
    };
  });
}

// ---- public endpoints ------------------------------------------------------

router.get("/health", (req, res) =>
  res.json({ status: "ok", service: "Defrag.WTF Backend", configured: config.isConfigured, timestamp: new Date().toISOString() })
);

/** Flat article list (kept backwards-compatible). q = full-text search. */
router.get("/api/articles", guard(async (req, res) => {
  const page = clampInt(req.query.page, 1, 1, 1000);
  const limit = clampInt(req.query.limit, 20, 1, 100);
  const days = clampInt(req.query.days, 2, 1, 90);
  const type = req.query.type || "signal";
  const from = (page - 1) * limit;

  let query = supabase
    .from("defrag_articles")
    .select(COLS)
    .gte("published_at", hoursAgo(days * 24))
    .order("published_at", { ascending: false })
    .range(from, from + limit - 1);

  if (type === "signal") query = query.gte("impact_score", 70);
  else if (type === "trash") query = query.lt("impact_score", 70);
  if (req.query.tag) query = query.eq("short_tag", String(req.query.tag).toUpperCase());
  if (req.query.source) query = query.eq("source_name", req.query.source);
  if (req.query.q) query = query.textSearch("fts", String(req.query.q).slice(0, 100), { type: "websearch", config: "english" });

  const { data, error } = await query;
  if (error) throw new Error(error.message); // logged; the visitor gets a plain "Internal error"
  res.json(data);
}));

/** Clustered events: the core of the hub. */
router.get("/api/events", guard(async (req, res) => {
  const days = clampInt(req.query.days, 2, 1, 14);
  const limit = clampInt(req.query.limit, 20, 1, 60);
  const page = clampInt(req.query.page, 1, 1, 100);
  const stack = parseStack(req.query.stack);
  const sort = req.query.sort || (stack.length ? "relevance" : "impact");
  const type = req.query.type || "signal"; // signal | trash | all
  const tag = req.query.tag ? String(req.query.tag).toUpperCase() : null;
  const eventType = req.query.event_type ? String(req.query.event_type).toUpperCase() : null;

  const articles = await cached(`win:${days}`, 45_000, () => fetchWindow(days * 24))();
  let events = groupEvents(articles, stack);

  if (type === "signal") events = events.filter((e) => e.max_impact >= 70);
  else if (type === "trash") events = events.filter((e) => e.max_impact < 70);
  if (tag) events = events.filter((e) => e.short_tag === tag);
  if (eventType) events = events.filter((e) => e.event_type === eventType);

  const sorters = {
    impact: (a, b) => b.max_impact - a.max_impact || new Date(b.last_seen) - new Date(a.last_seen),
    recent: (a, b) => new Date(b.last_seen) - new Date(a.last_seen),
    relevance: (a, b) => b.relevance - a.relevance || b.max_impact - a.max_impact,
    coverage: (a, b) => b.article_count - a.article_count || b.max_impact - a.max_impact,
  };
  events.sort(sorters[sort] || sorters.impact);

  const total = events.length;
  res.json({ total, page, events: events.slice((page - 1) * limit, page * limit) });
}));

/** Entity co-occurrence graph (nodes/edges are counted per EVENT, not per article). */
router.get("/api/graph", guard(async (req, res) => {
  const days = clampInt(req.query.days, 7, 1, 30);
  const minCount = clampInt(req.query.min, 2, 1, 20);
  const maxNodes = clampInt(req.query.nodes, 60, 10, 150);

  const data = await cached(`graph:${days}:${minCount}:${maxNodes}`, 120_000, async () => {
    const articles = await fetchWindow(days * 24, 1500);
    const events = new Map();
    for (const a of articles) {
      const key = a.event_id || a.id;
      if (!events.has(key)) events.set(key, { entities: new Map(), impact: 0 });
      const ev = events.get(key);
      ev.impact = Math.max(ev.impact, a.impact_score);
      (a.entities || []).forEach((e) => ev.entities.set(String(e.name).toLowerCase(), e));
    }
    const nodes = new Map();
    const edges = new Map();
    for (const ev of events.values()) {
      const list = [...ev.entities.entries()];
      for (const [k, e] of list) {
        const n = nodes.get(k) || { id: k, name: e.name, type: e.type, count: 0, impact: 0 };
        n.count++;
        n.impact = Math.max(n.impact, ev.impact);
        nodes.set(k, n);
      }
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const [a, b] = [list[i][0], list[j][0]].sort();
          edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) || 0) + 1);
        }
    }
    const kept = [...nodes.values()].filter((n) => n.count >= minCount).sort((a, b) => b.count - a.count).slice(0, maxNodes);
    const ids = new Set(kept.map((n) => n.id));
    const links = [...edges.entries()]
      .map(([k, w]) => ({ source: k.split("|")[0], target: k.split("|")[1], weight: w }))
      .filter((l) => ids.has(l.source) && ids.has(l.target));
    return { nodes: kept, links, events: events.size };
  })();
  res.json(data);
}));

/** Event map: the busiest entities as hubs, their events (full event objects) as dots. days=all: the whole archive. */
router.get("/api/map", guard(async (req, res) => {
  const hubs = clampInt(req.query.hubs, 18, 4, 40);
  if (req.query.days === "all") {
    return res.json({ days: "all", ...(await archiveMapCached(hubs)) });
  }
  const days = clampInt(req.query.days, 2, 1, 30);
  const data = await cached(`map:${days}:${hubs}`, 120_000, async () => {
    const articles = await fetchWindow(days * 24, 1500);
    return { days, ...buildEventMap(groupEvents(articles), articles, { hubs, perHub: 16 }) };
  })();
  res.json(data);
}));

// ---- event and entity pages ------------------------------------------------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// every article of the window: one request returns at most 1000 rows, which covered only about a week
const entityWindow = (days) => cached(`entwin:${days}`, 10 * 60_000, () => fetchAll(days * 24))();

/** Slugs that have a company page now (the 30-day window), so pages link only to those. */
export async function loadEntitySlugs() {
  const articles = await entityWindow(30);
  return cached("entity-slugs:30", 10 * 60_000, async () => new Set(indexEntities(articles).map((e) => e.slug)))();
}

/** One event by id (all its articles, any age), or null. Also used by server.js for link previews. */
export async function loadEvent(id) {
  const key = String(id || "").toLowerCase();
  if (!UUID.test(key)) return null;
  return cached(`event:${key}`, 60_000, async () => {
    // articles of a clustered event share event_id; very old ones have no event_id and stand alone
    const { data, error } = await supabase
      .from("defrag_articles")
      .select(COLS)
      .or(`event_id.eq.${key},and(id.eq.${key},event_id.is.null)`)
      .limit(200);
    if (error) throw new Error(error.message);
    return data?.length ? groupEvents(data)[0] : null;
  })();
}

/** Events of the last 7 days that share entities with this one (event page, server-rendered text). */
export async function loadRelated(event) {
  const recent = await cached("win:7", 45_000, () => fetchWindow(7 * 24))();
  return relatedEvents(groupEvents(recent), event);
}

/** The home page's top events: signal events of the last 2 days, highest impact first. */
export async function loadTopEvents(limit = 30) {
  const articles = await cached("win:2", 45_000, () => fetchWindow(2 * 24))();
  return groupEvents(articles)
    .filter((e) => e.max_impact >= 70)
    .sort((a, b) => b.max_impact - a.max_impact || new Date(b.last_seen) - new Date(a.last_seen))
    .slice(0, limit);
}

/** Newest high-impact events of the last 7 days (RSS). */
export async function loadRecentEvents(limit = 50) {
  const articles = await cached("win:7", 45_000, () => fetchWindow(7 * 24))();
  return groupEvents(articles).filter((e) => e.max_impact >= 70)
    .sort((a, b) => new Date(b.first_seen) - new Date(a.first_seen)).slice(0, limit);
}

/** Top entities of the last 30 days (directory page text, llms.txt). */
export async function loadTopEntities(limit = 100) {
  const articles = await entityWindow(30);
  return cached(`entities:30:${limit}:`, 120_000, async () => rankEntities(articles, { limit }))();
}

/** Company / technology page data for the last `days`, or null. Also used for link previews. */
export async function loadEntity(slug, days = 30) {
  const s = String(slug || "").toLowerCase().slice(0, 80);
  const articles = await entityWindow(days);
  return cached(`entity:${s}:${days}`, 120_000, async () => entityPage(articles, groupEvents(articles), s, { days }))();
}

/** Pages for sitemap.xml: events and entities of the last 30 days. */
export async function sitemapData() {
  const articles = await entityWindow(30);
  return cached("sitemap", 600_000, async () => ({
    events: groupEvents(articles).filter(isIndexable).map((e) => ({ id: e.id, title: e.title, last_seen: e.last_seen, langs: LANGS.filter((l) => hasLang(e, l)) })),
    entities: rankEntities(articles, { limit: 300 }).map((e) => ({ slug: e.slug, last_seen: e.last_seen })),
  }))();
}

// ---- Coffeed: the morning briefing ---------------------------------------------
/** Articles of one edition window; past editions never change, so they are cached longer. */
function editionArticles(date) {
  const { from, to } = editionWindow(date);
  const ttl = date === currentEditionDate() ? 5 * 60_000 : 6 * 3_600_000;
  return cached(`edition:${date}`, ttl, async () => {
    const { data, error } = await supabase
      .from("defrag_articles")
      .select(COLS)
      .gte("published_at", from)
      .lt("published_at", to)
      .order("published_at", { ascending: false })
      .limit(1500);
    if (error) throw new Error(error.message);
    return data || [];
  })();
}

/** One edition (no stack = the shared one; also used by server.js for link previews), or null. */
export async function loadEdition(requestedDate, stack = []) {
  const date = resolveEditionDate(requestedDate);
  if (!date) return null;
  const articles = await editionArticles(date);
  const edition = buildEdition(groupEvents(articles, stack), { date, stackSet: stack.length > 0 });
  let tip = null;
  try {
    tip = tipOfDay((await getPicks({ describe })).items, edition.to);
  } catch (err) {
    console.error("❌ coffeed tip:", err.message); // the edition works without it
  }
  return { ...edition, tip, ...neighbours(date) };
}

/** Events by id, in the order of the ids (a reader's saved news). */
export async function loadEventsByIds(ids) {
  const found = new Map(groupEvents(await fetchByEvents(ids)).map((e) => [e.id, e]));
  return ids.map((id) => found.get(id)).filter(Boolean);
}

/** Events for a newsletter issue: the current edition's day, or the seven editions up to it. */
export async function loadIssueEvents(kind, stack = []) {
  const dates = [resolveEditionDate()];
  while (kind === "weekly" && dates.length < 7) {
    const { prev } = neighbours(dates.at(-1));
    if (!prev) break;
    dates.push(prev);
  }
  return groupEvents((await Promise.all(dates.map(editionArticles))).flat(), stack);
}

/** Dates of the archive, newest first (for the sitemap). */
export function editionDates() {
  const out = [];
  for (let d = resolveEditionDate(); d && out.length < ARCHIVE_DAYS; d = neighbours(d).prev) out.push(d);
  return out;
}

/** Current picks with model descriptions (also the picks page text). */
export const loadPicks = () => getPicks({ describe });

router.get("/api/picks", guard(async (req, res) => {
  res.json(await loadPicks());
}));

router.get("/api/coffeed", guard(async (req, res) => {
  const edition = await loadEdition(req.query.date, parseStack(req.query.stack));
  if (!edition) return res.status(404).json({ error: "No such edition" });
  res.json(edition);
}));

// ---- markets: crypto and stock prices next to the news ---------------------------
/** Candles that may be missing: a failed fetch is logged and left out. */
async function candlesOrNull(symbol) {
  try {
    return await getCandles(symbol);
  } catch (err) {
    console.error(`❌ market ${symbol}:`, err.message);
    return null;
  }
}

/** Candles for every asset the event is about (plus the market index for stocks). */
async function marketReaction(event) {
  const symbols = assetsFor(event);
  if (!symbols.length) return [];
  const candles = {};
  for (const symbol of symbols) {
    const c = await candlesOrNull(symbol);
    if (c) candles[symbol] = c;
  }
  const index = symbols.some((s) => SYMBOLS[s]?.kind === "stock") ? await candlesOrNull(MARKET_INDEX) : null;
  return eventMarket(event, candles, SYMBOLS, Date.now(), index);
}

const ASSET_LIST = Object.entries(SYMBOLS).map(([symbol, v]) => ({ symbol, name: v.name, kind: v.kind }));

router.get("/api/markets", guard(async (req, res) => {
  const asked = String(req.query.symbol || "BTC").toUpperCase();
  const symbol = SYMBOLS[asked] ? asked : "BTC";
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const def = SYMBOLS[symbol];
  const data = await cached(`markets:${symbol}:${days}`, 5 * 60_000, async () => {
    const [candles, articles] = await Promise.all([getCandles(symbol), cached(`mwin:${days}`, 5 * 60_000, () => fetchAll(days * 24))()]);
    const index = def.kind === "stock" ? await candlesOrNull(MARKET_INDEX) : null;
    const events = groupEvents(articles);
    const counts = countBySymbol(events);
    return {
      ...marketView({ symbol, name: def.name, kind: def.kind, days, candles, events, index }),
      source: PRICE_SOURCES[def.kind],
      note: def.note || null,
      index: index ? { symbol: MARKET_INDEX, name: SYMBOLS[MARKET_INDEX].name } : null,
      assets: ASSET_LIST.map((a) => ({ ...a, count: counts[a.symbol] || 0 })),
    };
  })();
  res.json(data);
}));

router.get("/api/event/:id", guard(async (req, res) => {
  const event = await loadEvent(req.params.id);
  if (!event) return res.status(404).json({ error: "Event not found" });
  const market = await cached(`market:${event.id}`, 10 * 60_000, () => marketReaction(event))();
  res.json({ event, related: await loadRelated(event), market });
}));

router.get("/api/entity/:slug", guard(async (req, res) => {
  const days = clampInt(req.query.days, 30, 7, 60);
  const page = await loadEntity(req.params.slug, days);
  if (!page) return res.status(404).json({ error: "Not mentioned in this period" });
  res.json(page);
}));

/** Companies and technologies ranked by the number of events that mention them. */
router.get("/api/entities", guard(async (req, res) => {
  const days = clampInt(req.query.days, 30, 7, 60);
  const limit = clampInt(req.query.limit, 100, 10, 300);
  const type = req.query.type ? String(req.query.type).toUpperCase() : undefined;
  const articles = await entityWindow(days);
  const list = await cached(`entities:${days}:${limit}:${type || ""}`, 120_000, async () => rankEntities(articles, { limit, type }))();
  res.json({ days, entities: list });
}));

/** Per-day event counts for the hottest entities. */
router.get("/api/trends", guard(async (req, res) => {
  const days = clampInt(req.query.days, 14, 3, 60);
  const data = await cached(`trends:${days}`, 120_000, async () => {
    const articles = await fetchWindow(days * 24, 2000);
    const dayKeys = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 86400000).toISOString().slice(0, 10));
    const per = new Map(); // entity -> Map(day -> Set(eventId))
    const byType = {};
    const seenEvt = new Set();
    for (const a of articles) {
      const day = new Date(a.published_at).toISOString().slice(0, 10);
      const key = a.event_id || a.id;
      if (!seenEvt.has(key)) {
        seenEvt.add(key);
        byType[a.event_type || "OTHER"] = (byType[a.event_type || "OTHER"] || 0) + 1;
      }
      for (const e of a.entities || []) {
        const k = String(e.name).toLowerCase();
        if (!per.has(k)) per.set(k, { name: e.name, type: e.type, days: new Map() });
        const d = per.get(k).days;
        if (!d.has(day)) d.set(day, new Set());
        d.get(day).add(key);
      }
    }
    const series = [...per.values()]
      .map((s) => {
        const counts = dayKeys.map((d) => s.days.get(d)?.size || 0);
        return { name: s.name, type: s.type, counts, total: counts.reduce((a, b) => a + b, 0) };
      })
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);
    return { days: dayKeys, series, by_type: byType };
  })();
  res.json(data);
}));

/** Stack radar: security / deprecation / outage events that touch the user's stack. */
router.get("/api/alerts", guard(async (req, res) => {
  const stack = parseStack(req.query.stack);
  if (!stack.length) return res.json({ stack, alerts: [] });
  const days = clampInt(req.query.days, 14, 1, 30);
  const articles = await cached(`win:${days * 24}`, 60_000, () => fetchWindow(days * 24, 1500))();
  const alertTypes = new Set(["SECURITY", "DEPRECATION", "OUTAGE"]);
  const alerts = groupEvents(articles.filter((a) => alertTypes.has(a.event_type)), stack)
    .filter((e) => e.matched.length)
    .sort((a, b) => b.max_impact - a.max_impact)
    .slice(0, 50);
  res.json({ stack, alerts });
}));

router.get("/api/stats", guard(async (req, res) => {
  const data = await cached("stats", 60_000, async () => {
    const { data, error } = await supabase
      .from("defrag_articles")
      .select("id,event_id,source_name,created_at,impact_score")
      .gte("published_at", hoursAgo(24))
      .limit(3000);
    if (error) throw new Error(error.message);
    const events = new Set(data.map((a) => a.event_id || a.id));
    return {
      articles_24h: data.length,
      events_24h: events.size,
      sources_active: new Set(data.map((a) => a.source_name)).size,
      sources_total: SOURCES.length,
      signal_24h: new Set(data.filter((a) => a.impact_score >= 70).map((a) => a.event_id || a.id)).size,
      last_ingest: runState.lastRun || data.map((a) => a.created_at).sort().pop() || null,
      running: runState.running,
    };
  })();
  // the LLM budget is live (not part of the 60 s cache)
  const { requests_remaining, tokens_remaining } = budgetSnapshot().ingestion_model.ingestion;
  res.json({ ...data, llm_budget: { requests_remaining, tokens_remaining, last_quota_stop: runState.lastQuota } });
}));

router.get("/api/sources", (req, res) =>
  res.json({ sources: SOURCES.map(({ name, kind, trust }) => ({ name, kind, trust })), last_report: runState.lastReport })
);

// ---- Ask Defrag (RAG over the article base) ---------------------------------
const seenShapes = new Set(); // how requests reach us (kinds of hops only), logged once each
const askRate = createRateLimit({ max: 6, windowMs: 60_000 });
const askQuota = createDailyQuota({ perClient: config.askDailyPerClient, total: config.askDailyTotal });
const STOPWORDS = new Set("what which when where who whom whose why how is are was were be been the a an of to in on for and or with by at from about this that these those did does do has have had happened new latest recent tell me show give any anything".split(" "));

router.post("/api/ask", express.json({ limit: "4kb" }), guard(async (req, res) => {
  if (!config.askEnabled) return res.status(404).json({ error: "Ask Defrag is switched off for now." });
  const client = clientKey(req);
  const shape = hopShape(req);
  if (!seenShapes.has(shape) && seenShapes.size < 10) {
    seenShapes.add(shape);
    console.log(`🌐 Ask request path: ${shape}`);
  }
  if (!askRate.hit(client)) return res.status(429).json({ error: "Rate limit: 6 questions per minute" });

  const question = String(req.body?.question || "").trim().slice(0, 300);
  const check = checkQuestion(question);
  if (check.kind === "short") return res.status(400).json({ error: "Question too short" });
  // off-topic tasks and questions about Defrag itself are answered without the model
  if (check.kind === "offtopic") return res.json({ answer: REFUSAL, sources: [], refused: true });
  if (check.kind === "service") return res.json({ answer: SERVICE_ANSWER, sources: [] });

  const words = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}.+#-]{2,}/gu) || [])].filter((w) => !STOPWORDS.has(w)).slice(0, 8);
  if (!words.length) return res.json({ answer: "Ask about a specific technology, company or event.", sources: [] });

  const { data, error } = await supabase
    .from("defrag_articles")
    .select("id,title,summary,source_name,original_url,published_at,impact_score")
    .textSearch("fts", words.join(" or "), { type: "websearch", config: "english" })
    .order("published_at", { ascending: false })
    .limit(8);
  if (error) throw new Error(error.message); // logged; the visitor gets a plain "Internal error"
  if (!data?.length) return res.json({ answer: "No matching articles in the Defrag database.", sources: [] });

  const limit = askQuota.take(client);
  if (limit) {
    return res.status(429).json({
      error: limit === "client" ? "Daily limit reached for your connection. Try again tomorrow." : "Ask Defrag has reached its daily limit. Try again tomorrow.",
    });
  }

  const context = data.map((a, i) => `[${i + 1}] ${a.title} (${a.source_name}, ${a.published_at.slice(0, 10)})\n${a.summary}`).join("\n\n");
  let answer;
  try {
    answer = await answerFromContext(question, context);
  } catch (err) {
    if (err.quota) return res.status(503).json({ error: "The AI quota is used up for now. Try again in a few minutes." });
    throw err;
  }
  // an answer without citations is not grounded in the news: do not pass it on
  if (!isGrounded(answer)) console.warn(`⚠️ Ask: answer without citations dropped (${answer.length} chars)`);
  if (!isGrounded(answer)) return res.json({ answer: REFUSAL, sources: [], refused: true });
  res.json({
    answer,
    sources: data.map((a, i) => ({ n: i + 1, title: a.title, url: a.original_url, source_name: a.source_name, published_at: a.published_at })),
  });
}));

// ---- Protected ingestion trigger -------------------------------------------
const safeEqual = (a = "", b = "") => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function trigger(secret, res) {
  if (!config.isConfigured || !safeEqual(secret, config.secret)) return res.status(401).json({ error: "Unauthorized" });
  if (config.staging) return res.status(403).json({ error: "Ingestion is off on staging" });
  if (runState.running) return res.status(409).json({ status: "already_running" });
  res.json({ status: "started", timestamp: new Date().toISOString() });
  runDefragProcess().catch((err) => console.error("❌ Background ingestion error:", err));
}

router.post("/api/defrag/run", (req, res) => trigger(req.get("x-defrag-secret"), res));
