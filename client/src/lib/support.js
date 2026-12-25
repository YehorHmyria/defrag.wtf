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
  { id: 'mono', label: 'monobank', href: 'https://send.monobank.ua/jar/9WYKwsPh8w', note: 'Jar in hryvnia, by card; 2% fee for non-Ukrainian cards', note_uk: 'Банка в гривні, оплата карткою; 2% комісії для неукраїнських карток', note_es: 'En grivnas, con tarjeta; 2 % de comisión para tarjetas no ucranianas' },
  { id: 'tron', label: 'USDT (TRC-20)', copy: 'TG7BXbxh6KAUHMS1hd2QFbBM7K9TvKiEua', note: 'TRON network only: a transfer over another network is lost', note_uk: 'Лише мережа TRON: переказ іншою мережею буде втрачено', note_es: 'Solo red TRON: un envío por otra red se pierde' },
];

/** Pure: keeps entries that can work, an https link or a text to copy. */
export const validMethods = (list) =>
  list.filter((m) => m?.id && m.label && (m.href ? /^https:\/\/[^\s/]+\.[^\s]+$/.test(m.href) : Boolean(m.copy?.trim())));

export const SUPPORT_METHODS = validMethods(METHODS);
export const supportReady = SUPPORT_METHODS.length > 0;
