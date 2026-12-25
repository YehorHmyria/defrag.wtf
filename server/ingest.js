/**
 * PostHog reverse proxy: the browser sends analytics to /ingest on our own domain, so ad blockers
 * (common among our readers) don't drop it. Static files (the recorder, toolbar) come from the
 * assets host, everything else goes to the EU ingestion host.
 */
import express from "express";
import { clientIp } from "./security.js";

const API_HOST = "https://eu.i.posthog.com";
const ASSETS_HOST = "https://eu-assets.i.posthog.com";
// hop-by-hop headers and ones fetch sets itself
const SKIP = new Set(["host", "connection", "content-length", "transfer-encoding", "cookie", "accept-encoding",
  "forwarded", "via", "cdn-loop", "true-client-ip", "x-real-ip"]);
// headers our own edge (Railway behind Cloudflare) adds: passing them on to PostHog's Cloudflare-hosted
// assets host makes it answer 403 "error 1000, DNS points to prohibited IP"
const EDGE = /^(cf-|x-forwarded-|x-railway-|x-envoy-)/;

/** Request headers to pass on: the browser's own, without edge/proxy headers. */
export function forwardHeaders(incoming, clientIp) {
  const headers = {};
  for (const [k, v] of Object.entries(incoming)) {
    if (typeof v === "string" && !SKIP.has(k) && !EDGE.test(k)) headers[k] = v;
  }
  if (clientIp) headers["x-forwarded-for"] = clientIp; // keeps visitor country right instead of the server's
  return headers;
}

export function targetUrl(originalUrl) {
  const rest = originalUrl.replace(/^\/ingest/, "") || "/";
  return (rest.startsWith("/static/") ? ASSETS_HOST : API_HOST) + rest;
}

export function ingestProxy() {
  const router = express.Router();
  router.use("/ingest", express.raw({ type: () => true, limit: "5mb" }), async (req, res) => {
    try {
      const url = targetUrl(req.originalUrl);
      // static files need no visitor IP; events do (country lookup)
      const headers = forwardHeaders(req.headers, url.startsWith(ASSETS_HOST) ? null : clientIp(req));
      const hasBody = !["GET", "HEAD"].includes(req.method) && Buffer.isBuffer(req.body) && req.body.length;
      const r = await fetch(url, {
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
