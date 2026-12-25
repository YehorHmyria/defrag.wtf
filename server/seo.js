/**
 * What search engines and AI crawlers read without running the app: the page text as plain HTML
 * (put inside #root; React replaces it when it starts), JSON-LD structured data, robots.txt and
 * llms.txt. Pure functions: server.js loads the data and passes it in.
 */
import { slugify } from "./slug.js";
import { describe } from "./meta.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const SECTIONS = [
  ["/", "Today"],
  ["/coffeed", "Coffeed"],
  ["/directory", "Directory"],
  ["/markets", "Markets"],
  ["/picks", "Picks"],
];

export const ABOUT =
  "Defrag is a tech news aggregator. Articles from 12 tech sources are merged into events, each with a short summary " +
  "in English, Ukrainian and Spanish and an impact score that is computed in code from extracted features, so every score can be explained.";

export const eventPath = (e) => `/event/${e.id}/${slugify(e.title)}`;
/** Languages with their own addresses: /uk, /es and /<lang>/event/... */
export const LANGS = ["uk", "es"];
/** Same event in another language; only for events that have a title and summary in it. */
export const eventPathIn = (lang, e) => `/${lang}${eventPath(e)}`;
export const hasLang = (e, lang) => Boolean(e[`title_${lang}`] && e[`summary_${lang}`]);
/** A language's home page is worth indexing once it has some news of its own. */
export const isHomeReady = (events, lang) => events.filter((e) => hasLang(e, lang)).length >= 5;

/**
 * Worth a place in search results: covered by at least two sources, or high impact. A short summary of a
 * minor story from one source adds nothing to the original, and thousands of those hurt the whole site.
 */
export const isIndexable = (e) => e.article_count >= 2 || e.max_impact >= 70;

const companyPath = (name) => `/company/${encodeURIComponent(slugify(name))}`;
const facts = (summary) => String(summary || "").split("\n").map((l) => l.replace(/^[•\-*]\s*/, "").trim()).filter(Boolean);
const when = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const text = d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  return `<time datetime="${esc(d.toISOString())}">${esc(text)} UTC</time>`;
};
const list = (items) => (items.length ? `<ul>${items.map((x) => `<li>${x}</li>`).join("")}</ul>` : "");
const link = (href, text) => `<a href="${esc(href)}">${esc(text)}</a>`;

/** Page frame: site navigation, then the page's own content. */
function frame(inner, lang = "en") {
  if (lang !== "en") return frameIn(lang, inner);
  const nav = SECTIONS.map(([href, name]) => link(href, name)).join(" · ");
  return `<div class="ssr"><nav aria-label="Sections"><strong>${link("/", "Defrag")}</strong> · ${nav}</nav><main>${inner}</main>` +
    `<footer><p>${esc(ABOUT)}</p><p>${link("/privacy", "Privacy")}</p></footer></div>`;
}

const sourcesUk = (n) => {
  const one = n % 10 === 1 && n % 100 !== 11, few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14);
  return `${n} ${one ? "джерело" : few ? "джерела" : "джерел"}`;
};

/** Everything the translated pages say, per language. */
export const PAGE_TEXT = {
  uk: {
    name: "Українською",
    about: "Defrag збирає новини технологій з 12 джерел, об'єднує статті про одну подію та рахує оцінку впливу за відкритою формулою.",
    sections: "Розділи", home: "Головне", heading: "Новини технологій українською", top: "Головні події",
    sources: "Джерела", related: "Схожі події", impact: "вплив", count: sourcesUk,
    title: "Новини технологій українською: головні події дня | Defrag",
    description: "Головні новини технологій українською: релізи, вразливості, збої та дослідження з 12 джерел, об'єднані в події з оцінкою впливу.",
    feedTitle: "Defrag: новини технологій українською", feedDescription: "Важливі події технологій з 12 джерел, українською.",
  },
  es: {
    name: "En español",
    about: "Defrag reúne noticias de tecnología de 12 fuentes, agrupa los artículos sobre un mismo evento y calcula su impacto con una fórmula abierta.",
    sections: "Secciones", home: "Inicio", heading: "Noticias de tecnología en español", top: "Eventos principales",
    sources: "Fuentes", related: "Eventos relacionados", impact: "impacto", count: (n) => `${n} ${n === 1 ? "fuente" : "fuentes"}`,
    title: "Noticias de tecnología en español: lo más importante del día | Defrag",
    description: "Las principales noticias de tecnología en español: lanzamientos, vulnerabilidades, caídas e investigación de 12 fuentes, agrupadas en eventos con su impacto.",
    feedTitle: "Defrag: noticias de tecnología en español", feedDescription: "Los eventos tecnológicos más importantes de 12 fuentes, en español.",
  },
};
const capital = (text) => text[0].toUpperCase() + text.slice(1);

