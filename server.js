import express from "express";
import cron from "node-cron";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "./server/config.js";
import { router, loadEvent, loadEntity, sitemapData } from "./server/api.js";
import { runDefragProcess } from "./server/pipeline.js";
import { withMeta, describe } from "./server/meta.js";
import { slugify } from "./server/slug.js";
import { ingestProxy } from "./server/ingest.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!config.isConfigured) {
  console.warn("⚠️  Missing required environment variables:", config.missing.join(", "));
  console.warn("⚠️  Server will start in degraded mode (health check only).");
} else if (!config.usingServiceKey) {
  console.warn("ℹ️  Using SUPABASE_ANON_KEY for writes. Set SUPABASE_SERVICE_KEY and enable RLS (see migration 002).");
}

const app = express();
app.set("trust proxy", 1); // Railway / reverse proxies: correct client IP for rate limiting
app.use(ingestProxy()); // before cors/json: PostHog analytics, passed through untouched
app.use(cors());
app.use(router);

app.use(express.static(path.join(__dirname, "client/dist")));

// ---- page URLs: the app renders them; the server only fills in title and preview tags ----------
const INDEX = path.join(__dirname, "client/dist/index.html");
const SITE = (process.env.SITE_URL || "https://defrag.wtf").replace(/\/$/, "");
let template = null;
function sendIndex(res, meta) {
  try {
    template ??= fs.readFileSync(INDEX, "utf8");
    res.type("html").send(meta ? withMeta(template, meta) : template);
  } catch {
    res.sendFile(INDEX);
  }
}
const safely = (load) => async (req, res) => {
  let meta = null;
  try { if (config.isConfigured) meta = await load(req); } catch { /* the page still loads, just without preview tags */ }
  sendIndex(res, meta);
};

app.get(["/event/:id", "/event/:id/:slug"], safely(async (req) => {
  const ev = await loadEvent(req.params.id);
  return ev && {
    title: `${ev.title} | Defrag`,
    description: describe(ev.summary) || `${ev.article_count} sources, impact ${ev.max_impact}/100.`,
    url: `${SITE}/event/${ev.id}/${slugify(ev.title)}`,
    type: "article",
  };
}));
app.get("/company/:slug", safely(async (req) => {
  const page = await loadEntity(req.params.slug);
  return page && {
    title: `${page.name} news: ${page.count} event${page.count === 1 ? "" : "s"} in ${page.days} days | Defrag`,
    description: `Latest ${page.name} news from 12 tech sources, merged into events with explainable impact scores` +
      (page.types.length ? `: ${page.types.slice(0, 3).map((t) => t.type.toLowerCase()).join(", ")}.` : "."),
    url: `${SITE}/company/${page.slug}`,
  };
}));
app.get("/privacy", safely(async () => ({
  title: "Privacy | Defrag",
  description: "What Defrag collects (EU-hosted usage analytics, no cookies, no ads) and how to switch it off.",
  url: `${SITE}/privacy`,
})));
app.get("/companies", safely(async () => ({
  title: "Companies and technologies in tech news | Defrag",
  description: "Companies and technologies ranked by how many tech news events mention them, with their latest news.",
  url: `${SITE}/companies`,
})));

app.get("/sitemap.xml", async (req, res) => {
  if (!config.isConfigured) return res.status(503).type("text/plain").send("Service not configured");
  try {
    const { events, entities } = await sitemapData();
    const url = (loc, lastmod, freq) =>
      `<url><loc>${loc}</loc>${lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : ""}<changefreq>${freq}</changefreq></url>`;
    const urls = [
      url(`${SITE}/`, null, "hourly"),
      url(`${SITE}/companies`, null, "daily"),
      url(`${SITE}/privacy`, null, "yearly"),
      ...entities.map((e) => url(`${SITE}/company/${encodeURIComponent(e.slug)}`, e.last_seen, "daily")),
      ...events.map((e) => url(`${SITE}/event/${e.id}/${slugify(e.title)}`, e.last_seen, "weekly")),
    ];
    res.type("application/xml").set("Cache-Control", "public, max-age=600")
      .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`);
  } catch (err) {
    console.error("❌ sitemap:", err.message);
    res.status(500).type("text/plain").send("Sitemap unavailable");
  }
});

app.get("*", (req, res) => sendIndex(res, null));

if (config.isConfigured) {
  cron.schedule(config.ingestCron, () => {
    console.log("⏰ Cron: starting scheduled ingestion");
    runDefragProcess().catch((err) => console.error("❌ Scheduled ingestion error:", err));
  }, { timezone: "UTC" });
}

const server = app.listen(config.port, () => {
  console.log(`\n🚀 Defrag.WTF backend on :${config.port}`);
  console.log(`⏰ Ingestion schedule: ${config.ingestCron} (UTC)`);
  console.log(`🔧 Manual: POST /api/defrag/run  (header x-defrag-secret)\n`);
});

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    console.log(`\n⚠️  ${sig} received, shutting down...`);
    server.close(() => process.exit(0));
  });
}
