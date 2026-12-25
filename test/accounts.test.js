import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cors from "cors";
import fs from "node:fs";
import { accountsRouter, cleanEmail, cleanSettings, createCodes, COOKIE } from "../server/accounts.js";
import { memoryStore, supabaseStore } from "../server/accountstore.js";
import { createMailer } from "../server/mailer.js";
import { dueIssues, inSendingHours, renderCode, renderDigest, renderUnsubscribe, selectStories, sendDigests } from "../server/digest.js";
import { DICT } from "../client/src/lib/dictionary.js";
import { tabsFor } from "../client/src/components/nav.js";
import { parseRoute } from "../client/src/lib/router.js";

const SITE = "https://defrag.ink";

/** A running accounts API with an in-memory store; `sent` collects the emails. */
async function serve(t, options = {}) {
  const sent = [];
  const store = options.store || memoryStore();
  const app = express();
  app.use("/api", cors());
  app.use(accountsRouter({ mode: "live", store, site: SITE, sendCode: async (m) => { sent.push(m); }, savedEvents: async (ids) => ids.map((id) => ({ id })), preview: async (u, kind) => `<p>${kind}</p>`, ...options }));
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, headers: res.headers, body: await res.text().then((x) => { try { return JSON.parse(x); } catch { return x; } }) };
  };
  const signIn = async (email, extra = {}) => {
    await call("POST", "/api/auth/code", { email });
    const res = await call("POST", "/api/auth/verify", { email, code: sent.at(-1).code, ...extra });
    return { res, cookie: res.headers.get("set-cookie")?.split(";")[0] };
  };
  return { call, signIn, sent, store };
}

test("accounts: emails and settings are checked", () => {
  assert.equal(cleanEmail("  Ann@Example.COM "), "ann@example.com");
  for (const bad of ["", "a", "a@b", "a b@c.de", "a@b.c", "a@b.com,c@d.com", "<a@b.com>", "a@b.com\nBcc: x@y.zz", `${"a".repeat(250)}@b.com`]) assert.equal(cleanEmail(bad), null, bad);
  assert.deepEqual(cleanSettings({ lang: "uk", digest: "daily", types: ["SECURITY", "OTHER", "x"], stack: [" React ", "react", "a,b(c)", ""], email: "x@y.zz", id: 1 }),
    { lang: "uk", digest: "daily", types: ["SECURITY"], stack: ["react", "abc"] });
  assert.deepEqual(cleanSettings({ lang: "xx", digest: "hourly", types: "SECURITY" }), {});
});

test("accounts: a code works once, for ten minutes and five tries", () => {
  let now = 0;
  const codes = createCodes({ now: () => now, random: () => "012345" });
  codes.issue("a@b.cc");
  assert.equal(codes.check("x@b.cc", "012345"), false);
  assert.equal(codes.check("a@b.cc", "012 345"), true);
  assert.equal(codes.check("a@b.cc", "012345"), false, "used");
  codes.issue("a@b.cc");
  for (let i = 0; i < 5; i++) assert.equal(codes.check("a@b.cc", "999999"), false);
  assert.equal(codes.check("a@b.cc", "012345"), false, "too many tries");
  codes.issue("a@b.cc");
  now = 10 * 60_000;
  assert.equal(codes.check("a@b.cc", "012345"), false, "expired");
});

test("accounts: sign in, change topics, sign out, delete", async (t) => {
  const { call, signIn, sent } = await serve(t);
  const asked = await call("POST", "/api/auth/code", { email: "Ann@example.com", lang: "uk" });
  assert.deepEqual(asked.body, { ok: true }, "the code is never in the answer");
  assert.deepEqual([sent[0].email, sent[0].lang], ["ann@example.com", "uk"]);
  assert.equal((await call("POST", "/api/auth/verify", { email: "ann@example.com", code: "nope" })).status, 400);

  const { res, cookie } = await signIn("ann@example.com", { lang: "es", stack: ["React"] });
  assert.deepEqual(res.body, { user: { email: "ann@example.com", lang: "es", types: [], stack: ["react"], digest: "off", saved: [] }, isNew: true });
  assert.match(res.headers.get("set-cookie"), new RegExp(`^${COOKIE}=[\\w-]{43}; .*HttpOnly; Secure; SameSite=Lax`));
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("access-control-allow-origin"), null);

  const put = await call("PUT", "/api/account", { digest: "daily", types: ["SECURITY"], unsub_token: "x" }, { cookie });
  assert.deepEqual([put.body.user.digest, put.body.user.types, put.body.user.unsub_token], ["daily", ["SECURITY"], undefined]);
  assert.equal((await call("GET", "/api/me", null, { cookie })).body.user.digest, "daily");
  assert.equal((await call("GET", "/api/account/preview?kind=weekly", null, { cookie })).body, "<p>weekly</p>");
  assert.equal((await call("GET", "/api/account/preview")).status, 401);
  assert.equal((await call("PUT", "/api/account", { digest: "off" })).status, 401);

  const again = await signIn("ann@example.com", { stack: ["vue"] });
  assert.deepEqual([again.res.body.isNew, again.res.body.user.stack], [false, ["react"]], "a known account keeps its topics");
  await call("POST", "/api/auth/logout", null, { cookie });
  assert.equal((await call("GET", "/api/me", null, { cookie })).body.user, null);
  assert.equal((await call("DELETE", "/api/account", null, { cookie: again.cookie })).status, 200);
  assert.equal((await call("GET", "/api/me", null, { cookie: again.cookie })).body.user, null);
});

