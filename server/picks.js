/**
 * Picks: new tools, practical tips and product updates for developers, from seven curated sources.
 * Separate from the news pipeline: nothing is stored in the database; sources are read on demand and
 * kept in memory. Each item gets a kind:
 *   TOOL   - something you can install or try (Show HN, Console.dev, Hugging Face)
 *   TIP    - a practice, technique or how-to (Simon Willison, Lobsters "practices", dev.to)
 *   UPDATE - a new feature in a tool developers already use (GitHub Changelog)
 */
import Parser from "rss-parser";

const UA = "Mozilla/5.0 (compatible; DefragBot/2.0; +https://defrag.ink)";
const rss = new Parser({ timeout: 15000, headers: { "User-Agent": UA, Accept: "*/*" } });
const DAY = 86_400_000;
export const WINDOW_DAYS = 7;

export const PICK_SOURCES = [
  { id: "showhn", name: "Show HN", kind: "TOOL", weight: 1.0 },
  { id: "console", name: "Console.dev", kind: "TOOL", weight: 1.3 },
  { id: "hf", name: "Hugging Face", kind: "TOOL", weight: 0.7 },
  { id: "simon", name: "Simon Willison", kind: "TIP", weight: 1.2 },
  { id: "lobsters", name: "Lobsters", kind: "TIP", weight: 0.9 },
  { id: "devto", name: "dev.to", kind: "TIP", weight: 0.8 },
  { id: "ghchangelog", name: "GitHub Changelog", kind: "UPDATE", weight: 0.9 },
];
const SRC = Object.fromEntries(PICK_SOURCES.map((s) => [s.id, s]));

