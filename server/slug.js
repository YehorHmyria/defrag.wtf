/**
 * URL slug for entity and event pages. Keeps "C++" and "C#" apart ("c-plus-plus", "c-sharp").
 * client/src/lib/slug.js is a copy of this function; test/pages.test.js checks they agree.
 */
export function slugify(name) {
  const raw = String(name || "").toLowerCase().trim();
  const slug = raw
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\+/g, " plus ")
    .replace(/#/g, " sharp ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return slug || encodeURIComponent(raw).slice(0, 80);
}
