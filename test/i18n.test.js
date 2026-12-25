import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DICT } from "../client/src/lib/dictionary.js";
import { setLanguage, tr, rich, plural, localized } from "../client/src/lib/i18n.js";
import { TYPE_LABELS, KIND_LABELS } from "../client/src/lib/format.js";
import { TABS } from "../client/src/components/nav.js";
import { HORIZON_SETS, MAIN } from "../server/marketstats.js";
import { SYMBOLS, PRICE_SOURCES } from "../server/markets.js";
import { REFUSAL, NO_ANSWER } from "../server/askguard.js";
import { parseRoute, langOfPath, pathInLang } from "../client/src/lib/router.js";

const SRC = new URL("../client/src/", import.meta.url).pathname;
const files = fs.readdirSync(SRC, { recursive: true }).filter((f) => /\.jsx?$/.test(f));
const placeholders = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();

test("translations: every phrase in the interface has Ukrainian and Spanish text", () => {
  const used = new Set();
  const LIT = String.raw`'((?:[^'\\]|\\.)*)'`;
  for (const f of files) {
    const code = fs.readFileSync(path.join(SRC, f), "utf8");
    for (const m of code.matchAll(new RegExp(String.raw`(?<![\w.])(?:tr|rich)\(\s*${LIT}`, "g"))) used.add(m[1]);
    for (const m of code.matchAll(new RegExp(String.raw`(?<![\w.])tr\([^'()]*\? ${LIT} : ${LIT}`, "g"))) used.add(m[1]).add(m[2]);
  }
  assert.ok(used.size > 250, `found only ${used.size} phrases`);
  const labels = [
    ...Object.values(TYPE_LABELS), ...Object.values(KIND_LABELS), ...TABS.map((t) => t.label),
    ...Object.values(HORIZON_SETS).flat().map((h) => h.label), ...Object.values(MAIN).flatMap((m) => [m.label, m.long]),
    ...Object.values(SYMBOLS).map((s) => s.note).filter(Boolean), ...Object.values(PRICE_SOURCES), REFUSAL, NO_ANSWER,
    "SIGNAL", "ALL", "NOISE", "24H", "48H", "7D", "14D", "30D", "60D", "90D", "PAPER", "INK", "HIGH", "MEDIUM", "LOW",
    "Tool", "Tip", "Update", "All", "Tools", "Tips", "Updates", "Companies", "Products", "Technologies", "People", "Crypto", "Stocks", "Indices",
  ];
  const missing = [...used].map((s) => s.replace(/\\'/g, "'")).concat(labels).filter((s) => !DICT[s]);
  assert.deepEqual(missing, []);
});

test("translations: both languages are filled in and keep the same placeholders", () => {
  for (const [en, [uk, es]] of Object.entries(DICT)) {
    assert.ok(uk && es, en);
    assert.equal(placeholders(uk), placeholders(en), `uk: ${en}`);
    assert.equal(placeholders(es), placeholders(en), `es: ${en}`);
  }
});

test("translations: phrases, plural forms and event text follow the language", () => {
  const count = (l) => { setLanguage(l); return [1, 3, 5, 21].map((n) => plural(n, "source")); };
  assert.deepEqual(count("en"), ["1 source", "3 sources", "5 sources", "21 sources"]);
  assert.deepEqual(count("uk"), ["1 джерело", "3 джерела", "5 джерел", "21 джерело"]);
  assert.deepEqual(count("es"), ["1 fuente", "3 fuentes", "5 fuentes", "21 fuentes"]);
  assert.equal(tr("Load more ({n})", { n: 7 }), "Ver más (7)");
  assert.equal(tr("not in the dictionary"), "not in the dictionary");
  assert.deepEqual(rich("a {x} b", { x: 1 }), ["a ", 1, " b"]);
  const e = { title: "T", title_es: "E", title_uk: null };
  assert.deepEqual(["en", "uk", "es"].map((l) => localized(e, "title", l)), ["T", "T", "E"]);
  setLanguage("xx");
  assert.equal(tr("Save"), "Save");
});

test("client router: Spanish addresses, and the address follows the chosen language", () => {
  const id = "e9167e7b-7a5d-4001-963c-2f5c5c09706e";
  assert.deepEqual(parseRoute(`/es/event/${id}/x`), { name: "event", id });
  assert.deepEqual([parseRoute("/es"), parseRoute("/es/")], [{ name: "home" }, { name: "home" }]);
  assert.deepEqual(["/es", "/uk/", `/es/event/${id}`, "/", "/estonia", "/es/picks"].map(langOfPath), ["es", "uk", "es", null, null, null]);
  assert.equal(pathInLang("/uk", "es"), "/es");
  assert.equal(pathInLang(`/es/event/${id}/x`, "en"), `/event/${id}/x`);
  assert.equal(pathInLang("/es", "en"), "/");
  assert.equal(pathInLang("/picks", "es"), "/picks");
});
