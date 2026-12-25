import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { config } from "../server/config.js";
import { DailyBudget, budgetFor, resetBudgets, budgetSnapshot } from "../server/budget.js";
import {
  _test, classifyRateLimit, parseRetryText, parseBatchResponse, extractBatch, extractFeatures,
  extractionTokenCap, answerFromContext, normalizeCitations,
} from "../server/ai.js";
import { isLowValue, llmAllowance, selectForRun, chunk, withSpanish } from "../server/pipeline.js";
import { groupEvents } from "../server/api.js";

const DAILY_MSG =
  "429 Rate limit reached for model `openai/gpt-oss-20b` in organization `org_x` service tier `on_demand` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s.";
const TPM_MSG =
  "429 Rate limit reached for model `openai/gpt-oss-20b` in organization `org_x` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 7000, Requested 2000. Please try again in 12.5s.";

const rateErr = (msg, retryAfter) => Object.assign(new Error(msg), { status: 429, headers: retryAfter ? { "retry-after": String(retryAfter) } : {} });

const item = (n, extra = {}) => ({
  i: n, title: `Title ${n}`, summary: [`Fact ${n}a`, `Fact ${n}b`], short_tag: "RELEASE", event_type: "RELEASE",
  confirmed: true, technical_detail: 2, audience: 3, entities: [{ name: `Thing${n}`, type: "TECH" }], stack_tags: ["rust"],
  title_uk: `Назва ${n}`, summary_uk: [`Факт ${n}`], ...extra,
});
const reply = (obj, usage = 4000, finish = "stop") => ({
  choices: [{ message: { content: typeof obj === "string" ? obj : JSON.stringify(obj) }, finish_reason: finish }],
  usage: { total_tokens: usage },
});

/** Fake Groq client: each call takes the next step (a value or an Error) from the script. */
function fakeClient(script) {
  const calls = [];
  return {
    calls,
    chat: {
      completions: {
        create: async (params) => {
          calls.push(params);
          const step = script.shift();
          if (step instanceof Error) throw step;
          return typeof step === "function" ? step(params) : step;
        },
      },
    },
  };
}

let sleeps;
beforeEach(() => {
  resetBudgets();
  sleeps = [];
  _test.setSleep(async (ms) => { sleeps.push(ms); });
});

const articles = (n) => Array.from({ length: n }, (_, i) => ({ text: `Body ${i} `.repeat(50), title: `Title ${i}`, source: "InfoQ" }));

test("429 classification: daily limits and long waits are quota, per-minute waits are not", () => {
  assert.deepEqual(classifyRateLimit(rateErr(DAILY_MSG, 864)), { limit: "RPD", retryAfterSec: 864, quota: true });
  const tpm = classifyRateLimit(rateErr(TPM_MSG));
  assert.equal(tpm.limit, "TPM");
  assert.equal(tpm.retryAfterSec, 12.5);
  assert.equal(tpm.quota, false);
  assert.equal(classifyRateLimit(rateErr("429 tokens per day (TPD) limit", 30)).quota, true);
  assert.equal(classifyRateLimit(rateErr("429 slow down", 120)).quota, true); // unknown limit, wait over a minute
  assert.equal(parseRetryText("Please try again in 1h2m3.5s."), 3723.5);
  assert.equal(parseRetryText("no hint"), null);
});

test("chat: a daily 429 stops at once, never sleeps for Retry-After, and the model stays blocked", async () => {
  const client = fakeClient([rateErr(DAILY_MSG, 864)]);
  _test.setClient(client);
  await assert.rejects(() => answerFromContext("q", "[1] ctx"), (err) => err.quota === true && err.quotaKind === "RPD" && err.retryAfterSec === 864);
  assert.equal(client.calls.length, 1);
  assert.ok(sleeps.every((ms) => ms < 60_000), `slept ${sleeps}`);
  // the next call does not even reach Groq
  await assert.rejects(() => answerFromContext("q", "[1] ctx"), (err) => err.quota === true);
  assert.equal(client.calls.length, 1);
  // Ask runs on its own model: its quota never stops ingestion
  assert.equal(client.calls[0].model, config.askModel);
  assert.ok(budgetFor(config.askModel).blockedForSec() > 800);
  assert.equal(budgetSnapshot().ingestion_model.blocked_for_s, 0);
});