test("accounts: saved news is kept in the account and joined on sign-in", async (t) => {
  const { call, signIn } = await serve(t);
  const [a, b, c] = ["a", "b", "c"].map((x) => `${x.repeat(8)}-1111-4111-8111-111111111111`);
  const first = await signIn("s@example.com", { saved: [a.toUpperCase(), "https://old.example/x", a] });
  assert.deepEqual(first.res.body.user.saved, [a]);
  const put = await call("PUT", "/api/account", { saved: [b, a] }, { cookie: first.cookie });
  assert.deepEqual(put.body.user.saved, [b, a]);
  assert.deepEqual((await call("GET", "/api/account/saved", null, { cookie: first.cookie })).body, { events: [{ id: b }, { id: a }] });
  assert.equal((await call("GET", "/api/account/saved")).status, 401);
  assert.deepEqual((await signIn("s@example.com", { saved: [a, c] })).res.body.user.saved, [b, a, c]);
  const many = Array.from({ length: 250 }, (_, i) => `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`);
  assert.equal((await call("PUT", "/api/account", { saved: many }, { cookie: first.cookie })).body.user.saved.length, 200);
});

test("accounts: other sites are refused, and codes are limited", async (t) => {
  const { call, signIn, sent } = await serve(t, { maxCodesPerDay: 5 });
  const { cookie } = await signIn("a@example.com");
  for (const origin of ["https://evil.example", "null"]) {
    assert.equal((await call("DELETE", "/api/account", null, { cookie, origin })).status, 403, origin);
    assert.equal((await call("POST", "/api/auth/code", { email: "b@example.com" }, { origin })).status, 403);
  }
  assert.equal((await call("PUT", "/api/account", { digest: "off" }, { cookie, origin: SITE })).status, 200);
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await call("POST", "/api/auth/code", { email: "a@example.com" })).status);
  assert.deepEqual(statuses, [200, 200, 200, 429], "four codes an hour for one address");
  assert.equal((await call("POST", "/api/auth/code", { email: "c@example.com" })).status, 200);
  assert.equal((await call("POST", "/api/auth/code", { email: "d@example.com" })).status, 429, "one visitor");
  assert.equal(sent.length, 5);
});

test("accounts: off without a mode, codes on screen only in the demo", async (t) => {
  const off = await serve(t, { mode: null });
  assert.deepEqual((await off.call("GET", "/api/me")).body, { accounts: false, user: null });
  assert.equal((await off.call("POST", "/api/auth/code", { email: "a@example.com" })).status, 404);
  const demo = await serve(t, { mode: "demo" });
  assert.match((await demo.call("POST", "/api/auth/code", { email: "a@example.com" })).body.demoCode, /^\d{6}$/);
  assert.equal(demo.sent.length, 0);
});

const ev = (id, o = {}) => ({
  id, title: `Title ${id}`, summary: `• One ${id}\n• Two\n• Three\n• Four`, title_uk: `Назва ${id}`, summary_uk: `• Раз ${id}`,
  max_impact: 70, article_count: 1, event_type: "RELEASE", entities: [id], articles: [], matched: [], ...o,
});
const reader = (o = {}) => ({ id: "u1", email: "a@example.com", lang: "en", types: [], stack: [], digest: "daily", digest_key: null, unsub_token: "11111111-2222-3333-4444-555555555555", ...o });

test("newsletter: the reader's names first, then the chosen kinds, then the main news", () => {
  const events = [ev("big", { max_impact: 95 }), ev("mine", { max_impact: 35, matched: ["react"] }), ev("sec", { max_impact: 55, event_type: "SECURITY" }), ev("weak", { max_impact: 40 })];
  const s = selectStories(events, reader({ stack: ["react"], types: ["SECURITY"] }));
  assert.deepEqual([s.mine.map((e) => e.id), s.main.map((e) => e.id)], [["mine", "sec"], ["big"]]);
  const plain = selectStories(events, reader());
  assert.deepEqual([plain.chosen, plain.mine.length, plain.main.map((e) => e.id)], [false, 0, ["big"]]);
});

