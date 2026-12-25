import express from "express";
import cron from "node-cron";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "./server/config.js";
import { router, loadEvent, loadEntity, loadEntitySlugs, loadRelated, loadTopEvents, loadRecentEvents, loadTopEntities, loadPicks, sitemapData, loadEdition, loadIssueEvents, loadEventsByIds, editionDates, warmArchiveMap } from "./server/api.js";
import { runDefragProcess } from "./server/pipeline.js";
import { withMeta, describe } from "./server/meta.js";
import { slugify } from "./server/slug.js";
import { SOURCES } from "./server/sources.js";
import { SYMBOLS } from "./server/markets.js";
import {
  eventPath, eventPathIn, eventBody, eventBodyIn, homeBodyIn, LANGS, hasLang, isHomeReady, PAGE_TEXT, isIndexable, rssFeed, eventFeedItem, companyBody, editionBody, homeBody, directoryBody, picksBody, marketsBody, textBody,
  esc, jsonLdScript, breadcrumbs, newsArticle, itemList, robotsTxt, llmsTxt,
} from "./server/seo.js";
import { loadSamples } from "./server/staging.js";
import { supportReady } from "./client/src/lib/support.js";
import { ingestProxy } from "./server/ingest.js";
import { supabase } from "./server/db.js";
import { currentEditionDate } from "./server/coffeed.js";
import { accountsRouter } from "./server/accounts.js";
import { memoryStore, supabaseStore } from "./server/accountstore.js";
import { inSendingHours, renderCode, renderDigest, renderNothing, renderUnsubscribe, sendDigests } from "./server/digest.js";
import { createMailer } from "./server/mailer.js";
import { contentSecurityPolicy, inlineScriptHashes, securityHeaders } from "./server/security.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!config.isConfigured) {
  console.warn("⚠️  Missing required environment variables:", config.missing.join(", "));
  console.warn("⚠️  Server will start in degraded mode (health check only).");
} else if (!config.usingServiceKey) {
  console.warn("ℹ️  Using SUPABASE_ANON_KEY for writes. Set SUPABASE_SERVICE_KEY and enable RLS (see migration 002).");
}

const INDEX = path.join(__dirname, "client/dist/index.html");
const builtIndex = fs.existsSync(INDEX) ? fs.readFileSync(INDEX, "utf8") : "";

const SITE = (process.env.SITE_URL || (config.staging && process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "https://defrag.ink")).replace(/\/$/, "");

const app = express();
app.disable("x-powered-by");
// Railway replaces X-Forwarded-For with "who connected, its own edge", so req.ip must be the address before the
// last one (Cloudflare, or a direct caller). The visitor's own address: security.js clientIp()
app.set("trust proxy", 2);
app.use(securityHeaders(contentSecurityPolicy(inlineScriptHashes(builtIndex))));
// one address for the site: www and the old domain move to SITE_URL (once they point to this service)
const MOVED_HOSTS = new Set(["www.defrag.ink", "defrag.wtf", "www.defrag.wtf"]);
app.use((req, res, next) => (MOVED_HOSTS.has(req.hostname) && req.path !== "/health" ? res.redirect(301, SITE + req.originalUrl) : next()));
if (config.staging) {
  app.use((req, res, next) => { res.set("X-Robots-Tag", "noindex, nofollow"); next(); });
  app.use("/ingest", (req, res) => res.status(204).end()); // no test visits in PostHog
}
app.use(ingestProxy()); // before cors/json: PostHog analytics, passed through untouched
app.use("/api", cors()); // the news API is public and read-only

