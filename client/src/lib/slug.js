/**
 * URL slug for entity and event pages. Copy of server/slug.js (test/pages.test.js checks they agree).
 * Keeps "C++" and "C#" apart ("c-plus-plus", "c-sharp").
 */
export function slugify(name) {
  const raw = String(name || '').toLowerCase().trim();
  const slug = raw
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\+/g, ' plus ')
    .replace(/#/g, ' sharp ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || encodeURIComponent(raw).slice(0, 80);
}

export const eventPath = (event) => `/event/${event.id}/${slugify(event.title)}`;
export const companyPath = (name) => `/company/${slugify(name)}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Only real events (uuid ids) have a page; very old saved items may carry a URL as id. */
export const hasEventPage = (event) => UUID.test(String(event?.id || ''));
