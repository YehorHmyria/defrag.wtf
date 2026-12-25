/**
 * Title, description, Open Graph tags, JSON-LD and the page text for page URLs, put into the built
 * index.html on the server so link previews (Telegram, Slack, X), search engines and AI crawlers
 * see them without running the app.
 */
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const SSR_STYLE =
  "<style>.ssr{max-width:760px;margin:0 auto;padding:24px 16px;font:16px/1.55 system-ui,sans-serif}" +
  ".ssr a{color:inherit;text-decoration:underline}.ssr h1{font-size:28px;font-weight:700;line-height:1.2;margin:20px 0 8px}" +
  ".ssr h2{font-size:19px;font-weight:600;margin:24px 0 8px}.ssr p{margin:8px 0}.ssr ul{list-style:disc;padding-left:22px}" +
  ".ssr li{margin:4px 0}.ssr nav,.ssr footer{font-size:14px;opacity:.75}.ssr footer{margin-top:32px}</style>";

/**
 * Head tags for a page, put in place of the template's <title>. `body` (plain HTML of the page text)
 * goes inside #root for crawlers that do not run JavaScript; the app replaces it when it starts.
 */
export function withMeta(html, { title, description, url, type = "website", image, robots, jsonLd, body, lang, alternates = {} }) {
  const tags = [
    `<title>${esc(title)}</title>`,
    description ? `<meta name="description" content="${esc(description)}" />` : "",
    robots ? `<meta name="robots" content="${esc(robots)}" />` : "",
    url ? `<link rel="canonical" href="${esc(url)}" />` : "",
    ...Object.entries(alternates).map(([l, href]) => `<link rel="alternate" hreflang="${esc(l)}" href="${esc(href)}" />`),
    `<meta property="og:site_name" content="Defrag" />`,
    `<meta property="og:type" content="${esc(type)}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    description ? `<meta property="og:description" content="${esc(description)}" />` : "",
    url ? `<meta property="og:url" content="${esc(url)}" />` : "",
    image ? `<meta property="og:image" content="${esc(image)}" />` : "",
    image ? `<meta property="og:image:width" content="1200" />\n    <meta property="og:image:height" content="630" />` : "",
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}" />`,
    image ? `<meta name="twitter:image" content="${esc(image)}" />` : "",
    jsonLd || "",
    body ? SSR_STYLE : "",
  ].filter(Boolean).join("\n    ");
  const page = lang ? html.replace(/<html lang="[^"]*"/, `<html lang="${esc(lang)}"`) : html;
  const out = page.replace(/<title>[\s\S]*?<\/title>/, () => tags);
  return body ? out.replace(/<div id="root"><\/div>/, () => `<div id="root">${body}</div>`) : out;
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
