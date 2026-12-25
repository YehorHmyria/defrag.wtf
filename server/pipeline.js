import { randomUUID } from "crypto";
import { config } from "./config.js";
import { supabase } from "./db.js";
import { fetchAllSources } from "./sources.js";
import { scrapeArticleContent } from "./scrape.js";
import { extractBatch, extractAdvisory, estimateTokens } from "./ai.js";
import { budgetFor } from "./budget.js";
import { computeImpact, extractCves } from "./scoring.js";
import { ClusterIndex } from "./cluster.js";

export const runState = { running: false, lastRun: null, lastReport: null, lastQuota: null };

/** Titles that are not news for developers: not worth one of ~130 daily LLM slots. */
const LOW_VALUE_TITLE = /^\s*(podcast|webinar|sponsored|advertorial|giveaway)\b|\b(best|top)\b.{0,40}\bdeals?\b|\bhow to watch\b|\bwho is hiring\b|\bweekly (links|roundup)\b|\bpromo codes?\b/i;
/** Reviews of gadgets, films and games, and shopping guides from the general press ("AirPods review: ...", "The best mice (2026)"). */
const PRESS_REVIEW = /(?<!\b(?:code|peer|security|expert|antitrust|design)\s)\breview(?:\s*[:(]|$)|\b(?:gift|buying) guide\b|^(?:the )?\d*\s*best\b.*\(20\d\d\)/i;
export const isLowValue = (item) =>
  !item.advisory && (LOW_VALUE_TITLE.test(item.title || "") || (item.source?.kind === "press" && PRESS_REVIEW.test((item.title || "").trim())));

/**
 * How many articles this run may send to the LLM: what is left of the daily budget (without the reserve for
 * Ask Defrag), and at most runShare times the average per-run share, so the first run of the day cannot eat the
 * whole day's budget and leave the later runs with nothing.
 */
export function llmAllowance({ requestsLeft, tokensLeft, blocked = false, perArticle, batchSize, dailyTokens, runsPerDay, runShare }) {
  if (blocked) return 0;
  const byTokens = Math.floor(tokensLeft / perArticle);
  const byRequests = requestsLeft * batchSize;
  const perRun = Math.ceil((runShare * Math.floor(dailyTokens / perArticle)) / runsPerDay);
  return Math.max(0, Math.min(byTokens, byRequests, perRun));
}

/** Structured advisories need no LLM and go first; then the fair round-robin order, cut to what the budget allows. */
export function selectForRun(balanced, allowedLlm) {
  const advisories = balanced.filter((i) => i.advisory);
  const rest = balanced.filter((i) => !i.advisory);
  return { queue: [...advisories, ...rest.slice(0, allowedLlm)], deferred: Math.max(0, rest.length - allowedLlm) };
}

export const chunk = (list, size) => {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** Round-robin across sources so one chatty feed can't starve the others. */
function balance(items, limit) {
  const bySource = new Map();
  for (const it of items) {
    if (!bySource.has(it.source.name)) bySource.set(it.source.name, []);
    bySource.get(it.source.name).push(it);
  }
  bySource.forEach((list) => list.sort((a, b) => b.publishedAt - a.publishedAt));
  const out = [];
  while (out.length < limit && [...bySource.values()].some((l) => l.length)) {
    for (const list of bySource.values()) if (list.length && out.length < limit) out.push(list.shift());
  }
  return out;
}

async function existingUrls(urls) {
  const found = new Set();
  for (let i = 0; i < urls.length; i += 100) {
    const { data } = await supabase.from("defrag_articles").select("original_url").in("original_url", urls.slice(i, i + 100));
    (data || []).forEach((r) => found.add(r.original_url));
  }
  return found;
}

async function loadClusterIndex() {
  const since = new Date(Date.now() - config.clusterWindowHours * 3600 * 1000).toISOString();
  const { data, error } = await supabase
    .from("defrag_articles")
    .select("id,title,entities,cve_ids,event_id")
    .gte("published_at", since)
    .not("event_id", "is", null)
    .limit(1500);
  if (error) console.warn("⚠️  Cluster index load failed (is migration 002 applied?):", error.message);
  return new ClusterIndex(data || []);
}

/** Spanish has no columns of its own: it is kept in the row's meta as { es: { title, summary } }. */
export const withSpanish = (meta, { title_es: title, summary_es: summary }) =>
  (title && summary ? { ...meta, es: { title, summary } } : { ...meta });

/** Scores, clusters and stores one item whose features are known. */
async function saveItem(item, features, text, index, stats) {
  const src = item.source;
  if (text) features.cve_ids = extractCves(`${item.title} ${text.substring(0, 4000)}`);
  const cveIds = features.cve_ids ?? extractCves(item.title);

  const { score, breakdown } = computeImpact({
    eventType: features.event_type,
    confirmed: features.confirmed,
    technicalDetail: features.technical_detail,
    audience: features.audience,
    cveIds,
    title: features.title,
  });

  const row = {
    title: features.title,
    summary: features.summary,
    short_tag: features.short_tag,
    impact_score: score,
    original_url: item.link,
    source_name: src.name,
    source_kind: src.kind,
    published_at: item.publishedAt,
    title_uk: features.title_uk,
    summary_uk: features.summary_uk,
    event_type: features.event_type,
    entities: features.entities,
    stack_tags: features.stack_tags,
    cve_ids: cveIds,
    score_breakdown: breakdown,
    meta: withSpanish(item.meta, features),
  };

  const probe = { title: row.title, entities: row.entities, cve_ids: row.cve_ids };
  row.event_id = index.match(probe) || randomUUID();
  index.add({ ...probe, id: null, event_id: row.event_id });

  const { error } = await supabase.from("defrag_articles").insert([row]);
  if (error) {
    if (error.code === "23505") stats.duplicates++;
    else {
      console.error("   ❌ DB error:", error.message);
      stats.errors++;
    }
    return;
  }
  stats.saved++;
  console.log(`   ✅ [${src.name}] ${row.title} (${row.event_type}, impact ${score})`);
}

/** Does the daily budget (minus the reserve for Ask Defrag) cover another extraction request of about `tokens`? */
function ingestBudgetAllows(budget, tokens) {
  const left = budget.remaining().ingest;
  return !budget.blockedForSec() && left.requests >= 1 && left.tokens >= tokens;
}

export async function runDefragProcess() {
  if (config.staging) {
    console.log("⏭️  Staging: ingestion is off, the database belongs to production");
    return null;
  }
  if (runState.running) {
    console.log("⏭️  Ingestion already running, skipping");
    return null;
  }
  runState.running = true;
  const started = Date.now();
  const stats = { fetched: 0, fresh: 0, filtered: 0, queued: 0, saved: 0, duplicates: 0, skipped: 0, errors: 0, deferred: 0, llm_requests: 0, quota: null };
  const budget = budgetFor(config.groqModel);
  const requestsBefore = budget.used().requests;

  try {
    console.log("\n🔧 Starting ingestion...");
    const { items, report } = await fetchAllSources();
    stats.fetched = items.length;

    const cutoff = Date.now() - config.windowHours * 3600 * 1000;
    const recent = items.filter((i) => i.publishedAt.getTime() > cutoff);
    const known = await existingUrls(recent.map((i) => i.link));
    const fresh = recent.filter((i) => !known.has(i.link));
    stats.fresh = fresh.length;

    const worthIt = fresh.filter((i) => !isLowValue(i));
    stats.filtered = fresh.length - worthIt.length;

    const left = budget.remaining().ingest;
    const allowed = llmAllowance({
      requestsLeft: left.requests,
      tokensLeft: left.tokens,
      blocked: budget.blockedForSec() > 0,
      perArticle: config.llmTokensPerArticle,
      batchSize: config.llmBatchSize,
      dailyTokens: config.llmDailyTokens - config.askReserveTokens,
      runsPerDay: config.runsPerDay,
      runShare: config.runShare,
    });
    const balanced = balance(worthIt, config.maxPerRun);
    const { queue, deferred } = selectForRun(balanced, allowed);
    stats.queued = queue.length;
    stats.deferred = deferred;
    console.log(
      `   ${items.length} fetched → ${fresh.length} new (${stats.filtered} low-value skipped) → ${queue.length} queued` +
        `, LLM budget left: ${left.requests} req / ${left.tokens} tokens, this run may use ${allowed} articles` +
        (deferred ? `, ${deferred} deferred to next run` : "")
    );

    if (allowed === 0 && deferred) {
      const why = budget.blockedForSec() ? `Groq ${budget.blockedReason} limit, free again in ~${Math.ceil(budget.blockedForSec() / 60)} min` : "daily LLM budget used";
      stats.quota = { kind: budget.blockedForSec() ? budget.blockedReason : "BUDGET", retry_after_s: budget.blockedForSec() || null };
      runState.lastQuota = { at: new Date().toISOString(), ...stats.quota };
      console.warn(`⛔ ${why}: no articles sent to the LLM, ${deferred} left for the next run`);
    }

    const index = await loadClusterIndex();

    // 1. scrape (parallel); advisories need no scraping and no LLM
    const ready = []; // { item, text }
    let cursor = 0;
    const scraper = async () => {
      while (cursor < queue.length) {
        const item = queue[cursor++];
        try {
          if (item.advisory) {
            await saveItem(item, extractAdvisory(item.advisory), null, index, stats);
            continue;
          }
          const text = await scrapeArticleContent(item.link);
          if (text.length < 100) stats.skipped++;
          else ready.push({ item, text });
        } catch (err) {
          console.error("   ❌ Item failed:", err.message);
          stats.errors++;
        }
      }
    };
    await Promise.all(Array.from({ length: config.concurrency }, scraper));

    // 2. extract in batches, one request per config.llmBatchSize articles, until the budget or the quota says stop
    const batches = chunk(ready, config.llmBatchSize);
    for (let b = 0; b < batches.length; b++) {
      const batch = batches[b];
      const estimate = batch.reduce((sum, r) => sum + estimateTokens(r.text.slice(0, 2200)) + (config.enableEs ? 780 : 580), 0);
      let stopReason = null;
      let handled = false; // this batch was sent (its articles are saved, failed or counted as deferred)
      if (!ingestBudgetAllows(budget, estimate)) stopReason = "daily LLM budget reached";
      else {
        let result;
        try {
          result = await extractBatch(
            batch.map((r) => ({ text: r.text, title: r.item.title, source: r.item.source.name })),
            { canContinue: () => ingestBudgetAllows(budget, config.llmTokensPerArticle) }
          );
        } catch (err) {
          console.error("   ❌ Batch failed:", err.message);
          stats.errors += batch.length;
          continue;
        }
        handled = true;
        for (let i = 0; i < batch.length; i++) {
          const features = result.results[i];
          try {
            if (features) await saveItem(batch[i].item, features, batch[i].text, index, stats);
            else if (features === null) stats.errors++;
            else stats.deferred++; // not attempted: stays unsaved, the next run picks it up
          } catch (err) {
            console.error("   ❌ Item failed:", err.message);
            stats.errors++;
          }
        }
        if (result.quota) {
          stopReason = `Groq ${result.quota.quotaKind || "quota"} limit on ${result.quota.model}`;
          stats.quota = { kind: result.quota.quotaKind, retry_after_s: result.quota.retryAfterSec ?? null };
        }
      }
      if (stopReason) {
        const remaining = batches.slice(b + (handled ? 1 : 0)).reduce((n, x) => n + x.length, 0);
        stats.deferred += remaining;
        if (!stats.quota) stats.quota = { kind: "BUDGET", retry_after_s: null };
        runState.lastQuota = { at: new Date().toISOString(), ...stats.quota };
        console.warn(`⛔ ${stopReason}: stopping extraction, ${stats.deferred} articles left for the next run` +
          (stats.quota.retry_after_s ? ` (Groq asks to wait ${Math.round(stats.quota.retry_after_s / 60)} min)` : ""));
        break;
      }
    }

    stats.llm_requests = budget.used().requests - requestsBefore;
    stats.duration_s = Number(((Date.now() - started) / 1000).toFixed(1));
    runState.lastReport = { stats, sources: report };
    console.log("✨ Ingestion complete:", stats);
    return stats;
  } finally {
    runState.running = false;
    runState.lastRun = new Date().toISOString();
  }
}
