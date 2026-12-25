import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";

// a stand-in for Supabase: 2500 one-article events, 1000 rows per answer at most
const id = (i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const rows = Array.from({ length: 2500 }, (_, i) => ({
  id: id(i), event_id: i % 2 ? id(i) : null, title: `Story ${i}`, summary: "• x", impact_score: i % 100, source_name: "Wired", source_kind: "rss",
  original_url: `https://example.com/${i}`, published_at: new Date(Date.UTC(2026, 11, 24) - i * 3600_000).toISOString(),
  entities: [{ name: i % 5 ? "Linux" : "Rust", type: "TECH" }], stack_tags: [], cve_ids: [], meta: {},
}));

test("map of the whole archive reads past 1000 rows, and Ask is off unless switched on", async (t) => {
  const reads = [];
  const db = http.createServer((q, r) => {
    const p = new URL(q.url, "http://x").searchParams;
    reads.push(p.get("select"));
    const ids = /event_id\.in\.\(([^)]*)\)/.exec(p.get("or") || "")?.[1].split(",");
    const out = ids ? rows.filter((x) => ids.includes(x.event_id) || ids.includes(x.id)) : rows;
    const from = Number(p.get("offset") || 0);
    r.setHeader("content-type", "application/json");
    r.end(JSON.stringify(out.slice(from, from + Math.min(1000, Number(p.get("limit") || 1000)))));
  });
  await new Promise((r) => db.listen(0, "127.0.0.1", r));
  const port = 20000 + (process.pid % 20000);
  const app = spawn(process.execPath, ["server.js"], {
    cwd: new URL("..", import.meta.url).pathname, stdio: "ignore",
    env: { PATH: process.env.PATH, PORT: port, SUPABASE_URL: `http://127.0.0.1:${db.address().port}`, SUPABASE_SERVICE_KEY: "x", GROQ_API_KEY: "x", DEFRAG_SECRET: "x", INGEST_CRON: "0 0 1 7 *" },
  });
  t.after(() => { app.kill(); db.closeAllConnections(); db.close(); });
  const base = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    up = await fetch(`${base}/health`).then((r) => r.ok, () => false);
    if (!up) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(up, "server did not start");

  const map = await (await fetch(`${base}/api/map?days=all&hubs=4`)).json();
  assert.equal(map.days, "all");
  assert.equal(map.total, 2500);
  assert.equal(map.since, rows.at(-1).published_at);
  assert.deepEqual(map.hubs.map((h) => [h.name, h.count]), [["Linux", 2000], ["Rust", 500]]);
  assert.equal(map.events.length, 32);
  assert.ok(map.events.every((e) => e.title && e.articles.length === 1 && e.hubs.length === 1));
  assert.ok(!reads[0].includes("summary"), "the archive pass reads only light columns");

  const ask = await fetch(`${base}/api/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: "What did OpenAI release?" }) });
  assert.equal(ask.status, 404);
});
