import dotenv from "dotenv";

dotenv.config();

const env = process.env;

/** Railway sets RAILWAY_ENVIRONMENT_NAME itself, so a new environment is a safe copy without any setup. */
export function isStaging(vars) {
  if (vars.APP_ENV) return vars.APP_ENV !== "production";
  return Boolean(vars.RAILWAY_ENVIRONMENT_NAME) && vars.RAILWAY_ENVIRONMENT_NAME !== "production";
}

export const config = {
  port: env.PORT || 3000,
  supabaseUrl: env.SUPABASE_URL,
  // Prefer the service-role key (bypasses RLS) for the backend; fall back to anon.
  supabaseKey: env.SUPABASE_SERVICE_KEY || env.SUPABASE_ANON_KEY,
  usingServiceKey: Boolean(env.SUPABASE_SERVICE_KEY),
  groqKey: env.GROQ_API_KEY,
  secret: env.DEFRAG_SECRET,
  // Any Railway environment that is not "production" (or APP_ENV=staging) is a test copy: it reads the same
  // news but never writes to the database, spends almost no LLM quota, sends no analytics and stays out of search.
  staging: isStaging(env),

  // llama-3.1-8b-instant was shut down on Groq (free/dev tier) on 2026-08-16.
  groqModel: env.GROQ_MODEL || "openai/gpt-oss-20b",
  // Picks descriptions (English + Ukrainian): a stronger model with its own daily limit on Groq.
  picksModel: env.PICKS_MODEL || "openai/gpt-oss-120b",
  // Ask Defrag is switched off for now; ENABLE_ASK=true (also read when the client is built) brings it back.
  askEnabled: env.ENABLE_ASK === "true",
  // Ask Defrag runs on its own bucket too, so visitors' questions cannot use up the ingestion's daily limit.
  askModel: env.ASK_MODEL || env.PICKS_MODEL || "openai/gpt-oss-120b",
  // Ukrainian title/summary doubles the output tokens; can be switched off.
  enableUk: env.ENABLE_UK !== "false",
  // Spanish title/summary, stored in meta.es (no database change); can be switched off.
  enableEs: env.ENABLE_ES !== "false",

  // Accounts and the newsletter (migration 003 first). Without both values accounts are off; staging shows a demo.
  resendKey: env.RESEND_API_KEY,
  mailFrom: env.MAIL_FROM, // e.g. Defrag <news@defrag.ink>, on a domain verified in Resend

  ingestCron: env.INGEST_CRON || "0 */3 * * *",
  maxPerRun: Number(env.MAX_PER_RUN) || 60,
  concurrency: Number(env.CONCURRENCY) || 3,
  llmMinIntervalMs: Number(env.LLM_MIN_INTERVAL_MS) || 2500,
  // Groq free tier, per model: 100 requests/day, 200K tokens/day, 8K tokens/minute (rolling windows).
  llmDailyRequests: Number(env.LLM_DAILY_REQUESTS) || 100,
  llmDailyTokens: Number(env.LLM_DAILY_TOKENS) || 200000,
  llmTpm: Number(env.LLM_TPM) || 8000,
  // part of the daily bucket kept for Ask Defrag when it shares the ingestion model (ASK_MODEL = GROQ_MODEL)
  askReserveRequests: Number(env.ASK_RESERVE_REQUESTS ?? 15),
  askReserveTokens: Number(env.ASK_RESERVE_TOKENS ?? 30000),
  // several articles per extraction request: fewer requests and the prompt is paid once per batch
  llmBatchSize: Math.max(1, Number(env.LLM_BATCH_SIZE) || 4),
  // planning estimate of tokens per article in a batch (prompt share + article + JSON answer incl. Ukrainian and Spanish)
  llmTokensPerArticle: Number(env.LLM_TOKENS_PER_ARTICLE) || 1500,
  // a single run may take at most this multiple of the average per-run share of the daily budget
  runsPerDay: Number(env.RUNS_PER_DAY) || 8,
  runShare: Number(env.RUN_SHARE) || 1.5,
  windowHours: Number(env.WINDOW_HOURS) || 48,
  clusterWindowHours: 72,
};

if (config.askModel !== config.groqModel) {
  config.askReserveRequests = 0;
  config.askReserveTokens = 0;
}
// Questions per day for the whole service: at most 60% of the model's daily requests, whatever ASK_DAILY_TOTAL says.
config.askDailyTotal = Math.min(Number(env.ASK_DAILY_TOTAL) || Infinity, Math.floor(config.llmDailyRequests * 0.6));
if (config.staging) config.askDailyTotal = Math.min(config.askDailyTotal, 10);
config.askDailyPerClient = Number(env.ASK_DAILY_PER_CLIENT) || 15;

// "live": real emails and database tables; "demo": staging without a mail key, codes on screen, data in memory
config.accounts = config.resendKey && config.mailFrom && config.usingServiceKey ? "live" : config.staging ? "demo" : null;

const missing = [];
if (!config.supabaseUrl) missing.push("SUPABASE_URL");
if (!config.supabaseKey) missing.push("SUPABASE_SERVICE_KEY or SUPABASE_ANON_KEY");
if (!config.groqKey) missing.push("GROQ_API_KEY");
if (!config.secret) missing.push("DEFRAG_SECRET");

config.missing = missing;
config.isConfigured = missing.length === 0;