test("chat: a per-minute 429 is retried after its Retry-After and then succeeds", async () => {
  const client = fakeClient([rateErr(TPM_MSG, 12.5), reply({ items: [item(0)] })]);
  _test.setClient(client);
  const { results, quota } = await extractBatch(articles(1));
  assert.equal(quota, null);
  assert.equal(results[0].title, "Title 0");
  assert.equal(client.calls.length, 2);
  assert.ok(sleeps.includes(12500));
});

test("extraction request: several articles, low reasoning, capped answer, JSON mode", async () => {
  const client = fakeClient([reply({ items: [0, 1, 2, 3].map((i) => item(i)) })]);
  _test.setClient(client);
  const { results } = await extractBatch(articles(4));
  assert.equal(client.calls.length, 1, "four articles in one request");
  const p = client.calls[0];
  assert.equal(p.reasoning_effort, "low");
  assert.equal(p.max_completion_tokens, extractionTokenCap(4));
  assert.deepEqual(p.response_format, { type: "json_object" });
  assert.ok(p.messages[1].content.includes("[3] SOURCE: InfoQ"));
  assert.ok(results.every((r) => r && r.event_type === "RELEASE"));
  assert.deepEqual(budgetFor().used(), { requests: 1, tokens: 4000 });
  // 4 articles must fit one minute of the free tier: prompt + text + capped answer under 8K
  const inputTokens = Math.ceil((p.messages[0].content.length + p.messages[1].content.length) / 3.6);
  assert.ok(inputTokens + p.max_completion_tokens < 8000, `${inputTokens} + ${p.max_completion_tokens}`);
});

test("batch: an invalid or missing item is retried alone, the others are kept", async () => {
  const client = fakeClient([
    reply({ items: [item(0), { i: 1, title: "", summary: [] }, item(3)] }), // 1 invalid, 2 missing
    reply({ items: [item(0, { title: "Alone 1" })] }),
    reply({ items: [item(0, { title: "Alone 2" })] }),
  ]);
  _test.setClient(client);
  const { results } = await extractBatch(articles(4));
  assert.equal(client.calls.length, 3);
  assert.deepEqual(results.map((r) => r.title), ["Title 0", "Alone 1", "Alone 2", "Title 3"]);
  assert.equal(client.calls[1].messages[1].content.startsWith("[0] SOURCE"), true);
});

test("batch: unparseable or cut-off output falls back to single calls", async () => {
  const client = fakeClient([
    reply("{not json", 4000),
    reply({ items: [item(0)] }), reply({ items: [item(0)] }),
  ]);
  _test.setClient(client);
  const { results } = await extractBatch(articles(2));
  assert.equal(client.calls.length, 3);
  assert.ok(results.every(Boolean));

  const cut = fakeClient([reply('{"items":[{"i":0,"tit', 3000, "length"), reply({ items: [item(0)] }), reply({ items: [item(0)] })]);
  _test.setClient(cut);
  assert.ok((await extractBatch(articles(2))).results.every(Boolean));
});

test("batch: Groq json_validate_failed (400) falls back to single calls; a lone failure is null, not a throw", async () => {
  const bad = () => Object.assign(new Error('400 {"error":{"code":"json_validate_failed"}}'), { status: 400 });
  _test.setClient(fakeClient([bad(), reply({ items: [item(0)] }), reply({ items: [item(0)] })]));
  assert.ok((await extractBatch(articles(2))).results.every(Boolean));
  _test.setClient(fakeClient([bad()]));
  const single = await extractBatch(articles(1));
  assert.deepEqual(single.results, [null]);
  assert.equal(await extractFeatures("x".repeat(200), "t", "s"), null);
});

test("quota in the middle: finished items kept, the rest left undefined (not failed), no more requests", async () => {
  const client = fakeClient([
    reply({ items: [item(0), { i: 1 }, { i: 2 }] }), // 1 and 2 are invalid
    reply({ items: [item(0, { title: "Alone 1" })] }),
    rateErr(DAILY_MSG, 864),
  ]);
  _test.setClient(client);
  const { results, quota } = await extractBatch(articles(3));
  assert.equal(client.calls.length, 3);
  assert.equal(results[0].title, "Title 0");
  assert.equal(results[1].title, "Alone 1");
  assert.equal(results[2], undefined);
  assert.equal(quota.quotaKind, "RPD");
});

test("quota on the first request: whole batch undefined, one request", async () => {
  const client = fakeClient([rateErr(DAILY_MSG, 864)]);
  _test.setClient(client);
  const { results, quota } = await extractBatch(articles(4));
  assert.deepEqual(results, [undefined, undefined, undefined, undefined]);
  assert.ok(quota.quota);
  assert.equal(client.calls.length, 1);
});