// ---- accounts and the newsletter -------------------------------------------------------------
const accountsMode = config.isConfigured ? config.accounts : null;
const accounts = accountsMode === "live" ? supabaseStore(supabase, config.staging ? "defrag_staging" : "defrag") : memoryStore();
const sendMail = accountsMode === "live" ? createMailer({ apiKey: config.resendKey, from: config.mailFrom }) : null;
app.use(accountsRouter({
  mode: accountsMode,
  store: accounts,
  site: SITE,
  savedEvents: loadEventsByIds,
  sendCode: ({ email, code, lang }) => sendMail({ to: email, ...renderCode(code, lang) }),
  preview: async (user, kind) => {
    const mail = renderDigest(await loadIssueEvents(kind, user.stack), user, { kind, key: `${kind[0]}-${currentEditionDate()}`, site: SITE });
    return mail ? mail.html : renderNothing(user.lang);
  },
}));
const unsubscribePage = (handler) => async (req, res) => {
  const lang = String(req.query.l || "en");
  const token = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(req.query.t)) ? String(req.query.t).toLowerCase() : null;
  res.set("Cache-Control", "no-store").type("html");
  try {
    if (!accountsMode || !token) return res.status(404).send(renderUnsubscribe(lang, "bad"));
    res.send(await handler(token, lang));
  } catch (err) {
    console.error("❌ unsubscribe:", err.message);
    res.status(500).send(renderUnsubscribe(lang, "error"));
  }
};
app.get("/unsubscribe", unsubscribePage(async (t, l) => renderUnsubscribe(l, "ask", `/unsubscribe?t=${t}&l=${encodeURIComponent(l)}`)));
// the button on that page, and the one-click button of mail programs (RFC 8058)
app.post("/unsubscribe", unsubscribePage(async (t, l) => renderUnsubscribe(l, (await accounts.unsubscribe(t)) ? "done" : "bad")));

app.use(router);

// ---- page URLs: the app renders them; the server fills in the head tags and the page text -------
const OG_IMAGE = `${SITE}/og.png`;
app.get("/robots.txt", (req, res) => res.type("text/plain").set("Cache-Control", "public, max-age=3600").send(robotsTxt(SITE, { closed: config.staging })));
app.get("/index.html", (req, res) => res.redirect(301, "/"));
app.use(express.static(path.join(__dirname, "client/dist"), {
  index: false,
  setHeaders(res, file) {
    // hashed names never change; the service worker and manifest must always be checked for a new version
    if (file.includes(`${path.sep}assets${path.sep}`)) res.set("Cache-Control", "public, max-age=31536000, immutable");
    else if (/(sw\.js|\.webmanifest)$/.test(file)) res.set("Cache-Control", "no-cache");
  },
}));

const STAGING_BADGE = '<div style="position:fixed;left:8px;top:64px;z-index:60;padding:2px 8px;background:#b91c1c;color:#fff;font:600 11px/1.6 monospace;pointer-events:none">STAGING</div>';
let template = null;
function sendIndex(res, meta, status = 200) {
  res.status(status);
  try {
    template ??= fs.readFileSync(INDEX, "utf8");
    const html = meta ? withMeta(template, meta) : template;
    res.type("html").send(config.staging ? html.replace("</body>", `${STAGING_BADGE}</body>`) : html);
  } catch {
    res.sendFile(INDEX);
  }
}

/** A promise's value, or `fallback` when it fails or takes longer than `ms` (optional page parts). */
const soft = (promise, ms, fallback) =>
  Promise.race([Promise.resolve(promise).catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), ms).unref())]);

const notFound = () => ({
  title: "Page not found | Defrag",
  robots: "noindex",
  body: textBody("Page not found", ["This page does not exist, or the event is older than the 30 days Defrag keeps."]),
});

/**
 * A page route: `load` returns its meta (title, description, url, jsonLd, body...), null when the page
 * does not exist (404), or { redirect } to move to the canonical URL. When the data cannot be loaded
 * the app still opens, only without the server-side tags.
 */
const page = (load) => async (req, res) => {
  if (!config.isConfigured) return sendIndex(res, null);
  let meta;
  try {
    meta = await load(req);
  } catch (err) {
    console.error(`❌ page ${req.path}:`, err.message);
    return sendIndex(res, null);
  }
  if (!meta) return sendIndex(res, notFound(), 404);
  if (meta.redirect) {
    const q = req.originalUrl.indexOf("?");
    return res.redirect(meta.temporary ? 302 : 301, meta.redirect + (q >= 0 ? req.originalUrl.slice(q) : ""));
  }
  sendIndex(res, { image: OG_IMAGE, ...meta });
};
const decodeSafe = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const crumbs = (...trail) => breadcrumbs(SITE, [["Defrag", "/"], ...trail]);

app.get("/", page(async () => {
  const [top, editions] = [await soft(loadTopEvents(60), 4000, []), editionDates().slice(0, 7)];
  const events = top.slice(0, 30);
  return {
    title: "Defrag: tech news merged into events, with explainable impact scores",
    description: "Tech news from 12 sources merged into events, with summaries in English, Ukrainian and Spanish and impact scores computed in code. Morning briefing, markets and a directory of companies.",
    url: `${SITE}/`,
    alternates: homeAlternates(top),
    jsonLd: jsonLdScript(SITE, [itemList(SITE, events.map((e) => [e.title, eventPath(e)]))]),
    body: homeBody(events, editions),
  };
}));