test("newsletter: text in the reader's language, safe HTML, one-click unsubscribe", () => {
  const events = [ev("a", { title: `<script>x</script> & "q"`, title_uk: null }), ev("b")];
  const m = renderDigest(events, reader({ lang: "uk" }), { kind: "daily", key: "d-2026-12-25", site: SITE });
  assert.ok(!m.html.includes("<script>") && m.html.includes("&lt;script&gt;"));
  assert.ok(m.html.includes("Назва b") && m.html.includes(`${SITE}/uk/event/b/`) && m.html.includes("25 грудня"));
  assert.ok(m.text.includes("Раз b") && !m.html.includes("undefined") && !m.text.includes("undefined"));
  const url = `${SITE}/unsubscribe?t=11111111-2222-3333-4444-555555555555&l=uk`;
  assert.deepEqual(m.headers, { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
  assert.ok(m.text.includes(url));
  assert.equal(renderDigest([], reader(), { kind: "daily", key: "d-2026-12-25", site: SITE }), null);
  for (const l of ["en", "uk", "es", "xx"]) {
    assert.ok(renderCode("012345", l).subject.includes("012345"));
    for (const s of ["ask", "done", "bad", "error"]) assert.ok(!renderUnsubscribe(l, s, "/x").includes("undefined"));
  }
});

test("newsletter: daily every day, weekly on Mondays, mornings only", () => {
  assert.deepEqual(dueIssues(Date.parse("2026-12-25T04:15:00Z")), [{ kind: "daily", key: "d-2026-12-25" }]);
  assert.deepEqual(dueIssues(Date.parse("2026-12-28T04:15:00Z")).map((d) => d.key), ["d-2026-12-28", "w-2026-12-28"]);
  assert.deepEqual([3, 4, 11, 12, 20].map((h) => inSendingHours(Date.UTC(2026, 11, 25, h, 15))), [false, true, true, false, false]);
});

test("newsletter: nobody gets an issue twice, a failed one is tried again, the limit holds", async () => {
  const store = memoryStore();
  for (const n of ["a", "b", "c", "off"]) {
    const { user } = await store.findOrCreate(`${n}@example.com`, {});
    await store.update(user.id, { digest: n === "off" ? "off" : "daily" });
  }
  const out = [];
  let broken = true;
  const send = async (m) => { if (broken && m.to.startsWith("a")) throw new Error("500"); out.push(m); };
  const run = (max) => sendDigests({ store, eventsFor: async () => [ev("x")], send, site: SITE, max, pauseMs: 0, now: () => Date.parse("2026-12-25T04:15:00Z") });
  assert.deepEqual(await run(2), { sent: 1, empty: 0, failed: 1, left: 1 });
  broken = false;
  assert.deepEqual(await run(10), { sent: 2, empty: 0, failed: 0, left: 0 });
  assert.deepEqual(await run(10), { sent: 0, empty: 0, failed: 0, left: 0 });
  assert.deepEqual(out.map((m) => m.to).sort(), ["a@example.com", "b@example.com", "c@example.com"]);
  assert.equal(new Set(out.map((m) => m.idempotencyKey)).size, 3);
});

test("newsletter: unsubscribing switches it off", async () => {
  const store = memoryStore();
  const { user } = await store.findOrCreate("a@example.com", {});
  await store.update(user.id, { digest: "weekly" });
  assert.equal(await store.unsubscribe("nope"), false);
  assert.equal(await store.unsubscribe(user.unsub_token), true);
  assert.equal(user.digest, "off");
});

test("mailer: the request, and errors without the address", async () => {
  let call;
  const mail = { to: "a@example.com", subject: "S", html: "<p>", text: "t", idempotencyKey: "k" };
  await createMailer({ apiKey: "key", from: "Defrag <n@x.yy>", fetchFn: async (url, o) => { call = { url, ...o }; return { ok: true }; } })(mail);
  assert.equal(call.headers["Idempotency-Key"], "k");
  assert.deepEqual(JSON.parse(call.body).to, ["a@example.com"]);
  const failing = createMailer({ apiKey: "key", from: "x", fetchFn: async () => ({ ok: false, status: 429, json: async () => ({ name: "daily_quota_exceeded", message: "a@example.com" }) }) });
  await assert.rejects(failing(mail), (e) => e.quota === true && !e.message.includes("example.com"));
});

test("accounts: staging and production use their own closed tables", async () => {
  const sql = fs.readFileSync(new URL("../supabase/migrations/003_accounts.sql", import.meta.url), "utf8");
  assert.match(sql, /ARRAY\['defrag', 'defrag_staging'\]/);
  assert.equal(sql.match(/ENABLE ROW LEVEL SECURITY/g).length, 2);
  const seen = [];
  const q = new Proxy(function () {}, { get: (_, k) => (k === "then" ? (ok) => ok({ data: [], error: null }) : () => q) });
  const store = supabaseStore({ from: (table) => { seen.push(table); return q; } }, "defrag_staging");
  await store.subscribers("daily", "d-1");
  await store.endSession("x");
  assert.deepEqual(seen, ["defrag_staging_users", "defrag_staging_sessions"]);
});

test("client: Radar and Saved are for readers with an account, /account is a page, the server's answers are translated", () => {
  const hidden = tabsFor(true).filter((x) => !tabsFor(false).includes(x)).map((x) => x.id);
  assert.deepEqual(hidden, ["radar", "saved"]);
  assert.deepEqual(parseRoute("/account"), { name: "account" });
  const code = fs.readFileSync(new URL("../server/accounts.js", import.meta.url), "utf8");
  const answers = [...code.matchAll(/error: "([^"]+)"/g)].map((m) => m[1]).filter((x) => x !== "Forbidden");
  assert.deepEqual(answers.filter((x) => !DICT[x]), []);
});
