/**
 * Staging only. It cannot run ingestion (the database belongs to production), so after a start it sends the
 * four top stories of the last two days through the real extraction prompt and keeps the Spanish text in memory.
 * That shows what the next ingestion will write, for about 6K tokens of the daily limit.
 */
import { config } from "./config.js";
import { supabase } from "./db.js";
import { extractBatch } from "./ai.js";
import { budgetFor } from "./budget.js";
import { scrapeArticleContent } from "./scrape.js";

/** article id -> { title, summary } in Spanish; always empty in production */
export const samples = new Map();

export async function loadSamples(count = 4) {
  if (!config.staging || !config.enableEs) return;
  const { data, error } = await supabase
    .from("defrag_articles")
    .select("id,title,source_name,original_url,event_id,impact_score")
    .gte("published_at", new Date(Date.now() - 48 * 3_600_000).toISOString())
    .order("impact_score", { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);

  const ready = [];
  const seen = new Set();
  for (const a of data || []) {
    if (ready.length === count) break;
    if (seen.has(a.event_id)) continue;
    seen.add(a.event_id);
    const text = await scrapeArticleContent(a.original_url);
    if (text.length >= 100) ready.push({ id: a.id, text, title: a.title, source: a.source_name });
  }
  if (!ready.length) return;

  const { results, quota } = await extractBatch(ready, { canContinue: () => false });
  results.forEach((f, i) => {
    if (f?.title_es && f.summary_es) samples.set(ready[i].id, { title: f.title_es, summary: f.summary_es });
  });
  console.log(`🧪 Staging: ${samples.size} of ${ready.length} sample stories in Spanish, ${budgetFor(config.groqModel).used().tokens} tokens${quota ? ` (${quota.message.slice(0, 100)})` : ""}`);
}