app.get(["/event/:id", "/event/:id/:slug"], page(async (req) => {
  const ev = await loadEvent(req.params.id);
  if (!ev) return null;
  const path_ = eventPath(ev);
  // old or missing slug (titles can change when articles join the event): move to the canonical URL
  if (req.params.id !== ev.id || (req.params.slug ?? "") !== decodeSafe(slugify(ev.title))) return { redirect: path_ };
  const [related, pages] = await Promise.all([soft(loadRelated(ev), 3000, []), soft(loadEntitySlugs(), 3000, null)]);
  const description = describe(ev.summary) || `${ev.article_count} sources, impact ${ev.max_impact}/100.`;
  const url = `${SITE}${path_}`;
  return {
    title: `${ev.title} | Defrag`,
    description,
    url,
    ...(isIndexable(ev) ? {} : { robots: "noindex, follow" }),
    alternates: alternates(ev),
    type: "article",
    jsonLd: jsonLdScript(SITE, [
      newsArticle(SITE, {
        url, headline: ev.title, description, published: ev.first_seen, modified: ev.last_seen, section: ev.event_type,
        about: ev.entities || [], sources: (ev.articles || []).map((a) => a.url).filter(Boolean),
      }),
      crumbs([ev.title, path_]),
    ]),
    body: eventBody(ev, related, pages),
  };
}));

// ---- Ukrainian and Spanish pages: the same events, for readers and search in those languages ------
function alternates(ev) {
  const langs = isIndexable(ev) ? LANGS.filter((l) => hasLang(ev, l)) : [];
  if (!langs.length) return {};
  const en = `${SITE}${eventPath(ev)}`;
  return { en, ...Object.fromEntries(langs.map((l) => [l, `${SITE}${eventPathIn(l, ev)}`])), "x-default": en };
}
function homeAlternates(events) {
  const langs = LANGS.filter((l) => isHomeReady(events, l));
  return langs.length ? { en: `${SITE}/`, ...Object.fromEntries(langs.map((l) => [l, `${SITE}/${l}`])), "x-default": `${SITE}/` } : {};
}

for (const lang of LANGS) {
  const text = PAGE_TEXT[lang];

  app.get(`/${lang}`, page(async () => {
    const top = await soft(loadTopEvents(60), 4000, []);
    const events = top.filter((e) => hasLang(e, lang)).slice(0, 30);
    return {
      title: text.title,
      description: text.description,
      url: `${SITE}/${lang}`,
      lang,
      ...(isHomeReady(top, lang) ? { alternates: homeAlternates(top) } : { robots: "noindex, follow" }),
      jsonLd: jsonLdScript(SITE, [itemList(SITE, events.map((e) => [e[`title_${lang}`], eventPathIn(lang, e)]))]),
      body: homeBodyIn(lang, events),
    };
  }));

  app.get([`/${lang}/event/:id`, `/${lang}/event/:id/:slug`], page(async (req) => {
    const ev = await loadEvent(req.params.id);
    if (!ev) return null;
    if (!hasLang(ev, lang)) return { redirect: eventPath(ev), temporary: true };
    const path_ = eventPathIn(lang, ev);
    if (req.params.id !== ev.id || (req.params.slug ?? "") !== decodeSafe(slugify(ev.title))) return { redirect: path_ };
    const related = await soft(loadRelated(ev), 3000, []);
    const headline = ev[`title_${lang}`];
    const description = describe(ev[`summary_${lang}`]);
    const url = `${SITE}${path_}`;
    return {
      title: `${headline} | Defrag`,
      description,
      url,
      lang,
      type: "article",
      ...(isIndexable(ev) ? {} : { robots: "noindex, follow" }),
      alternates: alternates(ev),
      jsonLd: jsonLdScript(SITE, [{
        ...newsArticle(SITE, {
          url, headline, description, published: ev.first_seen, modified: ev.last_seen, section: ev.event_type,
          about: ev.entities || [], sources: (ev.articles || []).map((a) => a.url).filter(Boolean),
        }),
        inLanguage: lang,
      }]),
      body: eventBodyIn(lang, ev, related),
    };
  }));
}

