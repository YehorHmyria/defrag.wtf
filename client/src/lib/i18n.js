import { DICT } from './dictionary.js';

/**
 * Interface language. The English text is the key: tr('Load more') gives the translation, or the English text when
 * there is none. App sets the language while rendering, before its children, so plain functions can use it too.
 */
export const LANGS = [['en', 'EN', 'English'], ['uk', 'UA', 'Українська'], ['es', 'ES', 'Español']];
const LOCALES = { en: 'en-GB', uk: 'uk-UA', es: 'es-ES' };

let lang = 'en';
export const setLanguage = (l) => { lang = LOCALES[l] ? l : 'en'; };
/** For dates and plural forms. */
export const locale = () => LOCALES[lang];

const COLUMN = { uk: 0, es: 1 };
const lookup = (text) => (lang === 'en' ? null : DICT[text]?.[COLUMN[lang]]) ?? text;

/** tr('Load more ({n})', { n: 5 }) */
export const tr = (text, vars) => lookup(text).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));

/** Like tr(), for a sentence with elements in it: returns an array React can render. */
export const rich = (text, nodes) => lookup(text).split(/(\{\w+\})/).map((part) => nodes[part.slice(1, -1)] ?? part);

// one | few | many (Ukrainian); one | other (the others)
const NOUNS = {
  source: { en: ['source', 'sources'], uk: ['джерело', 'джерела', 'джерел'], es: ['fuente', 'fuentes'] },
  event: { en: ['event', 'events'], uk: ['подія', 'події', 'подій'], es: ['evento', 'eventos'] },
  article: { en: ['article', 'articles'], uk: ['стаття', 'статті', 'статей'], es: ['artículo', 'artículos'] },
  day: { en: ['day', 'days'], uk: ['день', 'дні', 'днів'], es: ['día', 'días'] },
};
/** plural(3, 'source') -> "3 sources" */
export function plural(n, noun) {
  const forms = NOUNS[noun][lang];
  const rule = new Intl.PluralRules(lang).select(n);
  return `${n} ${rule === 'one' ? forms[0] : lang === 'uk' && rule === 'few' ? forms[1] : forms[forms.length - 1]}`;
}

/** An event's (or pick's) own text in the language, or the English one: localized(e, 'title', 'es'). */
export const localized = (item, field, l) => (l !== 'en' && item[`${field}_${l}`]) || item[field];
