/**
 * PostHog reverse proxy: the browser sends analytics to /ingest on our own domain, so ad blockers
 * (common among our readers) don't drop it. Static files (the recorder, toolbar) come from the
 * assets host, everything else goes to the EU ingestion host.
 */
import express from "express";

const API_HOST = "https://eu.i.posthog.com";
const ASSETS_HOST = "https://eu-assets.i.posthog.com";
// hop-by-hop headers and ones fetch sets itself
const SKIP = new Set(["host", "connection", "content-length", "transfer-encoding", "cookie", "accept-encoding"]);

export function targetUrl(originalUrl) {
  const rest = originalUrl.replace(/^\/ingest/, "") || "/";
  return (rest.startsWith("/static/") ? ASSETS_HOST : API_HOST) + rest;
}

export function ingestProxy() {
  const router = express.Router();
  router.use("/ingest", express.raw({ type: () => true, limit: "20mb" }), async (req, res) => {
    try {
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (!SKIP.has(k) && typeof v === "string") headers[k] = v;
      headers["x-forwarded-for"] = req.ip; // keeps visitor country right instead of the server's
      const hasBody = !["GET", "HEAD"].includes(req.method) && Buffer.isBuffer(req.body) && req.body.length;
      const r = await fetch(targetUrl(req.originalUrl), {
        method: req.method,
        headers,
        body: hasBody ? req.body : undefined,
        redirect: "manual",
      });
      res.status(r.status);
      for (const k of ["content-type", "cache-control", "etag", "last-modified"]) {
        const v = r.headers.get(k);
        if (v) res.set(k, v);
      }
      res.send(Buffer.from(await r.arrayBuffer()));
    } catch (err) {
      console.error("❌ /ingest:", err.message);
      res.status(502).end();
    }
  });
  return router;
}