// ---- RSS ---------------------------------------------------------------------------------------
const feed = (build) => async (req, res) => {
  if (!config.isConfigured) return res.status(503).type("text/plain").send("Service not configured");
  try {
    const xml = await build();
    res.type("application/rss+xml").set("Cache-Control", "public, max-age=900").send(xml);
  } catch (err) {
    console.error(`❌ ${req.path}:`, err.message);
    res.status(500).type("text/plain").send("Feed unavailable");
  }
};

app.get("/feed.xml", feed(async () => rssFeed(SITE, {
  title: "Defrag: tech news, untangled", description: "High-impact tech news events, merged from 12 sources.",
  path: "/", self: "/feed.xml", items: (await loadRecentEvents()).map((e) => eventFeedItem(e)),
})));
for (const lang of LANGS) {
  const { feedTitle: title, feedDescription: description } = PAGE_TEXT[lang];
  app.get(`/${lang}/feed.xml`, feed(async () => rssFeed(SITE, {
    title, description, path: `/${lang}`, self: `/${lang}/feed.xml`, lang,
    items: (await loadRecentEvents()).filter((e) => hasLang(e, lang)).map((e) => eventFeedItem(e, lang)),
  })));
}
app.get("/coffeed.xml", feed(async () => {
  const editions = (await Promise.all(editionDates().slice(0, 10).map((d) => soft(loadEdition(d), 8000, null)))).filter(Boolean);
  return rssFeed(SITE, {
    title: "Coffeed by Defrag: the morning tech briefing", description: "One short tech briefing every morning.",
    path: "/coffeed", self: "/coffeed.xml",
    items: editions.map((ed) => ({
      title: `Coffeed No. ${ed.issue}, ${longDate(ed.date)}`, path: `/coffeed/${ed.date}`, guid: `coffeed:${ed.date}`, date: ed.to,
      html: [ed.lead, ...(ed.top || [])].filter(Boolean)
        .map((e) => `<h3><a href="${SITE}${eventPath(e)}">${esc(e.title)}</a></h3><p>${esc(describe(e.summary, 300))}</p>`).join(""),
    })),
  });
}));
app.get(["/rss", "/rss.xml", "/feed"], (req, res) => res.redirect(301, "/feed.xml"));

app.get("/company/:slug", page(async (req) => {
  const p = await loadEntity(req.params.slug);
  if (!p) {
    // a name instead of a slug ("/company/Next.js"): move to the slug's page when it exists
    const slug = slugify(req.params.slug);
    return slug && slug !== req.params.slug && (await loadEntity(slug)) ? { redirect: `/company/${encodeURIComponent(slug)}` } : null;
  }
  const url = `${SITE}/company/${encodeURIComponent(p.slug)}`;
  const title = `${p.name} news: ${p.count} event${p.count === 1 ? "" : "s"} in ${p.days} days | Defrag`;
  return {
    title,
    description: `Latest ${p.name} news from 12 tech sources, merged into events with explainable impact scores` +
      (p.types.length ? `: ${p.types.slice(0, 3).map((t) => t.type.toLowerCase()).join(", ")}.` : "."),
    url,
    jsonLd: jsonLdScript(SITE, [
      { "@type": "CollectionPage", name: title, url, about: { "@type": "Thing", name: p.name }, mainEntity: itemList(SITE, p.events.slice(0, 20).map((e) => [e.title, eventPath(e)])) },
      crumbs(["Directory", "/directory"], [p.name, `/company/${encodeURIComponent(p.slug)}`]),
    ]),
    body: companyBody(p),
  };
}));

const longDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
app.get(["/coffeed", "/coffeed/:date"], page(async (req) => {
  const ed = await loadEdition(req.params.date);
  if (!ed) return null;
  const items = [ed.lead, ...ed.top].filter(Boolean);
  const heading = `Coffeed No. ${ed.issue}, ${longDate(ed.date)}: the morning tech briefing`;
  const description = items.length
    ? `${items[0].title}${items.length > 1 ? `, and ${items.length - 1 + ed.quick.length} more stories` : ""}. ${ed.readMinutes} min with your coffee.`
    : "The morning tech briefing: what happened overnight, in a few minutes.";
  const path_ = req.params.date ? `/coffeed/${ed.date}` : "/coffeed";
  return {
    title: `${heading} | Defrag`,
    description,
    url: `${SITE}${path_}`,
    type: "article",
    jsonLd: jsonLdScript(SITE, [
      newsArticle(SITE, {
        url: `${SITE}/coffeed/${ed.date}`, headline: heading, description, published: ed.to, section: "Briefing",
        sources: items.map((e) => `${SITE}${eventPath(e)}`),
      }),
      crumbs(["Coffeed", "/coffeed"], ...(req.params.date ? [[`No. ${ed.issue}`, path_]] : [])),
    ]),
    body: editionBody(ed, heading),
  };
}));

