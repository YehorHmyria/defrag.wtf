/**
 * Company / technology pages and the ranking, built from the article window.
 * Pure: takes raw articles and the grouped events (api.js groupEvents).
 */
import { slugify } from "./slug.js";

const dayKey = (iso) => new Date(iso).toISOString().slice(0, 10);
const mostUsed = (counts) => [...counts.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0][0];
const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1);
const byRecent = (a, b) => new Date(b.last_seen) - new Date(a.last_seen) || b.max_impact - a.max_impact;

/** Every entity in the window: most used spelling and type, its events, peak impact, last mention. */
export function indexEntities(articles) {
  const map = new Map();
  for (const a of articles) {
    const eventId = a.event_id || a.id;
    for (const e of a.entities || []) {
      const slug = slugify(e.name);
      if (!slug) continue;
      let x = map.get(slug);
      if (!x) map.set(slug, (x = { slug, names: new Map(), types: new Map(), events: new Set(), impact: 0, last: a.published_at }));
      bump(x.names, e.name);
      bump(x.types, String(e.type || "TECH").toUpperCase());
      x.events.add(eventId);
      x.impact = Math.max(x.impact, a.impact_score || 0);
      if (a.published_at > x.last) x.last = a.published_at;
    }
  }
  return [...map.values()].map((x) => ({
    slug: x.slug, name: mostUsed(x.names), type: mostUsed(x.types), count: x.events.size,
    impact: x.impact, last_seen: x.last, eventIds: x.events,
  }));
}

/** Ranking for the companies index: most events first, then peak impact. */
export function rankEntities(articles, { limit = 100, type } = {}) {
  return indexEntities(articles)
    .filter((e) => !type || e.type === type)
    .sort((a, b) => b.count - a.count || b.impact - a.impact || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map(({ eventIds: _ids, ...e }, i) => ({ rank: i + 1, ...e }));
}

/**
 * One entity page: activity per day, focus areas (event types), related entities (sharing events)
 * and its events, newest first. Returns null when the entity is not in the window.
 */
export function entityPage(articles, events, slug, { days = 30, now = Date.now(), limit = 60 } = {}) {
  const ent = indexEntities(articles).find((e) => e.slug === slug);
  if (!ent) return null;
  const mine = events.filter((ev) => ent.eventIds.has(ev.id)).sort(byRecent);

  const activity = Array.from({ length: days }, (_, i) => ({ day: dayKey(now - (days - 1 - i) * 86400000), count: 0 }));
  const at = new Map(activity.map((a, i) => [a.day, i]));
  for (const ev of mine) {
    const i = at.get(dayKey(ev.first_seen));
    if (i !== undefined) activity[i].count++;
  }

  const types = new Map();
  mine.forEach((ev) => bump(types, ev.event_type || "OTHER"));

  const related = new Map();
  for (const a of articles) {
    const eventId = a.event_id || a.id;
    if (!ent.eventIds.has(eventId)) continue;
    for (const e of a.entities || []) {
      const s = slugify(e.name);
      if (!s || s === slug) continue;
      if (!related.has(s)) related.set(s, { slug: s, names: new Map(), events: new Set() });
      const r = related.get(s);
      bump(r.names, e.name);
      r.events.add(eventId);
    }
  }

  return {
    slug,
    name: ent.name,
    type: ent.type,
    count: ent.count,
    impact: ent.impact,
    first_seen: mine.reduce((m, ev) => (ev.first_seen < m ? ev.first_seen : m), mine[0]?.first_seen || ent.last_seen),
    last_seen: ent.last_seen,
    days,
    activity,
    types: [...types.entries()].sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count })),
    related: [...related.values()]
      .map((r) => ({ slug: r.slug, name: mostUsed(r.names), count: r.events.size }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 12),
    events: mine.slice(0, limit),
  };
}

/** Events that share entities with this one: most shared first, then impact. */
export function relatedEvents(events, event, limit = 6) {
  const own = new Set((event.entities || []).map(slugify));
  return events
    .filter((e) => e.id !== event.id)
    .map((e) => ({ e, shared: (e.entities || []).filter((n) => own.has(slugify(n))).length }))
    .filter((x) => x.shared > 0)
    .sort((a, b) => b.shared - a.shared || b.e.max_impact - a.e.max_impact)
    .slice(0, limit)
    .map((x) => x.e);
}
