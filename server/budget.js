/**
 * Groq free-tier budget, tracked per model (every chat model has its own bucket:
 * 10 RPM, 100 requests/day, 8K tokens/minute, 200K tokens/day).
 *
 * - Daily limits are rolling 24 h windows, so we keep timestamped events instead of a calendar-day counter.
 * - A part of the daily bucket is reserved for the live "Ask Defrag" endpoint, which uses the same model:
 *   ingestion stops at `cap - reserve`, a visitor's question can still use the reserve.
 * - The counters live in memory. After a restart they start empty; the first response syncs the request
 *   count from Groq's x-ratelimit-* headers and a daily 429 blocks the model until Groq says it is free.
 */
import { config } from "./config.js";

const DAY_MS = 24 * 3600 * 1000;
const MINUTE_MS = 60 * 1000;

export class DailyBudget {
  constructor({ model, requests, tokens, reserveRequests = 0, reserveTokens = 0, tpm = 8000, now = Date.now }) {
    this.model = model;
    this.requests = requests;
    this.tokens = tokens;
    this.reserveRequests = reserveRequests;
    this.reserveTokens = reserveTokens;
    this.tpm = tpm;
    this.now = now;
    this.events = []; // { t, tokens }
    this.blockedUntil = 0;
    this.blockedReason = null;
  }

  prune() {
    const cut = this.now() - DAY_MS;
    while (this.events.length && this.events[0].t <= cut) this.events.shift();
  }

  /** One request was sent to the model (success, or a 400 that still burned tokens). */
  record(tokens = 0) {
    this.prune();
    this.events.push({ t: this.now(), tokens: Math.max(0, Math.round(tokens)) });
  }

  used() {
    this.prune();
    return { requests: this.events.length, tokens: this.events.reduce((s, e) => s + e.tokens, 0) };
  }

  /** hard: what the model's own bucket still has; ingest: what ingestion may still use (without the reserve). */
  remaining() {
    const u = this.used();
    const hard = { requests: Math.max(0, this.requests - u.requests), tokens: Math.max(0, this.tokens - u.tokens) };
    return {
      hard,
      ingest: {
        requests: Math.max(0, hard.requests - this.reserveRequests),
        tokens: Math.max(0, hard.tokens - this.reserveTokens),
      },
    };
  }

  /** Groq reports the daily request limit and what is left in x-ratelimit-*-requests; trust it when it is higher than ours. */
  syncRequests(limit, remaining) {
    limit = Number(limit);
    remaining = Number(remaining);
    if (!Number.isFinite(limit) || !Number.isFinite(remaining) || limit <= 0 || remaining < 0) return;
    this.requests = limit;
    const missing = limit - remaining - this.used().requests;
    for (let i = 0; i < missing; i++) this.events.push({ t: this.now(), tokens: 0 });
  }

  blockFor(seconds, reason) {
    const until = this.now() + Math.max(1, seconds) * 1000;
    if (until > this.blockedUntil) {
      this.blockedUntil = until;
      this.blockedReason = reason || "quota";
    }
  }

  blockedForSec() {
    return Math.max(0, Math.ceil((this.blockedUntil - this.now()) / 1000));
  }

  /** How long to wait so that `estTokens` fit into the per-minute token limit (with 10% headroom). 0 = go now. */
  minuteDelayMs(estTokens) {
    const now = this.now();
    const limit = this.tpm * 0.9;
    const recent = this.events.filter((e) => now - e.t < MINUTE_MS);
    let sum = recent.reduce((s, e) => s + e.tokens, 0);
    if (sum + estTokens <= limit) return 0;
    for (const e of recent) {
      sum -= e.tokens;
      if (sum + estTokens <= limit) return e.t + MINUTE_MS - now + 250;
    }
    return MINUTE_MS;
  }

  snapshot() {
    const u = this.used();
    const r = this.remaining();
    return {
      model: this.model,
      window: "rolling 24h",
      requests: { limit: this.requests, used: u.requests, remaining: r.hard.requests },
      tokens: { limit: this.tokens, used: u.tokens, remaining: r.hard.tokens },
      ingestion: { requests_remaining: r.ingest.requests, tokens_remaining: r.ingest.tokens },
      reserved_for_ask: { requests: this.reserveRequests, tokens: this.reserveTokens },
      blocked_for_s: this.blockedForSec(),
      blocked_reason: this.blockedForSec() ? this.blockedReason : null,
    };
  }
}

const budgets = new Map();

/** One budget per model. Only the ingestion/ask model carries the reserve for Ask Defrag. */
export function budgetFor(model = config.groqModel) {
  if (!budgets.has(model)) {
    const shared = model === config.groqModel;
    budgets.set(
      model,
      new DailyBudget({
        model,
        requests: config.llmDailyRequests,
        tokens: config.llmDailyTokens,
        reserveRequests: shared ? config.askReserveRequests : 0,
        reserveTokens: shared ? config.askReserveTokens : 0,
        tpm: config.llmTpm,
      })
    );
  }
  return budgets.get(model);
}

export const budgetSnapshot = () => ({
  ingestion_model: budgetFor(config.groqModel).snapshot(),
  picks_model: config.picksModel !== config.groqModel ? budgetFor(config.picksModel).snapshot() : undefined,
});

/** For tests. */
export function resetBudgets() {
  budgets.clear();
}