app.get("/picks", page(async () => {
  const { items } = await soft(loadPicks(), 3000, { items: [] });
  return {
    title: "Picks: new developer tools, tips and updates this week | Defrag",
    description: "New tools, practical tips and new features in tools developers use, picked from Show HN, Console.dev, Simon Willison, Lobsters, dev.to, Hugging Face and the GitHub Changelog.",
    url: `${SITE}/picks`,
    jsonLd: jsonLdScript(SITE, [crumbs(["Picks", "/picks"])]),
    body: picksBody(items.slice(0, 40)),
  };
}));
app.get("/markets", page(async () => ({
  title: "Markets and the news: how crypto and tech stocks moved after tech news | Defrag",
  description: "Bitcoin, Ethereum and other coins, Nvidia, Apple, Microsoft and other tech stocks next to the news that came out at the same time, and how much each move was beyond the usual.",
  url: `${SITE}/markets`,
  jsonLd: jsonLdScript(SITE, [crumbs(["Markets", "/markets"])]),
  body: marketsBody(SYMBOLS),
})));
app.get("/account", page(async () => ({
  title: "Your account | Defrag",
  description: "Choose your topics and get the tech news about them by email.",
  url: `${SITE}/account`,
  robots: "noindex",
  body: textBody("Your account", ["Sign in with your email, choose your topics, and get the tech news about them every morning or once a week."]),
})));
app.get("/privacy", page(async () => ({
  title: "Privacy | Defrag",
  description: "What Defrag collects (EU-hosted usage analytics, optional accounts, no ads) and how to switch it off.",
  url: `${SITE}/privacy`,
  body: textBody("Privacy", [
    "Defrag counts visits with EU-hosted usage analytics. It shows no ads.",
    "An account is optional. It keeps your email, topics, saved news and newsletter choice, and uses one sign-in cookie. You can delete it at any time.",
    "You can switch the analytics off on this page; the choice is kept in your browser.",
  ]),
})));
app.get("/support", page(async () => ({
  title: "Support Defrag | Say thanks",
  description: "Defrag is a free tech news hub without ads, made by one person. Ways to say thanks and to help.",
  url: `${SITE}/support`,
  robots: supportReady ? undefined : "noindex",
  body: textBody("Say thanks", ["Defrag is free, has no ads and is made by one person. If it saves you time, you can help keep it running.", "30% of every tip goes to help the Armed Forces of Ukraine."]),
})));
app.get("/companies", (req, res) => res.redirect(301, "/directory"));
app.get("/directory", page(async () => {
  const entities = await soft(loadTopEntities(100), 4000, []);
  const title = "Directory: companies, products, technologies and people in tech news | Defrag";
  return {
    title,
    description: "Companies, products, technologies and people ranked by how many tech news events mention them, with their latest news.",
    url: `${SITE}/directory`,
    jsonLd: jsonLdScript(SITE, [
      { "@type": "CollectionPage", name: title, url: `${SITE}/directory`, mainEntity: itemList(SITE, entities.slice(0, 50).map((e) => [e.name, `/company/${encodeURIComponent(e.slug)}`])) },
      crumbs(["Directory", "/directory"]),
    ]),
    body: directoryBody(entities),
  };
}));

app.get("/llms.txt", async (req, res) => {
  const [events, entities] = config.isConfigured
    ? await Promise.all([soft(loadTopEvents(15), 4000, []), soft(loadTopEntities(30), 4000, [])])
    : [[], []];
  res.type("text/plain").set("Cache-Control", "public, max-age=1800")
    .send(llmsTxt(SITE, { sources: SOURCES.map((s) => s.name), editions: editionDates().slice(0, 7), entities, events }));
});