function frameIn(lang, inner) {
  const t = PAGE_TEXT[lang];
  return `<div class="ssr" lang="${lang}"><nav aria-label="${t.sections}"><strong>${link(`/${lang}`, "Defrag")}</strong> · ${link(`/${lang}`, t.home)} · ${link("/", "English")}</nav><main>${inner}</main>` +
    `<footer><p>${esc(t.about)}</p></footer></div>`;
}

/** Event page in another language. */
export function eventBodyIn(lang, e, related = []) {
  const t = PAGE_TEXT[lang];
  const sources = (e.articles || []).filter((a) => a.url)
    .map((a) => `<a href="${esc(a.url)}" rel="nofollow noopener">${esc(a.title || a.url)}</a> (${esc(a.source_name || "")})`);
  const more = related.filter((r) => hasLang(r, lang));
  return frame(
    `<article><h1>${esc(e[`title_${lang}`])}</h1><p>${capital(t.impact)} ${e.max_impact}/100 · ${t.count(e.article_count)} · ${when(e.first_seen)}</p>` +
    list(facts(e[`summary_${lang}`]).map(esc)) +
    (sources.length ? `<h2>${t.sources}</h2>${list(sources)}` : "") +
    `<p>${link(eventPath(e), "Read in English")}</p>` +
    (more.length ? `<h2>${t.related}</h2>${list(more.map((r) => link(eventPathIn(lang, r), r[`title_${lang}`])))}` : "") + `</article>`,
    lang,
  );
}

export function homeBodyIn(lang, events) {
  const t = PAGE_TEXT[lang];
  return frame(
    `<h1>${t.heading}</h1><p>${esc(t.about)}</p><h2>${t.top}</h2>` +
    list(events.map((e) => `${link(eventPathIn(lang, e), e[`title_${lang}`])} <small>(${t.impact} ${e.max_impact}/100, ${t.count(e.article_count)})</small><br>${esc(describe(e[`summary_${lang}`], 300))}`)),
    lang,
  );
}

/** One event in a list: title link, type, impact and sources. */
function eventItem(e, { withSummary = false } = {}) {
  const meta = `${esc(e.event_type || e.short_tag || "")}, impact ${e.max_impact}/100, ${e.article_count} source${e.article_count === 1 ? "" : "s"}`;
  const text = withSummary && e.summary ? `<br>${esc(describe(e.summary, 300))}` : "";
  return `${link(eventPath(e), e.title)} <small>(${meta})</small>${text}`;
}

