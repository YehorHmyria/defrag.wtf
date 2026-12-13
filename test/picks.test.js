import test from "node:test";
import assert from "node:assert/strict";
import {
  plain, pickId, isSimonNoise, HF_NOISE, hfBase, isDevtoNoise, percentiles, selectPicks, applyDescriptions, tipOfDay,
} from "../server/picks.js";
import { normalizePickDescriptions, fixUkAgreement } from "../server/ai.js";

const NOW = Date.parse("2026-12-13T12:00:00Z");
const ago = (h) => new Date(NOW - h * 3_600_000).toISOString();
const p = (over) => ({
  id: over.url || "x", kind: "TOOL", source: "Show HN", sourceId: "showhn", title: "t", url: "https://a.example/x",
  discussion: null, publishedAt: ago(1), text: "", signal: 0, tags: [], ...over,
});

test("plain text: tags and entities out, cut at a word", () => {
  assert.equal(plain("<p>Setup: https:&#x2F;&#x2F;x.com &amp; more&#39;s</p>"), "Setup: https://x.com & more's");
  const long = plain("word ".repeat(100), 30);
  assert.ok(long.length <= 31 && long.endsWith("…"));
  assert.equal(pickId("https://a"), pickId("https://a"));
  assert.notEqual(pickId("https://a"), pickId("https://b"));
});

test("source noise filters", () => {
  assert.ok(isSimonNoise("datasette-graphql 3.2a0"));
  assert.ok(isSimonNoise("sqlite-utils 4.3"));
  assert.ok(isSimonNoise("Quoting Jane Doe"));
  assert.ok(!isSimonNoise("GPT-6.3 Astra"));
  assert.ok(!isSimonNoise("Adding GraphQL support to Datasette (Advent Day 11)"));
  assert.ok(HF_NOISE.test("unsloth/Qwen4-35B-A3B-GGUF"));
  assert.ok(HF_NOISE.test("AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF"));
  assert.ok(!HF_NOISE.test("Qwen/Qwen4-35B-A3B"));
  assert.equal(hfBase("someone/Qwen4-35B-A3B-AWQ"), "qwen4-35b-a3b");
  assert.ok(isDevtoNoise({ title: "Congrats to the Challenge Winners!", public_reactions_count: 300 }));
  assert.ok(isDevtoNoise({ title: "A good post", public_reactions_count: 20 }));
  assert.ok(!isDevtoNoise({ title: "More Tests, Less Confidence", public_reactions_count: 117 }));
});

test("ranking compares votes only within a source", () => {
  const a = p({ url: "https://a/1", signal: 500 });
  const b = p({ url: "https://a/2", signal: 100 });
  const c = p({ url: "https://c/1", sourceId: "console", source: "Console.dev", signal: 0 });
  const pct = percentiles([a, b, c]);
  assert.equal(pct.get(a), 1);
  assert.equal(pct.get(b), 0);
  assert.equal(pct.get(c), 0.5, "no votes: middle");
});

test("selection: window, duplicates, order", () => {
  const items = [
    p({ url: "https://a/old", publishedAt: ago(24 * 8) }),
    p({ url: "https://a/fresh", signal: 300, publishedAt: ago(2) }),
    p({ url: "https://a/fresh/", sourceId: "lobsters", source: "Lobsters", kind: "TIP", publishedAt: ago(3) }),
    p({ url: "https://a/weak", signal: 90, publishedAt: ago(70) }),
  ];
  const out = selectPicks(items, NOW);
  assert.deepEqual(out.map((x) => x.url), ["https://a/fresh", "https://a/weak"]);
  assert.ok(out[0].score > out[1].score);
});

test("model descriptions: validated, SKIP removes, kind and tags applied", () => {
  const raw = {
    items: [
      { i: 0, kind: "tip", what: " Use  X for Y. ", what_uk: "Використовуйте X", stack_tags: ["Python", "", "llm"] },
      { i: 1, kind: "SKIP", what: "" },
      { i: 1, kind: "TOOL", what: "duplicate index" },
      { i: 7, kind: "TOOL", what: "out of range" },
      { i: 2, kind: "NEWS", what: "bad kind" },
    ],
  };
  const d = normalizePickDescriptions(raw, 3);
  assert.deepEqual(d.map((x) => [x.i, x.kind]), [[0, "TIP"], [1, "SKIP"]]);
  assert.equal(d[0].what, "Use X for Y.");
  assert.deepEqual(d[0].stack_tags, ["python", "llm"]);

  const items = [p({ id: "a", url: "https://a" }), p({ id: "b", url: "https://b" }), p({ id: "c", url: "https://c" })];
  const map = new Map([["a", d[0]], ["b", d[1]]]);
  const out = applyDescriptions(items, map);
  assert.deepEqual(out.map((x) => x.id), ["a", "c"]);
  assert.equal(out[0].kind, "TIP");
  assert.equal(out[0].what_uk, "Використовуйте X");
  assert.deepEqual(out[0].tags, ["python", "llm"]);
});

test("tip of the day: best described TIP from the 48 hours before the cutoff", () => {
  const to = new Date(NOW).toISOString();
  const items = [
    p({ id: "tool", kind: "TOOL" }),
    p({ id: "plain", kind: "TIP", text: "source text" }),
    p({ id: "described", kind: "TIP", what: "Do X." }),
    p({ id: "late", kind: "TIP", what: "after cutoff", publishedAt: new Date(NOW + 3_600_000).toISOString() }),
  ];
  assert.equal(tipOfDay(items, to).id, "described");
  assert.equal(tipOfDay(items.filter((x) => x.id !== "described"), to).what, "source text");
  assert.equal(tipOfDay([p({ kind: "TIP", publishedAt: ago(72) })], to), null);
});

test("Ukrainian: adjectives before \"модель\" agree in gender", () => {
  assert.equal(fixUkAgreement("Qwen4 — великий мультимодальний модель, яка генерує текст."), "Qwen4 — велика мультимодальна модель, яка генерує текст.");
  assert.equal(fixUkAgreement("Це відкритий модель image-to-image."), "Це відкрита модель image-to-image.");
  assert.equal(fixUkAgreement("Останній модель OpenAI"), "Остання модель OpenAI");
  assert.equal(fixUkAgreement("Велика мовна модель працює локально."), "Велика мовна модель працює локально.");
  assert.equal(fixUkAgreement("модель генерації тексту від Amazon"), "модель генерації тексту від Amazon");
  assert.equal(fixUkAgreement("новий інструмент для моделей"), "новий інструмент для моделей");
  assert.equal(fixUkAgreement("відкритий моделлю"), "відкритий моделлю", "only the nominative form");
});
