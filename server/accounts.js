/**
 * Accounts: sign-in with a six-digit code sent by email (no passwords), the reader's topics, saved news and the
 * newsletter choice. The browser holds a random token in an HttpOnly cookie; the database only knows its hash.
 */
import crypto from "crypto";
import express from "express";
import { EVENT_TYPES } from "./scoring.js";
import { clientKey, createRateLimit } from "./security.js";

export const COOKIE = "defrag_session";
const SESSION_MS = 90 * 86_400_000;
const CODE_MS = 10 * 60_000;
const CODE_TRIES = 5;
const LANGUAGES = ["en", "uk", "es"];
const MAX_SAVED = 200;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const DIGESTS = ["off", "daily", "weekly"];

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const cleanEmail = (v) => {
  const email = String(v || "").trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>(),;:"\\[\]]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email) ? email : null;
};
const cleanList = (v, max) =>
  [...new Set((Array.isArray(v) ? v : []).map((x) => String(x).trim().toLowerCase().replace(/[,()]/g, "").slice(0, 40)).filter(Boolean))].slice(0, max);

/** Only known fields with valid values; anything else in the request is ignored. */
export function cleanSettings(body = {}) {
  const out = {};
  if (LANGUAGES.includes(body.lang)) out.lang = body.lang;
  if (DIGESTS.includes(body.digest)) out.digest = body.digest;
  if (Array.isArray(body.types)) out.types = EVENT_TYPES.filter((t) => t !== "OTHER" && body.types.includes(t));
  if (Array.isArray(body.stack)) out.stack = cleanList(body.stack, 60);
  if (Array.isArray(body.saved)) out.saved = [...new Set(body.saved.map((x) => String(x).toLowerCase()).filter((x) => UUID.test(x)))].slice(0, MAX_SAVED);
  return out;
}

/** Sign-in codes, in memory: they live for ten minutes, so a restart costs a visitor one more click at most. */
export function createCodes({ now = Date.now, random = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, "0"), max = 2000 } = {}) {
  const codes = new Map(); // email -> { code, expires, tries }
  return {
    issue(email) {
      const code = random();
      codes.delete(email);
      codes.set(email, { code, expires: now() + CODE_MS, tries: 0 });
      while (codes.size > max) codes.delete(codes.keys().next().value);
      return code;
    },
    check(email, given) {
      const entry = codes.get(email);
      if (!entry || entry.expires <= now() || ++entry.tries > CODE_TRIES) { codes.delete(email); return false; }
      const a = Buffer.from(entry.code), b = Buffer.from(String(given || "").replace(/\s/g, ""));
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
      codes.delete(email); // a code works once
      return true;
    },
  };
}

const publicUser = ({ email, lang, types, stack, digest, saved }) => ({ email, lang, types, stack, digest, saved: saved || [] });

