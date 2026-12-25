/**
 * Ways to thank the author, shown on /support. Fill this list in and the page, its footer link and the
 * sitemap entry switch on; while it is empty, the page only lists the free ways to help and is not indexed.
 *
 * Link (best: no account number is published):
 *   { id: 'mono', label: 'monobank', href: 'https://send.monobank.ua/jar/...', note: 'Card, Apple Pay, Google Pay', note_uk: '...' }
 * Details to copy (IBAN, crypto address):
 *   { id: 'iban', label: 'IBAN (UAH)', copy: 'UA...', note: '...', note_uk: '...' }
 *
 * Everything here is public: the repository and the page both show it. Never put a card number here.
 */
const METHODS = [
  { id: 'kofi', label: 'Ko-fi', href: 'https://ko-fi.com/yehorhmyria', note: 'One-time or monthly, no Ko-fi account needed', note_uk: 'Разово або щомісяця, акаунт Ko-fi не потрібен', note_es: 'Una vez o cada mes, sin cuenta de Ko-fi' },
];

/** Pure: keeps entries that can work, an https link or a text to copy. */
export const validMethods = (list) =>
  list.filter((m) => m?.id && m.label && (m.href ? /^https:\/\/[^\s/]+\.[^\s]+$/.test(m.href) : Boolean(m.copy?.trim())));

export const SUPPORT_METHODS = validMethods(METHODS);
export const supportReady = SUPPORT_METHODS.length > 0;
