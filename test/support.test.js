import test from "node:test";
import assert from "node:assert/strict";
import { validMethods, SUPPORT_METHODS } from "../client/src/lib/support.js";

test("support methods: https links and texts to copy pass, the rest is dropped", () => {
  const ids = validMethods([
    { id: "jar", label: "Jar", href: "https://send.example.com/jar/x" },
    { id: "iban", label: "IBAN", copy: "UA00" },
    { id: "js", label: "Bad", href: "javascript:alert(1)" },
    { id: "http", label: "Bad", href: "http://example.com" },
    { id: "blank", label: "Bad", copy: " " },
    { label: "No id", copy: "x" },
    null,
  ]).map((m) => m.id);
  assert.deepEqual(ids, ["jar", "iban"]);
});

test("no card numbers are published", () => {
  for (const m of SUPPORT_METHODS) assert.doesNotMatch(String(m.copy || "").replace(/[\s-]/g, ""), /^\d{16}$/);
});
