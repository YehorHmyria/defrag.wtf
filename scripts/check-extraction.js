/**
 * Live check of batch extraction against Groq (spends about 2-3 requests of the daily budget):
 *   node scripts/check-extraction.js [articles=4] [rounds=1]
 * Fetches recent real articles, extracts them in ONE request with reasoning_effort "low" and prints:
 * is the JSON valid for every article, tokens used (prompt/answer), and finish_reason.
 * Needs GROQ_API_KEY in .env. Does not write to the database.
 */
import { fetchAllSources } from "../server/sources.js";
import { scrapeArticleContent } from "../server/scrape.js";
import { extractBatch } from "../server/ai.js";
import { budgetFor } from "../server/budget.js";
import { config } from "../server/config.js";

if (!config.groqKey) {
  console.error("GROQ_API_KEY is not set");
  process.exit(1);
}
const n = Number(process.argv[2]) || config.llmBatchSize;
const rounds = Number(process.argv[3]) || 1;

const { items } = await fetchAllSources();
const picks = items.filter((i) => !i.advisory).sort((a, b) => b.publishedAt - a.publishedAt);
const bySource = new Map();
for (const it of picks) if (!bySource.has(it.source.name)) bySource.set(it.source.name, it);
const chosen = [...bySource.values()].slice(0, n * rounds);

for (let r = 0; r < rounds; r++) {
  const part = chosen.slice(r * n, (r + 1) * n);
  const batch = [];
  for (const it of part) batch.push({ text: await scrapeArticleContent(it.link), title: it.title, source: it.source.name });
  const before = budgetFor().used();
  const { results, quota } = await extractBatch(batch, { canContinue: () => false });
  const after = budgetFor().used();
  console.log(`round ${r + 1}: ${results.filter(Boolean).length}/${part.length} valid, quota=${quota ? quota.quotaKind : "no"}, ` +
    `${after.requests - before.requests} request(s), ${after.tokens - before.tokens} tokens`);
  results.forEach((x, i) => console.log(`  ${x ? "ok  " : "FAIL"} ${part[i].title.slice(0, 70)} -> ${x ? `${x.event_type} | ${x.title}` : String(x)}`));
}
process.exit(0);
