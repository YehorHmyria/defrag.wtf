/**
 * Event map for the Graph page: the busiest entities become hubs and their events are the dots.
 * An event that mentions several hubs is linked to each of them, so shared stories sit between hubs.
 *
 * Pure: takes grouped events (api.js groupEvents) and the raw articles (only for entity types).
 */
export function buildEventMap(events, articles, { hubs = 18, perHub = 16 } = {}) {
  const typeOf = new Map();
  for (const a of articles) {
    for (const e of a.entities || []) {
      const k = String(e.name).toLowerCase();
      if (!typeOf.has(k)) typeOf.set(k, String(e.type || "TECH").toUpperCase());
    }
  }

  const byEntity = new Map();
  for (const ev of events) {
    for (const name of new Set((ev.entities || []).map(String))) {
      const k = name.toLowerCase();
      if (!byEntity.has(k)) byEntity.set(k, { id: k, name, type: typeOf.get(k) || "TECH", count: 0, impact: 0, events: [] });
      const h = byEntity.get(k);
      h.count++;
      h.impact = Math.max(h.impact, ev.max_impact);
      h.events.push(ev);
    }
  }

  const chosen = [...byEntity.values()]
    .sort((a, b) => b.count - a.count || b.impact - a.impact || a.id.localeCompare(b.id))
    .slice(0, hubs);
  const hubIds = new Set(chosen.map((h) => h.id));

  const byImpact = (a, b) => b.max_impact - a.max_impact || new Date(b.last_seen) - new Date(a.last_seen);
  const kept = new Map();
  for (const h of chosen) {
    for (const ev of [...h.events].sort(byImpact).slice(0, perHub)) {
      if (!kept.has(ev.id)) kept.set(ev.id, ev);
    }
  }

  const outEvents = [...kept.values()].sort(byImpact).map((ev) => ({
    ...ev,
    hubs: [...new Set((ev.entities || []).map((n) => String(n).toLowerCase()))].filter((k) => hubIds.has(k)),
  }));

  // hub-to-hub links: how many of the kept events two hubs share
  const pairs = new Map();
  for (const ev of outEvents) {
    const hs = [...ev.hubs].sort();
    for (let i = 0; i < hs.length; i++) {
      for (let j = i + 1; j < hs.length; j++) {
        const key = `${hs[i]}|${hs[j]}`;
        pairs.set(key, (pairs.get(key) || 0) + 1);
      }
    }
  }

  return {
    hubs: chosen.map(({ events: _events, ...h }) => h),
    events: outEvents,
    links: [...pairs.entries()].map(([key, weight]) => {
      const [source, target] = key.split("|");
      return { source, target, weight };
    }),
  };
}

// names that are also parts of many product names or plain headline words
const NOT_A_NAME = new Set(["Pro", "Max", "Plus", "Mini", "Air", "Ultra", "Lite", "Web", "App", "Agent", "Agents", "Internet"]);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Articles collected before names were extracted have no entities. Names known from the other articles
 * (seen at least `minCount` times) are looked up in their titles, so the map of the whole archive includes them.
 * Case matters: "Meta" and "Rust" are names, "meta" and "rust" are words.
 */
export function nameFromTitles(articles, { minCount = 3 } = {}) {
  const known = new Map(); // name -> { count, type }
  for (const a of articles) {
    for (const e of a.entities || []) {
      const name = String(e.name);
      if (name.length < 3 || NOT_A_NAME.has(name) || !/^[A-Z]|[a-z][A-Z]/.test(name)) continue;
      const k = known.get(name) || { count: 0, type: e.type };
      k.count++;
      known.set(name, k);
    }
  }
  const names = [...known].filter(([, k]) => k.count >= minCount).map(([name]) => name).sort((a, b) => b.length - a.length);
  if (!names.length) return articles;
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escapeRe).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return articles.map((a) => {
    if (a.entities?.length || !a.title) return a;
    const found = [...new Set(a.title.match(re) || [])];
    return found.length ? { ...a, entities: found.map((name) => ({ name, type: known.get(name).type })) } : a;
  });
}