/** `pages`: slugs that have a company page (others are shown as plain text); null links every name. */
export function eventBody(e, related = [], pages = null) {
  const uk = e.title_uk || e.summary_uk
    ? `<section lang="uk"><h2>Українською</h2>${e.title_uk ? `<p><strong>${esc(e.title_uk)}</strong></p>` : ""}${list(facts(e.summary_uk).map(esc))}</section>`
    : "";
  const sources = (e.articles || []).filter((a) => a.url).map((a) =>
    `<a href="${esc(a.url)}" rel="nofollow noopener">${esc(a.title || a.url)}</a> (${esc(a.source_name || "")}${a.published_at ? `, ${when(a.published_at)}` : ""})`);
  return frame(
    `<article><h1>${esc(e.title)}</h1>` +
    `<p>${esc(e.event_type || e.short_tag || "")} · impact ${e.max_impact}/100 · ${e.article_count} source${e.article_count === 1 ? "" : "s"} · first seen ${when(e.first_seen)}</p>` +
    list(facts(e.summary).map(esc)) + uk +
    LANGS.filter((l) => hasLang(e, l)).map((l) => `<p>${link(eventPathIn(l, e), PAGE_TEXT[l].name)}</p>`).join("") +
    (sources.length ? `<h2>Sources</h2>${list(sources)}` : "") +
    (e.entities?.length ? `<h2>Mentioned</h2>${list(e.entities.map((n) => (!pages || pages.has(slugify(n)) ? link(companyPath(n), n) : esc(n))))}` : "") +
    (e.cve_ids?.length ? `<h2>CVE</h2>${list(e.cve_ids.map(esc))}` : "") +
    (related.length ? `<h2>Related events</h2>${list(related.map((r) => eventItem(r)))}` : "") +
    `</article>`,
  );
}

export function companyBody(p) {
  return frame(
    `<h1>${esc(p.name)} news</h1>` +
    `<p>${p.count} event${p.count === 1 ? "" : "s"} in the last ${p.days} days${p.types?.length ? `: ${esc(p.types.map((t) => `${t.type.toLowerCase()} ${t.count}`).join(", "))}` : ""}.</p>` +
    `<h2>Events</h2>${list((p.events || []).map((e) => `${when(e.first_seen)}: ${eventItem(e)}`))}` +
    (p.related?.length ? `<h2>Often mentioned together</h2>${list(p.related.map((r) => link(`/company/${encodeURIComponent(r.slug)}`, r.name)))}` : ""),
  );
}

export function editionBody(ed, title) {
  const big = [ed.lead, ...(ed.top || [])].filter(Boolean);
  return frame(
    `<article><h1>${esc(title)}</h1><p>${ed.stats?.events ?? 0} events from ${ed.stats?.sources ?? 0} sources. About ${ed.readMinutes} min to read.</p>` +
    big.map((e) => `<section><h2>${link(eventPath(e), e.title)}</h2>${list(facts(e.summary).map(esc))}</section>`).join("") +
    (ed.quick?.length ? `<h2>Quick hits</h2>${list(ed.quick.map((e) => eventItem(e)))}` : "") +
    (ed.tip ? `<h2>Tip of the day</h2><p><a href="${esc(ed.tip.url)}" rel="nofollow noopener">${esc(ed.tip.title)}</a> (${esc(ed.tip.source)})${ed.tip.what ? `: ${esc(ed.tip.what)}` : ""}</p>` : "") +
    `<p>${ed.prev ? link(`/coffeed/${ed.prev}`, "Previous edition") : ""}${ed.prev && ed.next ? " · " : ""}${ed.next ? link(`/coffeed/${ed.next}`, "Next edition") : ""}</p></article>`,
  );
}

export function homeBody(events, editions = []) {
  return frame(
    `<h1>Defrag: tech news merged into events, with explainable impact scores</h1><p>${esc(ABOUT)}</p>` +
    `<h2>Top events now</h2>${list(events.map((e) => eventItem(e, { withSummary: true })))}` +
    (editions.length ? `<h2>Coffeed, the morning briefing</h2>${list(editions.map((d) => link(`/coffeed/${d}`, `Coffeed, ${d}`)))}` : ""),
  );
}

export function directoryBody(entities) {
  return frame(
    `<h1>Directory: companies, products, technologies and people in tech news</h1>` +
    `<p>Ranked by how many news events mentioned them in the last 30 days.</p>` +
    list(entities.map((e) => `${link(`/company/${encodeURIComponent(e.slug)}`, e.name)} <small>(${esc(String(e.type || "").toLowerCase())}, ${e.count} event${e.count === 1 ? "" : "s"})</small>`)),
  );
}

