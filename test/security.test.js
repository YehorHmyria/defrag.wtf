import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { createHash } from "node:crypto";
import express from "express";
import {
  clientIp, clientKey, hopShape, createRateLimit, inlineScriptHashes, contentSecurityPolicy, isPrivateAddress, assertPublicUrl, publicLookup,
} from "../server/security.js";
import { scrapeArticleContent } from "../server/scrape.js";
import { config, isStaging } from "../server/config.js";
import { robotsTxt } from "../server/seo.js";

const req = (ip, cf) => ({ ip, headers: cf ? { "cf-connecting-ip": cf } : {} });

test("visitor IP: taken from Cloudflare only when the request came through Cloudflare", () => {
  assert.equal(clientIp(req("188.114.97.9", "198.51.100.7")), "198.51.100.7");
  assert.equal(clientIp(req("::ffff:172.68.1.1", "198.51.100.7")), "198.51.100.7");
  assert.equal(clientIp(req("203.0.113.5", "198.51.100.7")), "203.0.113.5", "header sent straight to Railway is ignored");
  assert.equal(clientIp(req("188.114.97.9", "junk")), "188.114.97.9");
  assert.equal(clientIp(req("188.114.97.9")), "188.114.97.9");
});

test("rate limit key: an IPv6 /64 is one visitor", () => {
  const key = (ip) => clientKey(req("2606:4700::1", ip));
  assert.equal(key("2001:db8:1:2::5"), key("2001:db8:1:2:aaaa:bbbb:cccc:dddd"));
  assert.notEqual(key("2001:db8:1:2::5"), key("2001:db8:1:3::5"));
  assert.equal(key("198.51.100.7"), "198.51.100.7");
});

test("rate limit: max per window, separate keys, idle keys forgotten", () => {
  let t = 0;
  const r = createRateLimit({ max: 2, windowMs: 1000, now: () => t, maxKeys: 3 });
  assert.deepEqual([r.hit("a"), r.hit("a"), r.hit("a"), r.hit("b")], [true, true, false, true]);
  t = 1001;
  assert.equal(r.hit("a"), true);
  ["c", "d", "e"].forEach((k) => r.hit(k));
  t = 5000;
  r.hit("z");
  assert.equal(r.size(), 1);
});

test("CSP: hashes the inline script, leaves JSON-LD and external scripts alone", () => {
  const html = '<script type="application/ld+json">{}</script><script>var a=1</script><script type="module" src="/x.js"></script>';
  const hash = `'sha256-${createHash("sha256").update("var a=1").digest("base64")}'`;
  assert.deepEqual(inlineScriptHashes(html), [hash]);
  const script = contentSecurityPolicy([hash]).split("; ").find((d) => d.startsWith("script-src"));
  assert.equal(script, `script-src 'self' ${hash}`);
});

test("private addresses are recognised, public ones are not", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.0.1", "100.64.0.1", "::1", "fd12::1", "::ffff:10.0.0.1", "::ffff:a00:1", "nope"]) assert.ok(isPrivateAddress(ip), ip);
  for (const ip of ["1.1.1.1", "188.114.97.9", "2606:4700::1111"]) assert.ok(!isPrivateAddress(ip), ip);
  for (const u of ["http://127.0.0.1/", "http://2130706433/", "http://[::1]/", "file:///etc/passwd"]) assert.throws(() => assertPublicUrl(u), u);
  assert.doesNotThrow(() => assertPublicUrl("https://example.com/a"));
});

test("scraper does not reach a local server, by address or by name", async () => {
  let reached = 0;
  const server = http.createServer((_, res) => { reached++; res.end(`<article>${"secret ".repeat(50)}</article>`); });
  await new Promise((r) => server.listen(0, r));
  const { port } = server.address();
  try {
    assert.equal(await scrapeArticleContent(`http://127.0.0.1:${port}/`), "");
    assert.equal(await scrapeArticleContent(`http://localhost:${port}/`), "");
    assert.equal(reached, 0);
    await new Promise((r) => publicLookup("localhost", {}, (err) => { assert.match(err.message, /Blocked/); r(); }));
  } finally {
    server.close();
  }
});

test("Ask cannot use up a model's daily requests, and does not share the ingestion model", () => {
  assert.ok(config.askDailyTotal <= config.llmDailyRequests * 0.6);
  assert.notEqual(config.askModel, config.groqModel);
});

test("visitor IP: Railway's two-address X-Forwarded-For, through Cloudflare and direct", async () => {
  const app = express();
  app.set("trust proxy", Number(/app\.set\("trust proxy", (\d+)\)/.exec(fs.readFileSync(new URL("../server.js", import.meta.url), "utf8"))[1]));
  app.get("/", (q, r) => r.send(clientIp(q)));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const ask = async (xff) => (await fetch(`http://127.0.0.1:${server.address().port}/`, { headers: { "x-forwarded-for": xff, "cf-connecting-ip": "198.51.100.7" } })).text();
  try {
    // Railway's edge address differs between requests; the visitor must not
    assert.equal(await ask("172.68.1.1, 152.233.0.1"), "198.51.100.7");
    assert.equal(await ask("162.158.9.9, 152.233.0.2"), "198.51.100.7");
    // past Cloudflare with a forged header: the address that connected counts
    assert.equal(await ask("203.0.113.5, 152.233.0.1"), "203.0.113.5");
  } finally {
    server.close();
  }
  assert.equal(hopShape({ headers: { "x-forwarded-for": "172.68.1.1, 152.233.0.1", "cf-connecting-ip": "198.51.100.7" } }), "cloudflare > public | cf");
});

test("staging: every environment but production is a test copy, local runs are not", () => {
  assert.equal(isStaging({ RAILWAY_ENVIRONMENT_NAME: "production" }), false);
  assert.equal(isStaging({ RAILWAY_ENVIRONMENT_NAME: "staging" }), true);
  assert.equal(isStaging({ RAILWAY_ENVIRONMENT_NAME: "pr-7" }), true);
  assert.equal(isStaging({ APP_ENV: "staging" }), true);
  assert.equal(isStaging({}), false);
  assert.equal(robotsTxt("https://x", { closed: true }), "User-agent: *\nDisallow: /\n");
});