// ---- pure helpers (tested) ---------------------------------------------------
export const plain = (html, max = 280) => {
  const s = String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20))}…`;
};

/** Stable short id from a URL (FNV-1a), so the client can key and track items. */
export function pickId(url) {
  let h = 0x811c9dc5;
  for (const ch of String(url)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

const item = (src, { title, url, publishedAt, text = "", signal = 0, discussion = null, tags = [] }) => ({
  id: pickId(url),
  kind: SRC[src].kind,
  source: SRC[src].name,
  sourceId: src,
  title: plain(title, 140),
  url,
  discussion,
  publishedAt: new Date(publishedAt).toISOString(),
  text: plain(text),
  signal,
  tags: [...new Set(tags.map((t) => String(t).toLowerCase()))].slice(0, 6),
});

/** Simon Willison's feed also carries his own package releases ("datasette-graphql 3.2a0") and quotes. */
export const isSimonNoise = (title) => /^[\w.-]+ v?\d+(\.\d+)*[a-z]*\d*$/i.test(title.trim()) || /^Quoting /.test(title);

/** Hugging Face trending lists many re-uploads of one model; keep originals, drop re-quantizations and unfiltered variants. */
export const HF_NOISE = /gguf|uncensored|abliterat|nsfw|heretic|-awq\b|-gptq|-mlx|\bmlx\b|-fp8|-int[48]|-bnb|-exl2|quantized|lora\b/i;
export const hfBase = (id) => id.split("/").pop().toLowerCase().replace(/[-_.](gguf|awq|gptq|mlx|fp8|int4|int8|bnb.*|exl2).*$/, "");

const DEVTO_NOISE = /\b(congrats|congratulations|winners?|challenge|hiring|meme|giveaway|weekly (thread|discussion)|what are you (working|learning))\b/i;
export const isDevtoNoise = (a) => DEVTO_NOISE.test(a.title) || (a.public_reactions_count || 0) < 60;

/**
 * Rank: source weight × (1 + votes percentile within its source) × freshness (half-life 3 days).
 * Votes are not comparable across sources (HN points, dev.to reactions, HF likes), so each item is
 * compared only with items of the same source; sources without votes (curated ones) sit at 0.5.
 */
export function rankScore(p, pctl, now = Date.now()) {
  const ageDays = Math.max(0, (now - Date.parse(p.publishedAt)) / DAY);
  return SRC[p.sourceId].weight * (1 + pctl) * 0.5 ** (ageDays / 3);
}

/** Percentile (0..1) of each item's votes among items of the same source; 0.5 when a source has no votes. */
export function percentiles(items) {
  const bySrc = new Map();
  items.forEach((p) => bySrc.set(p.sourceId, [...(bySrc.get(p.sourceId) || []), p.signal || 0]));
  const out = new Map();
  items.forEach((p) => {
    const xs = bySrc.get(p.sourceId);
    if (xs.every((x) => x === 0) || xs.length === 1) return out.set(p, 0.5);
    const below = xs.filter((x) => x < (p.signal || 0)).length;
    const same = xs.filter((x) => x === (p.signal || 0)).length;
    out.set(p, (below + (same - 1) / 2) / (xs.length - 1));
  });
  return out;
}

/** Drop old items and duplicates (same URL from two sources), best first. */
export function selectPicks(items, now = Date.now(), windowDays = WINDOW_DAYS) {
  const seen = new Set();
  const fresh = items.filter((p) => Number.isFinite(Date.parse(p.publishedAt)) && now - Date.parse(p.publishedAt) <= windowDays * DAY);
  const pct = percentiles(fresh);
  return fresh
    .map((p) => ({ ...p, score: Math.round(rankScore(p, pct.get(p), now) * 1000) / 1000 }))
    .sort((a, b) => b.score - a.score)
    .filter((p) => {
      const k = p.url.replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

// ---- fetchers -----------------------------------------------------------------
async function getJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

const FETCH = {
  async showhn() {
    const since = Math.floor((Date.now() - WINDOW_DAYS * DAY) / 1000);
    const data = await getJson(`https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=points%3E80,created_at_i%3E${since}&hitsPerPage=60`);
    return data.hits
      .filter((h) => h.title)
      .map((h) => item("showhn", {
        title: h.title.replace(/^Show HN:\s*/i, ""),
        url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
        publishedAt: h.created_at,
        text: h.story_text || "",
        signal: h.points,
        discussion: `https://news.ycombinator.com/item?id=${h.objectID}`,
      }));
  },
  async console() {
    const feed = await rss.parseURL("https://console.dev/rss.xml");
    return feed.items
      .filter((i) => i.title && !/^Sponsor:/i.test(i.title))
      .map((i) => item("console", {
        title: i.title.replace(/^(Tool|Beta|Interview|Article):\s*/i, ""),
        url: i.link,
        publishedAt: i.isoDate || i.pubDate,
        text: (i.contentSnippet || "").replace(/\s*What we like:\s*/i, " ").replace(/\s*What we dislike:.*$/is, ""),
        tags: /^Beta:/i.test(i.title) ? ["beta"] : [],
      }));
  },
  async hf() {
    const models = await getJson("https://huggingface.co/api/models?sort=trendingScore&limit=40&full=false");
    const seen = new Set();
    const now = new Date().toISOString();
    return models
      .filter((m) => !HF_NOISE.test(m.id))
      .filter((m) => {
        // one entry per model family: drop re-uploads whose name contains a model already kept
        const base = hfBase(m.id);
        if ([...seen].some((s) => base.includes(s) || s.includes(base))) return false;
        seen.add(base);
        return true;
      })
      .slice(0, 12)
      .map((m) => item("hf", {
        title: m.id,
        url: `https://huggingface.co/${m.id}`,
        // trending is "now"; the model's own date says when it appeared
        publishedAt: m.createdAt && Date.now() - Date.parse(m.createdAt) < WINDOW_DAYS * DAY ? m.createdAt : now,
        text: [m.pipeline_tag && `Task: ${m.pipeline_tag.replace(/-/g, " ")}.`, m.likes && `${m.likes.toLocaleString("en-US")} likes`, m.downloads && `${m.downloads.toLocaleString("en-US")} downloads`].filter(Boolean).join(" "),
        signal: m.likes || 0,
        tags: ["ai", "huggingface", m.library_name].filter(Boolean),
      }));
  },
  async simon() {
    const feed = await rss.parseURL("https://simonwillison.net/atom/everything/");
    return feed.items
      .filter((i) => i.title && !isSimonNoise(i.title))
      .map((i) => item("simon", {
        title: i.title,
        url: i.link,
        publishedAt: i.isoDate || i.pubDate,
        // the summary repeats the title first
        text: plain(i.summary || i.content || "", 2000).replace(new RegExp(`^${i.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`), ""),
        tags: ["ai", "llm"],
      }));
  },
  async lobsters() {
    const feed = await rss.parseURL("https://lobste.rs/t/practices.rss");
    return feed.items
      .filter((i) => i.title && i.link)
      .map((i) => item("lobsters", {
        title: i.title,
        url: i.link,
        publishedAt: i.isoDate || i.pubDate,
        discussion: i.comments || null,
        tags: (i.categories || []).filter((c) => typeof c === "string" && c !== "practices"),
      }));
  },
  async devto() {
    const lists = await Promise.all(["ai", "productivity", "webdev"].map((tag) => getJson(`https://dev.to/api/articles?tag=${tag}&top=7&per_page=30`)));
    return lists.flat()
      .filter((a) => !isDevtoNoise(a))
      .map((a) => item("devto", {
        title: a.title,
        url: a.url,
        publishedAt: a.published_at,
        text: a.description || "",
        signal: a.public_reactions_count,
        tags: a.tag_list || [],
      }));
  },
  async ghchangelog() {
    const feed = await rss.parseURL("https://github.blog/changelog/feed/");
    return feed.items
      .filter((i) => i.title && i.link)
      .map((i) => item("ghchangelog", {
        title: i.title,
        url: i.link,
        publishedAt: i.isoDate || i.pubDate,
        text: (i.contentSnippet || "").replace(/\s*The post .* appeared first on .*$/s, ""),
        tags: ["github", ...(i.categories || []).map((c) => (typeof c === "string" ? c : c?._)).filter((c) => c && !/^(release|improvement|retired|deprecation)$/i.test(c))],
      }));
  },
};