export function picksBody(items) {
  return frame(
    `<h1>Picks: new developer tools, tips and updates</h1>` +
    list(items.map((p) => `<a href="${esc(p.url)}" rel="nofollow noopener">${esc(p.title)}</a> <small>(${esc(String(p.kind || "").toLowerCase())}, ${esc(p.source || "")})</small>${p.what || p.text ? `<br>${esc(describe(p.what || p.text, 240))}` : ""}`)),
  );
}

export function marketsBody(symbols) {
  const by = (kind) => Object.entries(symbols).filter(([, v]) => v.kind === kind).map(([s, v]) => `${esc(v.name)} (${esc(s)})`).join(", ");
  return frame(
    `<h1>Markets and the news</h1>` +
    `<p>Hourly prices next to the tech news that came out at the same time. For each event the page shows how much the price moved ` +
    `after the news compared with its usual move over the last 30 days, and for stocks how the Nasdaq-100 moved over the same hours. ` +
    `A move after a news story does not prove the story caused it. This is not investment advice.</p>` +
    `<h2>Crypto</h2><p>${by("crypto")}</p><h2>Tech stocks</h2><p>${by("stock")}</p><h2>Market baseline</h2><p>${by("index")}</p>`,
  );
}

export function textBody(heading, paragraphs) {
  return frame(`<h1>${esc(heading)}</h1>${paragraphs.map((p) => `<p>${esc(p)}</p>`).join("")}`);
}

// ---- JSON-LD ------------------------------------------------------------------------------

export function siteIds(site) {
  return {
    org: { "@type": "Organization", "@id": `${site}/#org`, name: "Defrag", url: `${site}/`, logo: { "@type": "ImageObject", url: `${site}/pwa-512x512.png`, width: 512, height: 512 } },
    website: { "@type": "WebSite", "@id": `${site}/#website`, name: "Defrag", url: `${site}/`, description: ABOUT, inLanguage: "en", publisher: { "@id": `${site}/#org` } },
  };
}

export function breadcrumbs(site, trail) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: trail.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${site}${path}` })),
  };
}

export function newsArticle(site, { url, headline, description, published, modified, about = [], sources = [], section }) {
  return {
    "@type": "NewsArticle",
    headline: headline.length > 110 ? `${headline.slice(0, 107)}…` : headline,
    description,
    url,
    mainEntityOfPage: url,
    datePublished: published,
    dateModified: modified || published,
    image: [`${site}/og.png`],
    inLanguage: "en",
    ...(section ? { articleSection: section } : {}),
    author: { "@id": `${site}/#org` },
    publisher: { "@id": `${site}/#org` },
    ...(about.length ? { about: about.map((name) => ({ "@type": "Thing", name })) } : {}),
    ...(sources.length ? { isBasedOn: sources } : {}),
  };
}

export function itemList(site, items) {
  return { "@type": "ItemList", itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, url: `${site}${path}` })) };
}

/** One <script type="application/ld+json"> with the site's ids and the page's own nodes. */
export function jsonLdScript(site, nodes) {
  const { org, website } = siteIds(site);
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": [org, website, ...nodes] });
  return `<script type="application/ld+json">${json.replace(/</g, "\\u003c")}</script>`;
}

// ---- RSS ------------------------------------------------------------------------------------

// characters XML 1.0 does not allow, even escaped
const xml = (s) => esc(String(s ?? "").replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, ""));

/** items: [{ title, path, date, html, categories }]. The link is the guid: slugs may change, so pass a stable `guid`. */
export function rssFeed(site, { title, description, path, self, lang = "en", items }) {
  const entry = (i) =>
    `<item><title>${xml(i.title)}</title><link>${xml(site + i.path)}</link><guid isPermaLink="false">${xml(i.guid || i.path)}</guid>` +
    `<pubDate>${new Date(i.date).toUTCString()}</pubDate><description>${xml(i.html)}</description>` +
    `${(i.categories || []).map((c) => `<category>${xml(c)}</category>`).join("")}</item>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>` +
    `<title>${xml(title)}</title><link>${xml(site + path)}</link><description>${xml(description)}</description><language>${lang}</language>` +
    `<atom:link href="${xml(site + self)}" rel="self" type="application/rss+xml"/>${items.map(entry).join("\n")}</channel></rss>\n`;
}

