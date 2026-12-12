/**
 * Title, description and Open Graph tags for page URLs (/event/..., /company/...), put into the
 * built index.html on the server so link previews (Telegram, Slack, X) and search engines see them
 * without running the app.
 */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function withMeta(html, { title, description, url, type = "website" }) {
  const tags = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:site_name" content="Defrag" />`,
    `<meta property="og:type" content="${esc(type)}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta name="twitter:card" content="summary" />`,
  ].join("\n    ");
  return html.replace(/<title>[\s\S]*?<\/title>/, tags);
}

/** First facts of a "• fact\n• fact" summary as one line, cut at a word near `max`. */
export function describe(summary, max = 200) {
  const text = String(summary || "").split("\n").map((l) => l.replace(/^[•\-*]\s*/, "").trim()).filter(Boolean)
    .map((l) => (/[.!?…:]$/.test(l) ? l : `${l}.`))
    .join(" ");
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 120 ? cut.lastIndexOf(" ") : max).trim()}…`;
}