test("canContinue = false (budget used up): failed batch items are deferred, not retried", async () => {
  const client = fakeClient([reply({ items: [item(0)] })]);
  _test.setClient(client);
  const { results } = await extractBatch(articles(3), { canContinue: () => false });
  assert.equal(client.calls.length, 1);
  assert.equal(results[0].title, "Title 0");
  assert.deepEqual(results.slice(1), [undefined, undefined]);
});

test("own hard budget: no request is sent once the daily cap is used", async () => {
  const b = budgetFor();
  for (let i = 0; i < config.llmDailyRequests; i++) b.record(100);
  const client = fakeClient([reply({ items: [item(0)] })]);
  _test.setClient(client);
  const { results, quota } = await extractBatch(articles(1));
  assert.equal(client.calls.length, 0);
  assert.equal(quota.quotaKind, "RPD");
  assert.deepEqual(results, [undefined]);
});

test("parseBatchResponse: fences, bare arrays, positions, duplicates, junk", () => {
  const fenced = "```json\n" + JSON.stringify({ items: [item(1), item(0)] }) + "\n```";
  const r = parseBatchResponse(fenced, 2);
  assert.equal(r[0].title, "Title 0");
  assert.equal(r[1].title, "Title 1");
  const noIndex = parseBatchResponse(JSON.stringify([{ ...item(0), i: undefined }, { ...item(1), i: undefined }]), 2);
  assert.equal(noIndex[1].title, "Title 1");
  assert.deepEqual(parseBatchResponse(JSON.stringify({ items: [item(7)] }), 2), [null, null]);
  assert.equal(parseBatchResponse(JSON.stringify(item(0)), 1)[0].title, "Title 0"); // a single object
  assert.throws(() => parseBatchResponse("oops", 1));
});

test("budget: rolling 24h window and the reserve for Ask Defrag", () => {
  let t = 1_000_000;
  const b = new DailyBudget({ model: "m", requests: 10, tokens: 1000, reserveRequests: 3, reserveTokens: 200, now: () => t });
  for (let i = 0; i < 6; i++) b.record(100);
  let r = b.remaining();
  assert.deepEqual(r.hard, { requests: 4, tokens: 400 });
  assert.deepEqual(r.ingest, { requests: 1, tokens: 200 });
  b.record(100);
  assert.equal(b.remaining().ingest.requests, 0);
  t += 24 * 3600 * 1000 + 1;
  assert.deepEqual(b.used(), { requests: 0, tokens: 0 });
  assert.equal(b.remaining().ingest.requests, 7);
});

test("budget: header sync after a restart, block window, per-minute delay", () => {
  let t = 5_000_000;
  const b = new DailyBudget({ model: "m", requests: 100, tokens: 200000, tpm: 8000, now: () => t });
  b.syncRequests("100", "62"); // Groq says 38 used, we know none
  assert.equal(b.used().requests, 38);
  b.syncRequests("100", "62"); // idempotent
  assert.equal(b.used().requests, 38);
  b.blockFor(864, "RPD");
  assert.equal(b.blockedForSec(), 864);
  t += 864_000;
  assert.equal(b.blockedForSec(), 0);

  const m = new DailyBudget({ model: "m", requests: 100, tokens: 200000, tpm: 8000, now: () => t });
  assert.equal(m.minuteDelayMs(5000), 0);
  m.record(5000);
  assert.equal(m.minuteDelayMs(1000), 0);
  const wait = m.minuteDelayMs(5000); // 5000 + 5000 > 7200: wait until the first request leaves the minute
  assert.ok(wait > 59_000 && wait < 61_000, String(wait));
  t += 60_500;
  assert.equal(m.minuteDelayMs(5000), 0);
});

test("allowance: limited by tokens, by requests and by the per-run share", () => {
  const base = { perArticle: 1300, batchSize: 4, dailyTokens: 170000, runsPerDay: 8, runShare: 1.5 };
  // a full day: 130 articles, a run may take 1.5 x 130 / 8 = 25
  assert.equal(llmAllowance({ ...base, requestsLeft: 85, tokensLeft: 170000 }), 25);
  assert.equal(llmAllowance({ ...base, requestsLeft: 85, tokensLeft: 6500 }), 5);
  assert.equal(llmAllowance({ ...base, requestsLeft: 2, tokensLeft: 170000 }), 8);
  assert.equal(llmAllowance({ ...base, requestsLeft: 0, tokensLeft: 170000 }), 0);
  assert.equal(llmAllowance({ ...base, requestsLeft: 85, tokensLeft: 170000, blocked: true }), 0);
  assert.equal(llmAllowance({ ...base, requestsLeft: 85, tokensLeft: 1000 }), 0);
});