export function eventFeedItem(e, lang = "en") {
  const own = lang === "en";
  return {
    title: own ? e.title : e[`title_${lang}`],
    path: own ? eventPath(e) : eventPathIn(lang, e),
    guid: `${own ? "" : `${lang}:`}event:${e.id}`,
    date: e.first_seen,
    html: list(facts(own ? e.summary : e[`summary_${lang}`]).map(esc)) + `<p>${own ? "Impact" : capital(PAGE_TEXT[lang].impact)} ${e.max_impact}/100 · ${esc([...new Set((e.articles || []).map((a) => a.source_name))].join(", "))}</p>`,
    categories: [e.event_type, ...(e.entities || []).slice(0, 5)].filter(Boolean),
  };
}

// ---- robots.txt and llms.txt --------------------------------------------------------------

export const robotsTxt = (site, { closed = false } = {}) => closed ? "User-agent: *\nDisallow: /\n" : `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${site}/sitemap.xml\n`;

export function llmsTxt(site, { sources = [], editions = [], entities = [], events = [] } = {}) {
  const md = (s) => String(s).replace(/[[\]]/g, "");
  const lines = [
    "# Defrag",
    "",
    `> ${ABOUT}`,
    "",
    sources.length ? `Sources: ${sources.join(", ")}. New articles are fetched every few hours.` : "",
    "Impact scores (0 to 100) are computed in code from features a language model extracts from each article (event type, whether it is confirmed, " +
      "technical detail, audience size), plus CVE ids, version numbers and hype words in the title, so every score shows its parts. " +
      "Credibility depends on the trust of each source, how many sources report the event and whether a primary source (vendor or advisory) is among them.",
    "",
    "## Sections",
    "",
    `- [Today](${site}/): the top tech news events of the last two days, ranked by impact`,
    `- [Coffeed](${site}/coffeed): the morning briefing, one edition per day with an archive of 30 days`,
    `- [Directory](${site}/directory): companies, products, technologies and people ranked by how many events mention them`,
    `- [Markets](${site}/markets): crypto and tech stock prices next to the news, with the move compared to the usual one and to the Nasdaq-100`,
    `- [Picks](${site}/picks): new developer tools, tips and updates`,
    `- [Privacy](${site}/privacy): what is collected (cookie-free analytics) and how to switch it off`,
    "",
    `- [RSS](${site}/feed.xml): new high-impact events; Coffeed: ${site}/coffeed.xml; Ukrainian: ${site}/uk/feed.xml; Spanish: ${site}/es/feed.xml`,
    "",
    "Each event has its own page at /event/<id>/<slug> with the summary, the score, links to the original articles and related events. " +
      "Each company or technology has a page at /company/<slug>.",
    "",
  ];
  if (events.length) lines.push("## Top events now", "", ...events.map((e) => `- [${md(e.title)}](${site}${eventPath(e)}): ${md(describe(e.summary, 160))}`), "");
  if (editions.length) lines.push("## Latest Coffeed editions", "", ...editions.map((d) => `- [Coffeed, ${d}](${site}/coffeed/${d})`), "");
  if (entities.length) lines.push("## Most mentioned in the last 30 days", "", ...entities.map((e) => `- [${md(e.name)}](${site}/company/${encodeURIComponent(e.slug)}): ${e.count} events`), "");
  lines.push("## Optional", "", `- [Sitemap](${site}/sitemap.xml): every event, company and Coffeed page`, "");
  return lines.filter((l, i, a) => !(l === "" && a[i - 1] === "")).join("\n");
}