app.get("/sitemap.xml", async (req, res) => {
  if (!config.isConfigured) return res.status(503).type("text/plain").send("Service not configured");
  try {
    const { events, entities } = await sitemapData();
    const url = (loc, lastmod, freq) =>
      `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ""}<changefreq>${freq}</changefreq></url>`;
    const urls = [
      url(`${SITE}/`, null, "hourly"),
      url(`${SITE}/directory`, null, "daily"),
      ...LANGS.filter((l) => events.filter((e) => e.langs.includes(l)).length >= 5).map((l) => url(`${SITE}/${l}`, null, "hourly")),
      url(`${SITE}/privacy`, null, "yearly"),
      ...(supportReady ? [url(`${SITE}/support`, null, "yearly")] : []),
      url(`${SITE}/coffeed`, null, "daily"),
      url(`${SITE}/markets`, null, "hourly"),
      url(`${SITE}/picks`, null, "hourly"),
      ...editionDates().map((d) => url(`${SITE}/coffeed/${d}`, `${d}T04:00:00Z`, "yearly")),
      ...entities.map((e) => url(`${SITE}/company/${encodeURIComponent(e.slug)}`, e.last_seen, "daily")),
      ...events.map((e) => url(`${SITE}/event/${e.id}/${slugify(e.title)}`, e.last_seen, "weekly")),
      ...events.flatMap((e) => e.langs.map((l) => url(`${SITE}${eventPathIn(l, e)}`, e.last_seen, "weekly"))),
    ];
    res.type("application/xml").set("Cache-Control", "public, max-age=600")
      .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`);
  } catch (err) {
    console.error("❌ sitemap:", err.message);
    res.status(500).type("text/plain").send("Sitemap unavailable");
  }
});

app.get("*", (req, res) => sendIndex(res, notFound(), 404));

if (config.isConfigured && !config.staging) {
  cron.schedule(config.ingestCron, () => {
    console.log("⏰ Cron: starting scheduled ingestion");
    runDefragProcess().catch((err) => console.error("❌ Scheduled ingestion error:", err));
  }, { timezone: "UTC" });
}

// The newsletter: hourly in the sending hours, so an issue missed by a restart or an error still goes out.
// Resend's free plan allows 100 emails a day: 60 for the newsletter, 40 for sign-in codes (accounts.js).
const DIGESTS_PER_DAY = 60;
let digestDay = { date: null, used: 0 };
let digestRunning = false;
async function runDigests() {
  if (digestRunning || !inSendingHours()) return;
  digestRunning = true;
  try {
    const date = currentEditionDate();
    if (digestDay.date !== date) digestDay = { date, used: 0 };
    const report = await sendDigests({
      store: accounts, send: sendMail, site: SITE, max: DIGESTS_PER_DAY - digestDay.used,
      eventsFor: (user, kind) => loadIssueEvents(kind, user.stack),
    });
    digestDay.used += report.sent + report.failed;
    if (report.sent || report.failed) console.log(`📬 Newsletter ${date}: ${JSON.stringify(report)}`);
  } finally {
    digestRunning = false;
  }
}
if (accountsMode === "live" && !config.staging) {
  cron.schedule("15 4-11 * * *", () => runDigests().catch((err) => console.error("❌ Newsletter:", err.message)), { timezone: "UTC" });
}

const server = app.listen(config.port, () => {
  console.log(`\n🚀 Defrag.WTF backend on :${config.port}`);
  console.log(config.staging ? "🧪 Staging: no ingestion, no analytics, closed to search engines" : `⏰ Ingestion schedule: ${config.ingestCron} (UTC)`);
  console.log(`👤 Accounts: ${accountsMode || "off (needs RESEND_API_KEY, MAIL_FROM and SUPABASE_SERVICE_KEY)"}`);
  if (accountsMode === "live") accounts.ready().catch((err) => console.error("❌ Accounts tables are not ready, run migration 003:", err.message));
  if (config.isConfigured) warmArchiveMap().catch((err) => console.error("❌ Archive map:", err.message));
  if (config.staging && config.isConfigured) loadSamples().catch((err) => console.error("❌ Staging samples:", err.message));
  console.log(`🔧 Manual: POST /api/defrag/run  (header x-defrag-secret)\n`);
});

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    console.log(`\n⚠️  ${sig} received, shutting down...`);
    server.close(() => process.exit(0));
  });
}
