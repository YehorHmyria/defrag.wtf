/**
 * Coffeed: the morning briefing. One edition per day covers the 24 hours before the cutoff
 * (04:00 UTC = 06:00 Kyiv in winter), so it stays the same all day, like a morning paper.
 * Pure functions: dates in, events out. No LLM calls (the Groq quota goes to ingestion).
 */
export const CUTOFF_HOUR_UTC = 4;
export const ARCHIVE_DAYS = 30;
const FIRST_EDITION = "2026-12-01"; // issue No. 1
const DAY = 86_400_000;

const MIN_IMPACT = 60; // a little below the feed's signal line (70): a briefing can carry a few smaller items
const LEAD_TOP = 5; // "worth knowing" after the lead
const STACK_MAX = 3;
const QUICK_MAX = 6;
const PER_ENTITY = 2; // at most this many items about the same main entity
const HOT = new Set(["SECURITY", "OUTAGE", "DEPRECATION"]);
const SOFT = new Set(["RUMOR", "OPINION", "TUTORIAL"]);

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** The newest edition that is already out at `now`. */
export function currentEditionDate(now = Date.now()) {
  const d = new Date(now);
  return d.getUTCHours() >= CUTOFF_HOUR_UTC ? ymd(now) : ymd(now - DAY);
}

/** [from, to) of an edition: the 24 hours before its cutoff. */
export function editionWindow(date) {
  const to = Date.parse(`${date}T00:00:00Z`) + CUTOFF_HOUR_UTC * 3_600_000;
  return { from: new Date(to - DAY).toISOString(), to: new Date(to).toISOString() };
}

/**
 * A requested date, checked: a valid YYYY-MM-DD from the archive (last ARCHIVE_DAYS editions up to the
 * current one). Returns the date, or null when it is out of range. No date = the current edition.
 */
export function resolveEditionDate(requested, now = Date.now()) {
  const current = currentEditionDate(now);
  if (!requested) return current;
  if (!isDate(requested)) return null;
  const oldest = ymd(Date.parse(`${current}T00:00:00Z`) - (ARCHIVE_DAYS - 1) * DAY);
  return requested <= current && requested >= oldest && requested >= FIRST_EDITION ? requested : null;
}

export function neighbours(date, now = Date.now()) {
  const t = Date.parse(`${date}T00:00:00Z`);
  const prev = resolveEditionDate(ymd(t - DAY), now);
  const next = resolveEditionDate(ymd(t + DAY), now);
  return { prev, next };
}

export const issueNumber = (date) => Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${FIRST_EDITION}T00:00:00Z`)) / DAY) + 1;

/** How much an event deserves a place in the briefing: impact, then coverage, credibility and type. */
export function briefingScore(e) {
  const coverage = Math.min(12, Math.log2(Math.max(1, e.article_count)) * 6);
  const cred = ((e.credibility?.score ?? 50) - 50) / 10;
  return e.max_impact + coverage + cred + (HOT.has(e.event_type) ? 4 : 0) - (SOFT.has(e.event_type) ? 12 : 0);
}

const words = (s) => String(s || "").split(/\s+/).filter(Boolean).length;

/**
 * Build one edition from the events of its window (api.js groupEvents, with `matched` filled in for
 * the reader's stack). Sections: the lead, "worth knowing", "for your stack", quick hits.
 */
export function buildEdition(events, { date, stackSet = false } = {}) {
  const ranked = events
    .filter((e) => e.max_impact >= MIN_IMPACT)
    .map((e) => ({ e, s: briefingScore(e) }))
    .sort((a, b) => b.s - a.s || b.e.article_count - a.e.article_count || String(a.e.id).localeCompare(String(b.e.id)))
    .map((x) => x.e);

  const used = new Set();
  const perEntity = new Map();
  const key = (e) => String(e.entities?.[0] || e.short_tag || e.id).toLowerCase();
  const take = (e) => {
    used.add(e.id);
    perEntity.set(key(e), (perEntity.get(key(e)) || 0) + 1);
    return e;
  };
  const fits = (e) => !used.has(e.id) && (perEntity.get(key(e)) || 0) < PER_ENTITY;

  const lead = ranked[0] ? take(ranked[0]) : null;
  const top = [];
  for (const e of ranked) if (top.length < LEAD_TOP && fits(e)) top.push(take(e));

  const stack = stackSet
    ? events
        .filter((e) => e.matched?.length && !used.has(e.id) && e.max_impact >= 40)
        .sort((a, b) => b.matched.length - a.matched.length || briefingScore(b) - briefingScore(a))
        .slice(0, STACK_MAX)
        .map(take)
    : [];

  const quick = ranked.filter((e) => !used.has(e.id)).slice(0, QUICK_MAX);

  const all = [lead, ...top, ...stack].filter(Boolean);
  const readWords = all.reduce((n, e) => n + words(e.title) + words(e.summary), 0) + quick.reduce((n, e) => n + words(e.title), 0);

  return {
    date,
    issue: issueNumber(date),
    ...editionWindow(date),
    stats: {
      articles: events.reduce((n, e) => n + e.article_count, 0),
      events: events.length,
      signal: events.filter((e) => e.max_impact >= 70).length,
      sources: new Set(events.flatMap((e) => e.articles.map((a) => a.source_name))).size,
    },
    readMinutes: Math.max(1, Math.round(readWords / 200)),
    lead,
    top,
    stack,
    quick,
  };
}