const readCookie = (req) => {
  const m = String(req.headers.cookie || "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`));
  return m ? m[1] : null;
};

/**
 * mode: "live" | "demo" | null (accounts are off). In the demo (staging without a mail key) the code comes
 * back in the answer instead of an email, and everything is kept in memory.
 */
export function accountsRouter({ mode, store, sendCode, preview, savedEvents, site, maxCodesPerDay = 40, now = Date.now }) {
  const router = express.Router();
  if (!mode) {
    router.get("/api/me", (req, res) => res.set("Cache-Control", "no-store").json({ accounts: false, user: null }));
    return router;
  }

  const codes = createCodes({ now });
  const perIp = createRateLimit({ max: 6, windowMs: 3_600_000, now });
  const perEmail = createRateLimit({ max: 4, windowMs: 3_600_000, now });
  const total = createRateLimit({ max: maxCodesPerDay, windowMs: 86_400_000, now });
  const checks = createRateLimit({ max: 30, windowMs: 3_600_000, now });
  const writes = createRateLimit({ max: 120, windowMs: 600_000, now });

  const json = express.json({ limit: "16kb" });
  const setCookie = (res, token, maxAge) => res.cookie(COOKIE, token, { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge });
  const session = async (req) => {
    const token = readCookie(req);
    return token ? store.bySession(sha256(token)) : null;
  };
  const route = (handler) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.removeHeader("Access-Control-Allow-Origin"); // accounts are for our own pages, unlike the news API
    try {
      await handler(req, res);
    } catch (err) {
      console.error(`❌ ${req.path}:`, err.message);
      res.status(500).json({ error: "Something went wrong. Try again in a minute." });
    }
  };
  // a page on another site must not be able to change an account: the cookie is SameSite, and the origin is checked too
  const sameOrigin = (req, res, next) => {
    const origin = req.headers.origin;
    let host = null;
    try { host = origin && new URL(origin).host; } catch { /* "null" or broken */ }
    if (origin && host !== req.headers.host && origin !== site) return res.status(403).json({ error: "Forbidden" });
    next();
  };
  const signedIn = (handler) => route(async (req, res) => {
    const user = await session(req);
    if (!user) return res.status(401).json({ error: "Sign in first." });
    if (req.method !== "GET" && !writes.hit(user.id)) return res.status(429).json({ error: "Too many attempts. Try again later." });
    await handler(req, res, user);
  });

  router.get("/api/me", route(async (req, res) => {
    const user = await session(req);
    res.json({ accounts: mode, user: user ? publicUser(user) : null });
  }));

  router.post("/api/auth/code", sameOrigin, json, route(async (req, res) => {
    const email = cleanEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: "This does not look like an email address." });
    if (!perIp.hit(clientKey(req)) || !perEmail.hit(email)) return res.status(429).json({ error: "Too many attempts. Try again later." });
    if (!total.hit("all")) {
      console.warn("⚠️ Accounts: the daily number of sign-in emails is used up");
      return res.status(429).json({ error: "Too many attempts. Try again later." });
    }
    const code = codes.issue(email);
    if (mode === "demo") return res.json({ ok: true, demoCode: code });
    await sendCode({ email, code, lang: LANGUAGES.includes(req.body.lang) ? req.body.lang : "en" });
    res.json({ ok: true });
  }));

  router.post("/api/auth/verify", sameOrigin, json, route(async (req, res) => {
    if (!checks.hit(clientKey(req))) return res.status(429).json({ error: "Too many attempts. Try again later." });
    const email = cleanEmail(req.body?.email);
    if (!email || !codes.check(email, req.body.code)) return res.status(400).json({ error: "Wrong or expired code." });
    // a new account starts with the language and the stack of this browser; saved news is added to a known one too
    const { lang = "en", stack = [], saved = [] } = cleanSettings(req.body);
    let { user, isNew } = await store.findOrCreate(email, { lang, stack, saved });
    const added = saved.filter((id) => !(user.saved || []).includes(id));
    if (added.length) user = (await store.update(user.id, { saved: [...(user.saved || []), ...added].slice(0, MAX_SAVED) })) || user;
    const token = crypto.randomBytes(32).toString("base64url");
    await store.addSession(sha256(token), user.id, now() + SESSION_MS);
    setCookie(res, token, SESSION_MS);
    res.json({ user: publicUser(user), isNew });
  }));

  router.post("/api/auth/logout", sameOrigin, route(async (req, res) => {
    const token = readCookie(req);
    if (token) await store.endSession(sha256(token));
    setCookie(res, "", 0);
    res.json({ ok: true });
  }));

  router.put("/api/account", sameOrigin, json, signedIn(async (req, res, user) => {
    const fields = cleanSettings(req.body);
    if (fields.digest && fields.digest !== "off" && user.digest === "off") fields.consent_at = new Date(now()).toISOString();
    const saved = Object.keys(fields).length ? await store.update(user.id, fields) : user;
    if (!saved) return res.status(401).json({ error: "Sign in first." });
    res.json({ user: publicUser(saved) });
  }));

  router.delete("/api/account", sameOrigin, signedIn(async (req, res, user) => {
    await store.remove(user.id);
    setCookie(res, "", 0);
    res.json({ ok: true });
  }));

  router.get("/api/account/saved", signedIn(async (req, res, user) => {
    res.json({ events: user.saved?.length ? await savedEvents(user.saved) : [] });
  }));

  router.get("/api/account/preview", signedIn(async (req, res, user) => {
    res.set("X-Robots-Tag", "noindex").type("html").send(await preview(user, req.query.kind === "weekly" ? "weekly" : "daily"));
  }));

  return router;
}