test("selection: advisories first and free, the rest cut to the allowance, order kept", () => {
  const list = [
    { link: "a", source: { name: "A" } }, { link: "kev", advisory: {}, source: { name: "K" } },
    { link: "b", source: { name: "B" } }, { link: "c", source: { name: "C" } },
  ];
  const { queue, deferred } = selectForRun(list, 2);
  assert.deepEqual(queue.map((i) => i.link), ["kev", "a", "b"]);
  assert.equal(deferred, 1);
  assert.deepEqual(selectForRun(list, 0).queue.map((i) => i.link), ["kev"]);
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test("pre-filter: obvious non-news is skipped, news and advisories are not", () => {
  const t = (title, extra) => isLowValue({ title, ...extra });
  assert.ok(t("Podcast: Distributed LLM Inference on Kubernetes"));
  assert.ok(t("The best Black Friday laptop deals right now"));
  assert.ok(t("How to watch the SpaceX launch"));
  assert.ok(t("Ask HN: Who is hiring? (December 2026)"));
  assert.ok(!t("Cloudflare Develops Public Certificate Authority for Post-Quantum Web Security"));
  assert.ok(!t("Tokio Releases Topcoat: A Batteries-Included Full-Stack Rust Framework"));
  assert.ok(!t("CVE-2026-1: Podcast Server Flaw", { advisory: {} }));
});

test("pre-filter: product, film and shopping reviews from the press are skipped, engineering reviews are not", () => {
  const t = (title, kind = "press") => isLowValue({ title, source: { kind } });
  for (const x of ["Klipsch Flexus Core 300 Review: Great Sound", "Bose Lifestyle Ultra Speaker Review", "Werwulf review: a horror film", "The Best Laptops (2026)", "Holiday gift guide for gamers"]) assert.ok(t(x), x);
  for (const x of ["Anthropic streamlines code review", "How we do security review: a guide", "FTC requires antitrust review", "GitHub reviews its outage"]) assert.ok(!t(x), x);
  assert.ok(!t("Postgres 19 review: what changed", "community"));
});

test("Ask: citations in the model's own style are normalised", async () => {
  assert.equal(normalizeCitations("A【1】 b【2†L3-L5】 c [3, 4] d [5]"), "A[1] b[2] c [3][4] d [5]");
  _test.setClient(fakeClient([reply("Backdoor in anacron【1】.")]));
  assert.equal(await answerFromContext("q", "[1] ctx"), "Backdoor in anacron[1].");
});

test("Ask: does not keep a visitor waiting when the model's minute is used up", async () => {
  const client = fakeClient([reply("x [1]")]);
  _test.setClient(client);
  budgetFor(config.askModel).record(7000);
  await assert.rejects(() => answerFromContext("q", "[1] ctx"), (err) => err.quota === true && err.quotaKind === "WAIT");
  assert.equal(client.calls.length, 0);
  assert.equal(budgetFor(config.askModel).blockedForSec(), 0, "the model itself is not blocked");
});

test("Spanish: extracted, kept in meta next to the source's own data, and given to visitors as title_es", async () => {
  _test.setClient(fakeClient([reply({ items: [item(0, { title_es: "Título 0", summary_es: ["Dato 0"] }), item(1)] })]));
  const { results } = await extractBatch(articles(2));
  assert.deepEqual([results[0].title_es, results[0].summary_es, results[1].title_es], ["Título 0", "• Dato 0", null]);
  const meta = withSpanish({ hn_points: 5 }, results[0]);
  assert.deepEqual(meta, { hn_points: 5, es: { title: "Título 0", summary: "• Dato 0" } });
  assert.deepEqual(withSpanish(undefined, results[1]), {});
  const row = (id, extra) => ({ id, event_id: "e", title: "T", impact_score: 80, published_at: "2026-12-25T10:00:00Z", source_name: "InfoQ", ...extra });
  const [ev] = groupEvents([row("a", { meta })]);
  assert.deepEqual([ev.title_es, ev.summary_es, ev.articles[0].meta], ["Título 0", "• Dato 0", { hn_points: 5 }]);
  assert.equal(groupEvents([row("b", { meta: null })])[0].title_es, null);
});