/** Read every source in parallel; a failing source is reported and skipped. */
export async function fetchPicks() {
  const results = await Promise.allSettled(PICK_SOURCES.map((s) => FETCH[s.id]()));
  const items = [];
  const report = [];
  results.forEach((r, i) => {
    const name = PICK_SOURCES[i].name;
    if (r.status === "fulfilled") { items.push(...r.value); report.push({ source: name, ok: true, count: r.value.length }); }
    else report.push({ source: name, ok: false, error: r.reason?.message });
  });
  return { items: selectPicks(items), report };
}

// ---- serving: cache + short descriptions ---------------------------------------
const REFRESH_MS = 30 * 60_000;
const BATCH = 10;
const DESCRIBE_TOP = 40; // only the best-ranked items get a model description
const MAX_BATCHES_PER_DAY = 10;

const described = new Map(); // id -> { kind, what, what_uk, what_es, stack_tags }
let state = { items: [], report: [], at: 0, loading: null };
let budget = { day: "", used: 0 };
let describing = null;

/** Apply model descriptions: SKIP drops the item, the model's kind wins over the source's default. */
export function applyDescriptions(items, map) {
  return items
    .filter((p) => map.get(p.id)?.kind !== "SKIP")
    .map((p) => {
      const d = map.get(p.id);
      if (!d) return p;
      return { ...p, kind: d.kind, what: d.what, what_uk: d.what_uk, what_es: d.what_es, tags: [...new Set([...d.stack_tags, ...p.tags])].slice(0, 6) };
    });
}

/** Describe the best items that have no description yet, in the background, within a daily budget. */
function describeInBackground(describe) {
  if (describing || !describe) return;
  const todo = state.items.slice(0, DESCRIBE_TOP).filter((p) => !described.has(p.id));
  if (!todo.length) return;
  describing = (async () => {
    for (let k = 0; k < todo.length; k += BATCH) {
      const day = new Date().toISOString().slice(0, 10);
      if (budget.day !== day) budget = { day, used: 0 };
      if (budget.used >= MAX_BATCHES_PER_DAY) break;
      budget.used++;
      const batch = todo.slice(k, k + BATCH);
      try {
        const out = await describe(batch);
        out.forEach((d) => described.set(batch[d.i].id, d));
      } catch (err) {
        console.error("❌ picks description:", err.message);
        if (err.quota) break; // daily token limit: keep the source texts for now
      }
    }
  })().finally(() => { describing = null; });
}

/** Current picks (best first). Refreshes sources every 30 minutes; descriptions fill in as they arrive. */
export async function getPicks({ describe } = {}) {
  if (!state.loading && Date.now() - state.at > REFRESH_MS) {
    state.loading = fetchPicks()
      .then(({ items, report }) => {
        report.filter((r) => !r.ok).forEach((r) => console.error(`❌ picks ${r.source}: ${r.error}`));
        // keep the old list if every source failed
        if (items.length || !state.items.length) state = { items, report, at: Date.now(), loading: null };
        else state = { ...state, at: Date.now() - REFRESH_MS + 5 * 60_000, loading: null };
      })
      .catch((err) => { console.error("❌ picks:", err.message); state = { ...state, loading: null }; });
  }
  if (!state.items.length && state.loading) await state.loading;
  describeInBackground(describe);
  return { updated: state.at ? new Date(state.at).toISOString() : null, items: applyDescriptions(state.items, described), describing: Boolean(describing) };
}

/**
 * Coffeed's "tip of the day": the best-ranked TIP published in the 48 hours before the edition's
 * cutoff, preferring one with a model description. Null when there is none (older editions included).
 */
export function tipOfDay(items, to) {
  const end = Date.parse(to);
  const inWindow = items.filter((p) => p.kind === "TIP" && Date.parse(p.publishedAt) < end && Date.parse(p.publishedAt) >= end - 2 * DAY);
  const pick = inWindow.find((p) => p.what) || inWindow[0];
  return pick ? { id: pick.id, title: pick.title, url: pick.url, source: pick.source, what: pick.what || pick.text, what_uk: pick.what_uk || null, what_es: pick.what_es || null, discussion: pick.discussion } : null;
}
