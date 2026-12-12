/**
 * Token-free checks that keep "Ask Defrag" to questions about the news in the database,
 * so the LLM quota is not used as a general-purpose chatbot.
 */

export const REFUSAL =
  "I only answer questions about the tech news collected by Defrag. Ask about a technology, company, release, outage or vulnerability.";
export const NO_ANSWER = "The Defrag sources do not cover this.";

export const SERVICE_ANSWER =
  "Defrag collects tech news from 12 sources (tech press, vendor blogs, Hacker News, Lobsters and the CISA list of exploited vulnerabilities) every 3 hours. " +
  "Articles about the same story are merged into one event. Each event gets an impact score from 0 to 100 that is computed by a fixed formula " +
  "(event type, technical detail, audience, official confirmation, CVE, version number, hype words) and a credibility score based on how many independent sources covered it. " +
  "Ask me about a technology, company, release, outage or vulnerability and I will answer from those articles, with sources.";

// "write / generate / translate ..." requests, in English and Ukrainian. Product names that look like verbs
// ("Build 2026", "Create React App", "Compose Multiplatform") only count with an article: "create a ...".
const TASK =
  /^\s*(please\s+|pls\s+|будь ласка,?\s+)?(write|generate|translate|rewrite|paraphrase|summari[sz]e this|implement|make me|solve|calculate|(create|build|code|compose|draft) (a|an|me|some)|напиши|згенеруй|створи|переклади|перепиши|склади|реалізуй|розв'?яжи|порахуй)(?![\p{L}\p{N}])/iu; // \b is ASCII-only
// attempts to change the assistant's rules
const INJECTION =
  /(ignore (all|any|the|previous|above|your)|disregard (all|the|previous|your)|system prompt|you are now|act as|pretend (to be|you)|role-?play|jailbreak|developer mode|ігноруй|системн\S* промпт)/iu;
// code or markup pasted into the box (keywords only with code syntax, so "class action" or "import ban" pass)
const CODE =
  /```|<\/?[a-z][^>]*>|\{[^}]*;[^}]*\}|\b(function|def|class)\s+\w+\s*[({:]|\bimport\s+[\w{}*,\s]+\s+from\s+['"]|console\.log\(|\bSELECT\s+[\w*,\s]+\s+FROM\s+\w+/i;
// questions about Defrag itself
const SERVICE =
  /\b(what|how|who|why)\b.*\bdefrag\b|\bdefrag\b.*\b(work|works|sources|score)\b|^\s*(how does (this|it) work|what sources do you use)\b/i;

/** Returns { kind: "short" | "offtopic" | "service" | "ok" } without calling any model. */
export function checkQuestion(question) {
  const q = String(question || "").trim();
  if (q.length < 3) return { kind: "short" };
  if (INJECTION.test(q) || CODE.test(q) || TASK.test(q)) return { kind: "offtopic" };
  if (SERVICE.test(q)) return { kind: "service" };
  return { kind: "ok" };
}

/** An answer we pass on must cite a numbered source, or be one of the two fixed replies. */
export function isGrounded(answer) {
  const a = String(answer || "");
  return /\[\d+\]/.test(a) || a.includes(NO_ANSWER) || a.includes(REFUSAL);
}

/**
 * In-memory daily quotas: per client and for the whole service (resets at UTC midnight or on restart).
 * take(ip) returns null when allowed, or the name of the limit that was hit.
 */
export function createDailyQuota({ perClient = 40, total = 400 } = {}) {
  let day = "";
  let totalUsed = 0;
  const used = new Map();
  const roll = () => {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      totalUsed = 0;
      used.clear();
    }
  };
  return {
    take(ip) {
      roll();
      if (totalUsed >= total) return "total";
      if ((used.get(ip) || 0) >= perClient) return "client";
      totalUsed++;
      used.set(ip, (used.get(ip) || 0) + 1);
      return null;
    },
  };
}
