import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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

test("the TRON address has a valid checksum: a mistyped letter would lose the money", () => {
  const sha = (b) => createHash("sha256").update(b).digest();
  const abc = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const valid = (addr) => {
    const n = [...addr].reduce((sum, c) => sum * 58n + BigInt(abc.indexOf(c)), 0n);
    const bytes = Buffer.from(n.toString(16).padStart(50, "0"), "hex");
    return bytes[0] === 0x41 && sha(sha(bytes.subarray(0, 21))).subarray(0, 4).equals(bytes.subarray(21));
  };
  const tron = SUPPORT_METHODS.find((m) => m.id === "tron");
  assert.ok(valid(tron.copy));
  assert.ok(!valid(tron.copy.replace("BX", "BY")));
});
